import { Transport } from './transport';

export type P2pStatus = 'connecting' | 'online' | 'unreachable';

/**
 * Other devices, over WebRTC data channels via Trystero. Peers find each other through public
 * Nostr relays, but the relays only see encrypted handshakes: the room password is the board key
 * from the URL fragment, so neither the relays nor this site's host can read or join the board.
 * Board data then flows browser to browser, encrypted by WebRTC (DTLS).
 *
 * Loaded lazily, so the app works (and loads fast) even if this part never connects.
 */
export async function openP2pTransport(
  boardId: string,
  key: string,
  onStatus: (status: P2pStatus) => void,
): Promise<Transport> {
  const { joinRoom } = await import('trystero');
  const room = joinRoom({ appId: 'pinwall.ash-oezstzzf.github.io', password: key }, boardId);
  const channel = room.makeAction<Uint8Array>('yjs');
  let closed = false;

  onStatus('connecting');
  room.ready.then(
    () => !closed && onStatus('online'),
    () => !closed && onStatus('unreachable'),
  );
  room.onError((error) => {
    if (!closed && error.code === 'relay-failed') onStatus('unreachable');
  });

  return {
    kind: 'p2p',
    send(data, to) {
      channel.send(data, to ? { target: to } : undefined).catch(() => {
        // A peer that just left; the next sync round catches up.
      });
    },
    onMessage(handler) {
      channel.onMessage((data, context) => {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
        handler(bytes, context.peerId);
      });
    },
    onPeerJoin(handler) {
      room.onPeerJoin(({ peerId }) => handler(peerId), { replay: true });
    },
    onPeerLeave(handler) {
      room.onPeerLeave(({ peerId }) => handler(peerId));
    },
    destroy() {
      closed = true;
      void room.leave();
    },
  };
}
