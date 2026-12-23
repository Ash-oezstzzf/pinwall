import { Signal, computed, signal } from '@angular/core';
import { IndexeddbPersistence } from 'y-indexeddb';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { BoardModel, BoardView, LOCAL, SortMode, TemplateId, seedSample } from './board-model';
import { isItemId } from './ids';
import { Profile } from './profile.service';
import { P2pStatus, openP2pTransport } from './sync/p2p-transport';
import { PeerSync } from './sync/peer-sync';
import { TabTransport } from './sync/tab-transport';

/** What each person shares with the others while the board is open. Never stored. */
export interface PresenceState {
  name: string;
  color: string;
  /** The note this person is typing in, shown as a coloured ring. */
  editing: string | null;
}

export interface Person extends PresenceState {
  clientId: number;
}

export type NetworkState = 'offline' | 'local' | 'connecting' | 'online' | 'unreachable';

const dbName = (boardId: string) => `pinwall:${boardId}`;
const P2P_SETTING = 'pinwall:p2p';

/** Peer-to-peer sync can be switched off; the board then syncs only between tabs of this browser. */
export function p2pEnabled(): boolean {
  try {
    return localStorage.getItem(P2P_SETTING) !== 'off';
  } catch {
    return true;
  }
}

export function setP2pEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.removeItem(P2P_SETTING);
    else localStorage.setItem(P2P_SETTING, 'off');
  } catch {
    // Storage unavailable.
  }
}

/** Creates a board on this device and stores it, before anyone else has it. */
export async function createBoard(
  id: string,
  title: string,
  template: TemplateId,
  sampleAuthor?: string,
): Promise<void> {
  const doc = new Y.Doc();
  const persistence = new IndexeddbPersistence(dbName(id), doc);
  await persistence.whenSynced;
  const model = new BoardModel(doc);
  if (model.isEmpty) {
    model.initialize(title, template);
    if (sampleAuthor) seedSample(model, sampleAuthor);
  }
  // Let y-indexeddb write the update before closing.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await persistence.destroy();
  doc.destroy();
}

/**
 * Reads this device's stored copy of a board without connecting to anyone, for searching past
 * boards. Returns null if nothing is stored. Notes hidden by reveal mode stay hidden.
 */
export async function readStoredBoard(id: string, viewerId: string): Promise<BoardView | null> {
  const doc = new Y.Doc();
  const persistence = new IndexeddbPersistence(dbName(id), doc);
  try {
    await persistence.whenSynced;
    const model = new BoardModel(doc);
    return model.isEmpty ? null : model.view(viewerId);
  } finally {
    await persistence.destroy();
    doc.destroy();
  }
}

/** Deletes this device's copy of a board. Other people's copies are not affected. */
export async function deleteLocalCopy(id: string): Promise<void> {
  const doc = new Y.Doc();
  const persistence = new IndexeddbPersistence(dbName(id), doc);
  await persistence.whenSynced;
  await persistence.clearData();
  doc.destroy();
}

/**
 * One open board: the shared document, its local copy (IndexedDB), the sync connections,
 * presence and undo history, exposed to Angular as signals.
 */
export class BoardSession {
  readonly doc = new Y.Doc();
  readonly model = new BoardModel(this.doc);
  readonly awareness = new Awareness(this.doc);
  readonly undoManager = new Y.UndoManager(
    [this.model.meta, this.model.columns, this.model.cards],
    {
      trackedOrigins: new Set([LOCAL]),
      captureTimeout: 400,
    },
  );

