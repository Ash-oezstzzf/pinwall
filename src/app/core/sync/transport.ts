/**
 * A way to reach other copies of the board. The sync protocol does not care how bytes travel:
 * the same code runs over a BroadcastChannel (tabs of this browser), WebRTC (other devices)
 * and an in-memory pair (tests).
 */
export interface Transport {
  readonly kind: 'tabs' | 'p2p' | 'memory';
  /** Sends to one peer, or to every peer when `to` is omitted. */
  send(data: Uint8Array, to?: string): void;
  onMessage(handler: (data: Uint8Array, from: string) => void): void;
  onPeerJoin(handler: (peer: string) => void): void;
  onPeerLeave(handler: (peer: string) => void): void;
  destroy(): void;
}

/** Largest message accepted from a peer; a whole board is far smaller. */
export const MAX_MESSAGE_BYTES = 2_000_000;

/** Two connected transports, for tests and for the in-browser sync demo. */
export function memoryPair(): [Transport, Transport] {
  const make = (self: string) => {
    const handlers = {
      message: [] as ((data: Uint8Array, from: string) => void)[],
      join: [] as ((peer: string) => void)[],
      leave: [] as ((peer: string) => void)[],
    };
    let other: ReturnType<typeof make> | null = null;
    let open = true;
    const transport: Transport & {
      handlers: typeof handlers;
      connect(to: ReturnType<typeof make>): void;
      self: string;
    } = {
      kind: 'memory',
      self,
      handlers,
      connect(to) {
        other = to;
      },
      send(data) {
        if (open && other) {
          const copy = data.slice();
          queueMicrotask(() => other?.handlers.message.forEach((h) => h(copy, self)));
        }
      },
      onMessage: (h) => void handlers.message.push(h),
      onPeerJoin: (h) => void handlers.join.push(h),
      onPeerLeave: (h) => void handlers.leave.push(h),
      destroy() {
        if (!open) return;
        open = false;
        other?.handlers.leave.forEach((h) => h(self));
      },
    };
    return transport;
  };
  const a = make('a');
  const b = make('b');
  a.connect(b);
  b.connect(a);
  // Announce each side to the other once both have registered their handlers.
  queueMicrotask(() => {
    a.handlers.join.forEach((h) => h('b'));
    b.handlers.join.forEach((h) => h('a'));
  });
  return [a, b];
}
