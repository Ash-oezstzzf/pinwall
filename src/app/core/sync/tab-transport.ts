import { randomId } from '../ids';
import { Transport } from './transport';

type Envelope =
  | { t: 'hello'; from: string }
  | { t: 'here'; from: string; to: string }
  | { t: 'bye'; from: string }
  | { t: 'msg'; from: string; to?: string; data: Uint8Array };

/**
 * Other tabs of this browser, over a BroadcastChannel. Works offline and needs no permission;
 * the end-to-end tests also use it to open one board in two pages and watch them sync.
 */
export class TabTransport implements Transport {
  readonly kind = 'tabs' as const;
  private readonly id = randomId(8);
  private readonly channel: BroadcastChannel;
  private readonly peers = new Set<string>();
  private messageHandlers: ((data: Uint8Array, from: string) => void)[] = [];
  private joinHandlers: ((peer: string) => void)[] = [];
  private leaveHandlers: ((peer: string) => void)[] = [];

  constructor(boardId: string) {
    this.channel = new BroadcastChannel(`pinwall:${boardId}`);
    this.channel.onmessage = (event: MessageEvent<Envelope>) => this.handle(event.data);
    addEventListener('pagehide', this.sayBye);
    // Let handlers register before announcing, so the first replies are not missed.
    queueMicrotask(() => this.post({ t: 'hello', from: this.id }));
  }

  send(data: Uint8Array, to?: string): void {
    if (this.peers.size) this.post({ t: 'msg', from: this.id, to, data });
  }

  onMessage(handler: (data: Uint8Array, from: string) => void): void {
    this.messageHandlers.push(handler);
  }
  onPeerJoin(handler: (peer: string) => void): void {
    this.joinHandlers.push(handler);
  }
  onPeerLeave(handler: (peer: string) => void): void {
    this.leaveHandlers.push(handler);
  }

  destroy(): void {
    this.sayBye();
    removeEventListener('pagehide', this.sayBye);
    this.channel.close();
    this.messageHandlers = [];
    this.joinHandlers = [];
    this.leaveHandlers = [];
  }

  private handle(message: Envelope): void {
    if (!message || typeof message !== 'object' || message.from === this.id) return;
    switch (message.t) {
      case 'hello':
        this.post({ t: 'here', from: this.id, to: message.from });
        this.join(message.from);
        break;
      case 'here':
        if (message.to === this.id) this.join(message.from);
        break;
      case 'bye':
        if (this.peers.delete(message.from)) this.leaveHandlers.forEach((h) => h(message.from));
        break;
      case 'msg':
        if ((!message.to || message.to === this.id) && message.data instanceof Uint8Array) {
          this.join(message.from);
          this.messageHandlers.forEach((h) => h(message.data, message.from));
        }
        break;
    }
  }

  private join(peer: string): void {
    if (this.peers.has(peer)) return;
    this.peers.add(peer);
    this.joinHandlers.forEach((h) => h(peer));
  }

  private post(message: Envelope): void {
    try {
      this.channel.postMessage(message);
    } catch {
      // Channel closed.
    }
  }

  private readonly sayBye = (): void => this.post({ t: 'bye', from: this.id });
}
