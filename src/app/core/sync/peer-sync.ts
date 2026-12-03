import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { MAX_MESSAGE_BYTES, Transport } from './transport';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;

/**
 * The Yjs sync protocol over any set of transports.
 *
 * - When a peer appears, both sides send their state vector (sync step 1) and answer with what
 *   the other is missing (step 2), so a late joiner or a device that was offline catches up.
 * - Every later local edit is broadcast as a small update.
 * - Awareness (who is here, which note they are editing) rides along; it is not stored.
 * - Updates that arrive on one transport are relayed to the others, so a tab connected only to
 *   its sibling tab still reaches peers on other devices.
 */
export class PeerSync {
  /** Awareness client ids last heard from each peer, so they can be removed when it leaves. */
  private readonly clientsByPeer = new Map<string, Set<number>>();
  private destroyed = false;

  constructor(
    private readonly doc: Y.Doc,
    private readonly awareness: Awareness,
    private readonly transports: Transport[] = [],
  ) {
    doc.on('update', this.onDocUpdate);
    awareness.on('update', this.onAwarenessUpdate);
    transports.forEach((t) => this.attach(t));
  }

  /** Adds a transport after start-up (the WebRTC one loads lazily). */
  add(transport: Transport): void {
    if (this.destroyed) return transport.destroy();
    this.transports.push(transport);
    this.attach(transport);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    // Tell peers this tab is gone, so its avatar disappears at once instead of after a timeout.
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'local');
    this.doc.off('update', this.onDocUpdate);
    this.awareness.off('update', this.onAwarenessUpdate);
    this.transports.forEach((t) => t.destroy());
  }

  private attach(transport: Transport): void {
    transport.onPeerJoin((peer) => {
      const step1 = encoding.createEncoder();
      encoding.writeVarUint(step1, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(step1, this.doc);
      transport.send(encoding.toUint8Array(step1), peer);
      const states = [...this.awareness.getStates().keys()];
      transport.send(awarenessMessage(this.awareness, states), peer);
    });
    transport.onPeerLeave((peer) => {
      const clients = this.clientsByPeer.get(peer);
      this.clientsByPeer.delete(peer);
      if (clients?.size) removeAwarenessStates(this.awareness, [...clients], transport);
    });
    transport.onMessage((data, from) => this.receive(transport, data, from));
  }

  private receive(transport: Transport, data: Uint8Array, from: string): void {
    if (this.destroyed || data.byteLength === 0 || data.byteLength > MAX_MESSAGE_BYTES) return;
    try {
      const decoder = decoding.createDecoder(data);
      const type = decoding.readVarUint(decoder);
      if (type === MESSAGE_SYNC) {
        const reply = encoding.createEncoder();
        encoding.writeVarUint(reply, MESSAGE_SYNC);
        syncProtocol.readSyncMessage(decoder, reply, this.doc, transport);
        if (encoding.length(reply) > 1) transport.send(encoding.toUint8Array(reply), from);
      } else if (type === MESSAGE_AWARENESS) {
        const update = decoding.readVarUint8Array(decoder);
        this.trackClients(from, update);
        applyAwarenessUpdate(this.awareness, update, transport);
      }
    } catch {
      // A malformed message from a peer is dropped; it must not break the board.
    }
  }

  /** Remembers which awareness clients a peer speaks for. */
  private trackClients(peer: string, update: Uint8Array): void {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const clients = this.clientsByPeer.get(peer) ?? new Set<number>();
    for (let i = 0; i < count; i++) {
      const client = decoding.readVarUint(decoder);
      decoding.readVarUint(decoder); // clock
      const state = decoding.readVarString(decoder);
      if (state === 'null') clients.delete(client);
      else if (client !== this.doc.clientID) clients.add(client);
    }
    this.clientsByPeer.set(peer, clients);
  }

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    const message = encoding.createEncoder();
    encoding.writeVarUint(message, MESSAGE_SYNC);
    syncProtocol.writeUpdate(message, update);
    const bytes = encoding.toUint8Array(message);
    for (const transport of this.transports) {
      if (transport !== origin) transport.send(bytes);
    }
  };

  private readonly onAwarenessUpdate = (
    change: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    const clients = [...change.added, ...change.updated, ...change.removed];
    if (!clients.length) return;
    const bytes = awarenessMessage(this.awareness, clients);
    for (const transport of this.transports) {
      if (transport !== origin) transport.send(bytes);
    }
  };
}

function awarenessMessage(awareness: Awareness, clients: number[]): Uint8Array {
  const message = encoding.createEncoder();
  encoding.writeVarUint(message, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(message, encodeAwarenessUpdate(awareness, clients));
  return encoding.toUint8Array(message);
}
