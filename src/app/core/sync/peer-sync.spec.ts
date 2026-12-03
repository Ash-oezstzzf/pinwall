import { describe, expect, it } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { BoardModel } from '../board-model';
import { PeerSync } from './peer-sync';
import { memoryPair } from './transport';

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
});
