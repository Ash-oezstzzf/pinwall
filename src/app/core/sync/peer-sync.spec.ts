import * as encoding from 'lib0/encoding';
import { describe, expect, it } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { BoardModel } from '../board-model';
import { PeerSync } from './peer-sync';
import { MAX_MESSAGE_BYTES, memoryPair } from './transport';

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function replica() {
  const doc = new Y.Doc();
  return { doc, model: new BoardModel(doc), awareness: new Awareness(doc) };
}

describe('PeerSync', () => {
  it('brings a late joiner up to date, then streams edits both ways', async () => {
    const host = replica();
    host.model.initialize('Planning', 'kanban');
    const col = host.model.view('x').columns[0].id;
    host.model.addCard(col, 'written before the guest arrived', 'sun', 'Host');

    const guest = replica();
    const [t1, t2] = memoryPair();
    const a = new PeerSync(host.doc, host.awareness, [t1]);
    const b = new PeerSync(guest.doc, guest.awareness, [t2]);
    await settle();
    expect(guest.model.view('x')).toEqual(host.model.view('x'));

    guest.model.addCard(col, 'from the guest', 'mint', 'Guest');
    await settle();
    expect(host.model.view('x').columns[0].cards.map((c) => c.text)).toContain('from the guest');
    a.destroy();
    b.destroy();
  });

  it('shares presence and removes it when a peer leaves', async () => {
    const one = replica();
    const two = replica();
    one.awareness.setLocalState({ name: 'Ana', color: '#1864ab', editing: null });
    two.awareness.setLocalState({ name: 'Ben', color: '#c2255c', editing: 'card1' });
    const [t1, t2] = memoryPair();
    const a = new PeerSync(one.doc, one.awareness, [t1]);
    const b = new PeerSync(two.doc, two.awareness, [t2]);
    await settle();
    expect(one.awareness.getStates().get(two.doc.clientID)).toMatchObject({
      name: 'Ben',
      editing: 'card1',
    });

    b.destroy();
    await settle();
    expect(one.awareness.getStates().has(two.doc.clientID)).toBe(false);
    a.destroy();
  });

  it('relays edits between transports (tab -> this tab -> another device)', async () => {
    const tab = replica();
    const middle = replica();
    const device = replica();
    const [t1, t2] = memoryPair();
    const [t3, t4] = memoryPair();
    const syncs = [
      new PeerSync(tab.doc, tab.awareness, [t1]),
      new PeerSync(middle.doc, middle.awareness, [t2, t3]),
      new PeerSync(device.doc, device.awareness, [t4]),
    ];
    await settle();
    tab.model.initialize('Relayed', 'retro');
    await settle();
    expect(device.model.view('x').title).toBe('Relayed');
    syncs.forEach((s) => s.destroy());
  });

  it('drops malformed messages', async () => {
    const one = replica();
    const [t1, t2] = memoryPair();
    const sync = new PeerSync(one.doc, one.awareness, [t1]);
    await settle();
    t2.send(new Uint8Array([0, 255, 255, 255, 255, 1, 2, 3]));
    t2.send(new Uint8Array([9, 9, 9]));
    await settle();
    expect(one.model.isEmpty).toBe(true);
    sync.destroy();
  });

  it('survives truncated, oversized and junk sync messages, then keeps syncing', async () => {
    const one = replica();
    const source = replica();
    source.model.initialize('Real board', 'retro');
    const update = Y.encodeStateAsUpdate(source.doc);
    const frame = (type: number, body: Uint8Array) => {
      const e = encoding.createEncoder();
      encoding.writeVarUint(e, type);
      encoding.writeVarUint8Array(e, body);
      return encoding.toUint8Array(e);
    };
    const [t1, t2] = memoryPair();
    const sync = new PeerSync(one.doc, one.awareness, [t1]);
    await settle();

    // A sync "update" message (type 0, step 2) whose Yjs update is cut off half way.
    const truncated = encoding.createEncoder();
    encoding.writeVarUint(truncated, 0);
    encoding.writeVarUint(truncated, 2);
    encoding.writeVarUint8Array(truncated, update.slice(0, Math.floor(update.length / 2)));
    t2.send(encoding.toUint8Array(truncated));
    // Random bytes posing as an update, and awareness that is not awareness.
    t2.send(
      frame(
        0,
        Uint8Array.from({ length: 64 }, (_, i) => (i * 37) % 256),
      ),
    );
    t2.send(frame(1, new Uint8Array([5, 1, 2])));
    // Bigger than any board: dropped before it is decoded.
    t2.send(new Uint8Array(MAX_MESSAGE_BYTES + 1));
    t2.send(new Uint8Array(0));
    await settle();
    expect(one.model.isEmpty).toBe(true);
    expect(one.awareness.getStates().size).toBe(1);

    // The board still works: a real update from the same peer applies.
    const good = encoding.createEncoder();
    encoding.writeVarUint(good, 0);
    encoding.writeVarUint(good, 2);
    encoding.writeVarUint8Array(good, update);
    t2.send(encoding.toUint8Array(good));
    await settle();
    expect(one.model.view('x').title).toBe('Real board');
    sync.destroy();
  });
});
