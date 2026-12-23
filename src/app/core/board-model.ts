import * as Y from 'yjs';
import { isItemId, randomId } from './ids';
import { byPosition, positionAt } from './order';

/**
 * The board lives in one Y.Doc, a CRDT: every peer applies edits in any order and still ends up
 * with the same board, without a server deciding who wins.
 *
 *   meta     Y.Map   title, template, version, hidden, timer: Y.Map { endsAt, duration }
 *   columns  Y.Map   id -> Y.Map { title, pos }
 *   cards    Y.Map   id -> Y.Map { column, pos, color, text: Y.Text, author, authorId, createdAt, votes: Y.Map }
 *
 * Fields are last-writer-wins except card text, which merges character by character.
 * Everything read from the doc is checked, because it may come from another peer: wrong types and
 * ids not made by randomId are skipped, text is clipped, and a board shows at most LIMITS.columns
 * columns and LIMITS.cards notes, so a peer that floods the doc cannot flood the screen or the
 * assistant.
 */

export const NOTE_COLORS = ['sun', 'rose', 'sky', 'mint', 'tangerine', 'lilac'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export const LIMITS = {
  title: 80,
  columnTitle: 40,
  text: 600,
  cards: 400,
  columns: 8,
  /** The longest retro timer, and the most a running one can be extended to. */
  timerMs: 60 * 60_000,
} as const;

/**
 * The most of a note's text that is ever shown or sent to the assistant. A note can merge past
 * LIMITS.text when two people type at once; anything longer than this came from a peer that
 * ignored the limit.
 */
export const MAX_SHOWN_TEXT = LIMITS.text * 2;

/** Transaction origin for edits made in this tab; the undo manager tracks only these. */
export const LOCAL = Symbol('local-edit');

/**
 * Origin for retro-timer edits. They sync like any edit but are not undo steps: Ctrl+Z should take
 * back your last note, not stop the countdown everyone is watching.
 */
export const TIMER = Symbol('timer-edit');

/**
 * A shared countdown. It stores when it ends, not how much is left, so every peer counts down to the
 * same moment without sending a tick each second. Peers whose clocks disagree by a few seconds see
 * the same few seconds of difference, which is fine for a retro.
 */
export interface TimerView {
  /** Epoch milliseconds when time is up. */
  endsAt: number;
  /** The length it was started with, for "of 5 minutes" and the progress bar. */
  duration: number;
}

export type TemplateId = 'retro' | 'kanban' | 'brainstorm';

export const TEMPLATES: Record<TemplateId, { name: string; columns: string[] }> = {
  retro: { name: 'Retrospective', columns: ['Went well', 'To improve', 'Action items'] },
  kanban: { name: 'Kanban', columns: ['To do', 'Doing', 'Done'] },
  brainstorm: { name: 'Brainstorm', columns: ['Ideas', 'Questions', 'Decisions'] },
};

export interface CardView {
  id: string;
  columnId: string;
  pos: number;
  color: NoteColor;
  text: string;
  author: string;
  createdAt: number;
  votes: number;
  votedByMe: boolean;
  /** Written by the person looking at the board. */
  mine: boolean;
  /**
   * Someone else's note while the board's notes are hidden: text and author are left out of the
   * view until someone reveals them, so nobody anchors on what others wrote. This is a facilitation
   * aid, not secrecy: every peer still holds the full board.
   */
  concealed: boolean;
}

export interface ColumnView {
  id: string;
  title: string;
  pos: number;
  cards: CardView[];
}

export interface BoardView {
  title: string;
  template: TemplateId | null;
  columns: ColumnView[];
  cardCount: number;
  /** Retro "reveal" mode: everyone sees only their own notes until someone reveals the rest. */
  hidden: boolean;
  /** The shared retro timer, or null when none is set. */
  timer: TimerView | null;
}

export type SortMode = 'manual' | 'votes';

const str = (value: unknown, max: number, fallback = ''): string =>
  typeof value === 'string' ? value.slice(0, max) : fallback;
const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const isMap = (value: unknown): value is Y.Map<unknown> => value instanceof Y.Map;

export class BoardModel {
  readonly meta: Y.Map<unknown>;
  readonly columns: Y.Map<Y.Map<unknown>>;
  readonly cards: Y.Map<Y.Map<unknown>>;

  constructor(readonly doc: Y.Doc) {
    this.meta = doc.getMap('meta');
    this.columns = doc.getMap('columns');
    this.cards = doc.getMap('cards');
  }

  get isEmpty(): boolean {
    return this.meta.size === 0 && this.columns.size === 0;
  }

  /** Sets up a new board. Only the creator calls this; everyone else receives it by sync. */
  initialize(title: string, template: TemplateId): void {
    this.doc.transact(() => {
      this.meta.set('version', 1);
      this.meta.set('title', clean(title, LIMITS.title) || TEMPLATES[template].name);
      this.meta.set('template', template);
      TEMPLATES[template].columns.forEach((name, i) => this.insertColumn(name, i + 1));
    }, LOCAL);
  }

  setTitle(title: string): void {
    const value = clean(title, LIMITS.title);
    if (value) this.doc.transact(() => this.meta.set('title', value), LOCAL);
  }

  /** Hides everyone else's notes from each person, or reveals them all. Anyone on the board can switch. */
  setHidden(hidden: boolean): void {
    if (this.isHidden() !== hidden) this.doc.transact(() => this.meta.set('hidden', hidden), LOCAL);
  }

  isHidden(): boolean {
    return this.meta.get('hidden') === true;
  }

  /** Starts (or restarts) the shared timer for everyone on the board. */
  startTimer(durationMs: number, now = Date.now()): void {
    const duration = Math.round(Math.min(Math.max(durationMs, 1000), LIMITS.timerMs));
    this.doc.transact(() => {
      const timer = new Y.Map<number>();
      timer.set('endsAt', now + duration);
      timer.set('duration', duration);
      this.meta.set('timer', timer);
    }, TIMER);
  }

  /**
   * Gives a running timer more time. If it has already run out, it starts again with just the extra
   * time. Either way it never runs longer than the limit from now.
   */
  extendTimer(extraMs: number, now = Date.now()): void {
    const timer = this.timer();
    if (!timer) return;
    const from = Math.max(timer.endsAt, now);
    const endsAt = Math.min(from + extraMs, now + LIMITS.timerMs);
    const duration = timer.endsAt > now ? timer.duration + (endsAt - timer.endsAt) : endsAt - now;
    this.doc.transact(() => {
      const next = new Y.Map<number>();
      next.set('endsAt', endsAt);
      next.set('duration', Math.min(duration, LIMITS.timerMs));
      this.meta.set('timer', next);
    }, TIMER);
  }

  /**
   * Stops and clears the timer for everyone. If someone adds time at the same moment on another
   * device, the CRDT keeps their newer timer: the countdown carries on rather than vanishing.
   */
  clearTimer(): void {
    if (this.meta.has('timer')) this.doc.transact(() => this.meta.delete('timer'), TIMER);
  }

  /** The timer as stored, checked because a peer may have written anything. */
  timer(): TimerView | null {
    const timer = this.meta.get('timer');
    if (!isMap(timer)) return null;
    const endsAt = num(timer.get('endsAt'), NaN);
    const duration = num(timer.get('duration'), NaN);
    if (!Number.isFinite(endsAt) || !(duration > 0) || duration > LIMITS.timerMs) return null;
    return { endsAt, duration };
  }

  addColumn(title: string): string | null {
    if (this.columns.size >= LIMITS.columns) return null;
    const positions = this.sortedColumns().map((c) => c.pos);
    let id = '';
    this.doc.transact(() => {
      id = this.insertColumn(
        clean(title, LIMITS.columnTitle) || 'New column',
        positionAt(positions, positions.length),
      );
    }, LOCAL);
    return id;
  }

  renameColumn(id: string, title: string): void {
    const column = this.columns.get(id);
    const value = clean(title, LIMITS.columnTitle);
    if (isMap(column) && value) this.doc.transact(() => column.set('title', value), LOCAL);
  }

  /** Removes a column and its cards. */
  removeColumn(id: string): void {
    if (!this.columns.has(id)) return;
    this.doc.transact(() => {
      for (const [cardId, card] of this.cards) {
        if (isMap(card) && card.get('column') === id) this.cards.delete(cardId);
      }
      this.columns.delete(id);
    }, LOCAL);
  }

  moveColumn(id: string, toIndex: number): void {
    const column = this.columns.get(id);
    if (!isMap(column)) return;
    const others = this.sortedColumns().filter((c) => c.id !== id);
    this.doc.transact(
      () =>
        column.set(
          'pos',
          positionAt(
            others.map((c) => c.pos),
            toIndex,
          ),
        ),
      LOCAL,
    );
  }

  addCard(
    columnId: string,
    text: string,
    color: NoteColor,
    author: string,
    authorId = '',
  ): string | null {
    if (!this.columns.has(columnId) || this.cards.size >= LIMITS.cards) return null;
    const body = text.trim().slice(0, LIMITS.text);
    if (!body) return null;
    const id = randomId(10);
    // New notes go to the top of the column, where the composer is.
    const first = this.cardsIn(columnId)[0];
    this.doc.transact(() => {
      const card = new Y.Map<unknown>();
      card.set('column', columnId);
      card.set('pos', first ? first.pos - 1 : 1);
      card.set('color', color);
      card.set('text', new Y.Text(body));
      card.set('author', clean(author, 40));
      if (authorId) card.set('authorId', authorId.slice(0, 64));
      card.set('createdAt', Date.now());
      card.set('votes', new Y.Map<boolean>());
      this.cards.set(id, card);
    }, LOCAL);
    return id;
  }

  /** The collaborative text of a card, for binding to an editor. */
  textOf(cardId: string): Y.Text | null {
    const card = this.cards.get(cardId);
    const text = isMap(card) ? card.get('text') : null;
    return text instanceof Y.Text ? text : null;
  }

  /** Moves a card to `toIndex` within the column's current order (the card itself excluded). */
  moveCard(cardId: string, columnId: string, toIndex: number): void {
    const card = this.cards.get(cardId);
    if (!isMap(card) || !this.columns.has(columnId)) return;
    const positions = this.cardsIn(columnId)
      .filter((c) => c.id !== cardId)
      .map((c) => c.pos);
    this.doc.transact(() => {
      card.set('column', columnId);
      card.set('pos', positionAt(positions, toIndex));
    }, LOCAL);
  }

  setColor(cardId: string, color: NoteColor): void {
    const card = this.cards.get(cardId);
    if (isMap(card) && NOTE_COLORS.includes(color)) {
      this.doc.transact(() => card.set('color', color), LOCAL);
    }
  }

  /** One vote per person per card; voting again takes the vote back. */
  toggleVote(cardId: string, voterId: string): void {
    const card = this.cards.get(cardId);
    const votes = isMap(card) ? card.get('votes') : null;
    if (!(votes instanceof Y.Map)) return;
    this.doc.transact(() => {
      if (votes.get(voterId)) votes.delete(voterId);
      else votes.set(voterId, true);
    }, LOCAL);
  }

  deleteCard(cardId: string): void {
    if (this.cards.has(cardId)) this.doc.transact(() => this.cards.delete(cardId), LOCAL);
  }

  view(voterId: string, sort: SortMode = 'manual'): BoardView {
    const columns = this.sortedColumns();
    const byColumn = new Map<string, CardView[]>(columns.map((c) => [c.id, []]));
    const hidden = this.isHidden();
    let shown: CardView[] = [];
    for (const [id, card] of this.cards) {
      const view = this.cardView(id, card, voterId, hidden);
      if (view && byColumn.has(view.columnId)) shown.push(view);
    }
    // Over the limit only if a peer wrote past it; every peer keeps the same, oldest notes.
    if (shown.length > LIMITS.cards) shown = shown.sort(byAge).slice(0, LIMITS.cards);
    for (const view of shown) byColumn.get(view.columnId)!.push(view);
    const cardCount = shown.length;
    const order =
      sort === 'votes'
        ? (a: CardView, b: CardView) => b.votes - a.votes || byPosition(a, b)
        : byPosition;
    return {
      title: str(this.meta.get('title'), LIMITS.title, 'Untitled board'),
      template: templateOf(this.meta.get('template')),
      columns: columns.map((c) => ({ ...c, cards: (byColumn.get(c.id) ?? []).sort(order) })),
      cardCount,
      hidden,
      timer: this.timer(),
    };
  }

  /** The board as Markdown, for export, as `viewerId` sees it (hidden notes stay hidden). */
  toMarkdown(viewerId: string, sort: SortMode = 'manual'): string {
    const board = this.view(viewerId, sort);
    const lines = [`# ${board.title}`, ''];
    for (const column of board.columns) {
      lines.push(`## ${column.title}`, '');
      if (!column.cards.length) lines.push('_No notes_');
      for (const card of column.cards) {
        const votes = card.votes ? ` (${card.votes} ${card.votes === 1 ? 'vote' : 'votes'})` : '';
        if (card.concealed) {
          lines.push('- _Hidden until the notes are revealed_');
          continue;
        }
        const [first, ...rest] = card.text.split('\n');
        lines.push(`- ${first}${votes}`, ...rest.map((line) => `  ${line}`));
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  private insertColumn(title: string, pos: number): string {
    const id = randomId(8);
    const column = new Y.Map<unknown>();
    column.set('title', title);
    column.set('pos', pos);
    this.columns.set(id, column);
    return id;
  }

  private sortedColumns(): Omit<ColumnView, 'cards'>[] {
    const list: Omit<ColumnView, 'cards'>[] = [];
    for (const [id, column] of this.columns) {
      if (!isItemId(id) || !isMap(column)) continue;
      list.push({
        id,
        title: str(column.get('title'), LIMITS.columnTitle, 'Column'),
        pos: num(column.get('pos')),
      });
    }
    return list.sort(byPosition).slice(0, LIMITS.columns);
  }

  private cardsIn(columnId: string): CardView[] {
    const list: CardView[] = [];
    for (const [id, card] of this.cards) {
      const view = this.cardView(id, card, '');
      if (view?.columnId === columnId) list.push(view);
    }
    return list.sort(byPosition);
  }

  private cardView(id: string, card: unknown, voterId: string, hidden = false): CardView | null {
    if (!isItemId(id) || !isMap(card)) return null;
    const columnId = card.get('column');
    const text = card.get('text');
    if (typeof columnId !== 'string' || !(text instanceof Y.Text)) return null;
    const votes = card.get('votes');
    const color = card.get('color');
    const mine = !!voterId && card.get('authorId') === voterId;
    const concealed = hidden && !mine;
    return {
      id,
      columnId,
      pos: num(card.get('pos')),
      color: NOTE_COLORS.includes(color as NoteColor) ? (color as NoteColor) : 'sun',
      text: concealed ? '' : text.toString().slice(0, MAX_SHOWN_TEXT),
      author: concealed ? '' : str(card.get('author'), 40),
      createdAt: num(card.get('createdAt')),
      votes: votes instanceof Y.Map ? votes.size : 0,
      votedByMe: votes instanceof Y.Map && !!voterId && votes.get(voterId) === true,
      mine,
      concealed,
    };
  }
}

const byAge = (a: CardView, b: CardView): number =>
  a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function clean(value: string, max: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

function templateOf(value: unknown): TemplateId | null {
  return value === 'retro' || value === 'kanban' || value === 'brainstorm' ? value : null;
}

/** Sample content for the "try it" board, so a first visit shows a board in use. */
export function seedSample(model: BoardModel, author: string): void {
  const view = model.view('');
  const [well, improve, actions] = view.columns.map((c) => c.id);
  const notes: [string | undefined, string, NoteColor][] = [
    [actions, 'Pair on the flaky checkout test before Friday', 'mint'],
    [actions, 'Write down how we deploy, step by step', 'sky'],
    [improve, 'Reviews wait too long; agree on a same-day review rule?', 'tangerine'],
    [improve, 'Too many meetings on Wednesday', 'rose'],
    [well, 'Shipped the new sign-up flow a week early', 'sun'],
    [well, 'Great pairing sessions across time zones', 'lilac'],
    [well, 'Offline mode works on the train', 'sun'],
  ];
  // New notes go on top, so add them bottom-up to show them in the order listed.
  for (const [column, text, color] of [...notes].reverse()) {
    if (column) model.addCard(column, text, color, author);
  }
}