  /** Bumped on every change to the document, local or remote. */
  private readonly revision = signal(0);
  readonly sort = signal<SortMode>('manual');
  readonly loaded = signal(false);
  readonly people = signal<Person[]>([]);
  readonly network = signal<NetworkState>(navigator.onLine ? 'local' : 'offline');
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);

  readonly view: Signal<ReturnType<BoardModel['view']>>;
  readonly empty = computed(() => {
    this.revision();
    return this.model.isEmpty;
  });

  private readonly persistence: IndexeddbPersistence;
  private readonly sync: PeerSync;
  private p2pStatus: P2pStatus | 'off' = 'off';
  private closed = false;

  constructor(
    readonly boardId: string,
    readonly key: string,
    private readonly profile: Profile,
    options: { p2p: boolean },
  ) {
    this.view = computed(() => {
      this.revision();
      return this.model.view(this.profile.id, this.sort());
    });

    this.doc.on('update', this.bump);
    this.undoManager.on('stack-item-added', this.updateUndo);
    this.undoManager.on('stack-item-popped', this.updateUndo);
    this.undoManager.on('stack-cleared', this.updateUndo);
    this.awareness.on('change', this.updatePeople);
    this.awareness.setLocalState({ name: profile.name, color: profile.color, editing: null });

    this.persistence = new IndexeddbPersistence(dbName(boardId), this.doc);
    this.persistence.whenSynced.then(() => {
      this.loaded.set(true);
      this.bump();
    });

    this.sync = new PeerSync(this.doc, this.awareness, [new TabTransport(boardId)]);
    if (options.p2p) {
      openP2pTransport(boardId, key, (status) => {
        this.p2pStatus = status;
        this.updateNetwork();
      })
        .then((transport) => (this.closed ? transport.destroy() : this.sync.add(transport)))
        .catch(() => {
          this.p2pStatus = 'unreachable';
          this.updateNetwork();
        });
    }
    addEventListener('online', this.updateNetwork);
    addEventListener('offline', this.updateNetwork);
  }

  setEditing(cardId: string | null): void {
    const state = this.awareness.getLocalState() as PresenceState | null;
    if (state && state.editing !== cardId)
      this.awareness.setLocalState({ ...state, editing: cardId });
  }

  setIdentity(name: string, color: string): void {
    const state = this.awareness.getLocalState() as PresenceState | null;
    if (state) this.awareness.setLocalState({ ...state, name, color });
  }

  /**
   * Runs one discrete action (add, move, vote, delete…) as its own undo step. Typing still merges
   * into one step per pause, but a quick add-then-move is undone one action at a time.
   */
  step(action: (model: BoardModel) => void): void {
    this.undoManager.stopCapturing();
    action(this.model);
    this.undoManager.stopCapturing();
  }

  undo(): void {
    this.undoManager.undo();
  }

  redo(): void {
    this.undoManager.redo();
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    removeEventListener('online', this.updateNetwork);
    removeEventListener('offline', this.updateNetwork);
    this.sync.destroy();
    this.awareness.destroy();
    this.undoManager.destroy();
    void this.persistence.destroy();
    this.doc.destroy();
  }

  private readonly bump = (): void => this.revision.update((n) => n + 1);

  private readonly updateUndo = (): void => {
    this.canUndo.set(this.undoManager.undoStack.length > 0);
    this.canRedo.set(this.undoManager.redoStack.length > 0);
  };

  private readonly updatePeople = (): void => {
    const people: Person[] = [];
    const me = this.awareness.getLocalState() as PresenceState | null;
    this.awareness.getStates().forEach((state, clientId) => {
      if (clientId === this.doc.clientID || !isPresence(state)) return;
      // Your own other tabs are not other people.
      if (me && state.name === me.name && state.color === me.color) return;
      people.push({
        clientId,
        name: state.name.slice(0, 30),
        color: /^#[0-9a-f]{6}$/i.test(state.color) ? state.color : '#555555',
        editing: isItemId(state.editing) ? state.editing : null,
      });
    });
    // The same person in two tabs shows once.
    const unique = people.filter(
      (p, i) => people.findIndex((q) => q.name === p.name && q.color === p.color) === i,
    );
    this.people.set(unique);
  };

  private readonly updateNetwork = (): void => {
    if (!navigator.onLine) return this.network.set('offline');
    if (this.p2pStatus === 'off') return this.network.set('local');
    this.network.set(this.p2pStatus);
  };
}

function isPresence(state: unknown): state is PresenceState {
  const s = state as PresenceState | null;
  return !!s && typeof s.name === 'string' && typeof s.color === 'string';
}
