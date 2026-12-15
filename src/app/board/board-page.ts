import { Dialog } from '@angular/cdk/dialog';
import { CdkDropListGroup } from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { LIMITS } from '../core/board-model';
import { BoardSession, NetworkState, p2pEnabled, setP2pEnabled } from '../core/board-session';
import { isBoardId, isBoardKey } from '../core/ids';
import { BOARD_TOUR } from '../shared/tour-steps';
import { TourService } from '../shared/tour.service';
import { RecentBoardsService } from '../core/recent-boards.service';
import { AssistantPanel } from '../ai/assistant-panel';
import { BoardColumn } from './board-column';
import { BoardContext } from './board-context';
import { ShareData, ShareDialog } from './share-dialog';

const NETWORK_TEXT: Record<NetworkState, { label: string; detail: string }> = {
  offline: {
    label: 'Offline',
    detail: 'You are offline. Edits are saved here and sync when you reconnect.',
  },
  local: {
    label: 'This browser',
    detail: 'Peer to peer is off. The board syncs between tabs of this browser only.',
  },
  connecting: { label: 'Connecting', detail: 'Looking for other people on this board…' },
  online: { label: 'Live', detail: 'Connected. Edits sync with everyone who has the board open.' },
  unreachable: {
    label: 'No relay',
    detail:
      'Could not reach the public relays. Edits are saved here and sync when someone connects.',
  },
};

@Component({
  selector: 'app-board-page',
  imports: [RouterLink, CdkDropListGroup, BoardColumn, AssistantPanel],
  providers: [BoardContext],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './board-page.html',
  styleUrl: './board-page.css',
  host: {
    '(document:keydown)': 'onKey($event)',
  },
})
export class BoardPage {
  protected readonly ctx = inject(BoardContext);
  private readonly dialog = inject(Dialog);
  private readonly recent = inject(RecentBoardsService);
  private readonly titleService = inject(Title);
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment, { initialValue: null });

  readonly boardId = input.required<string>();

  /** The board key comes from the #fragment, which browsers never send to a server. */
  protected readonly key = computed(() => this.fragment() ?? '');
  protected readonly problem = computed<'id' | 'key' | null>(() => {
    if (!isBoardId(this.boardId())) return 'id';
    if (!isBoardKey(this.key())) return 'key';
    return null;
  });

  protected readonly session = this.ctx.session;
  protected readonly view = this.ctx.view;
  protected readonly maxTitle = LIMITS.title;
  protected readonly maxColumns = LIMITS.columns;
  private readonly p2p = signal(p2pEnabled());
  protected readonly assistantOpen = signal(false);

  /** Retro timer: the minute choices, whether the start bar is open, and a clock that ticks while it runs. */
  protected readonly timerChoices = [3, 5, 10];
  protected readonly timerOpen = signal(false);
  private readonly now = signal(Date.now());
  protected readonly timer = computed(() => {
    const timer = this.view()?.timer;
    if (!timer) return null;
    const left = Math.max(0, timer.endsAt - this.now());
    // A timer that ran out long ago is an old board, not news.
    if (!left && this.now() - timer.endsAt > STALE_TIMER_MS) return null;
    const seconds = Math.ceil(left / 1000);
    const minutes = Math.floor(seconds / 60);
    return {
      done: left === 0,
      clock: `${minutes}:${String(seconds % 60).padStart(2, '0')}`,
      spoken: spokenTime(minutes, seconds % 60),
      of: Math.round(timer.duration / 60_000),
      progress: Math.min(1, left / timer.duration),
    };
  });

  protected readonly network = computed(() => {
    const state = this.session()?.network() ?? 'local';
    return { state, ...NETWORK_TEXT[state] };
  });
  protected readonly people = computed(() => this.session()?.people() ?? []);
  protected readonly shownPeople = computed(() => this.people().slice(0, 5));

  constructor() {
    // One session per board; a new id, key or sync setting opens a fresh one.
    effect((onCleanup) => {
      const id = this.boardId();
      const key = this.key();
      const p2p = this.p2p();
      if (this.problem()) return;
      const profile = untracked(() => this.ctx.profile.profile());
      const session = new BoardSession(id, key, profile, { p2p });
      this.ctx.session.set(session);
      onCleanup(() => {
        this.ctx.session.set(null);
        session.destroy();
      });
    });

    // Keep this device's list of boards, and the tab title, in step with the board's name.
    effect(() => {
      const view = this.view();
      const session = this.session();
      if (!session?.loaded() || !view || session.empty()) return;
      untracked(() =>
        this.recent.remember({ id: session.boardId, key: session.key, title: view.title }),
      );
      this.titleService.setTitle(`${view.title} · Pinwall`);
    });

    // A changed name or colour shows for everyone straight away.
    effect(() => {
      const { name, color } = this.ctx.profile.profile();
      untracked(() => this.session())?.setIdentity(name, color);
    });

    // The tour: registered for this page, and started here if the home tour led to this board.
    const tour = inject(TourService);
    const unregisterTour = tour.register(BOARD_TOUR);
    effect(() => {
      const session = this.session();
      if (!session?.loaded() || !this.view() || session.empty()) return;
      if (untracked(() => tour.takeQueued())) setTimeout(() => tour.start(), 300);
    });

    // The clock ticks only while a timer is set.
    effect((onCleanup) => {
      if (!this.view()?.timer) return;
      this.now.set(Date.now());
      const tick = setInterval(() => this.now.set(Date.now()), 250);
      onCleanup(() => clearInterval(tick));
    });

    // "Time's up" is announced once, when it runs out while you are watching.
    let lastLeft: { endsAt: number; done: boolean } | null = null;
    effect(() => {
      const endsAt = this.view()?.timer?.endsAt ?? 0;
      const done = this.timer()?.done ?? false;
      if (endsAt && done && lastLeft?.endsAt === endsAt && !lastLeft.done) {
        untracked(() => this.ctx.announce('Time’s up.'));
      }
      lastLeft = endsAt ? { endsAt, done } : null;
    });

    inject(DestroyRef).onDestroy(() => {
      unregisterTour();
      this.ctx.dismissToast();
      this.titleService.setTitle('Pinwall · live boards, peer to peer');
    });
  }

  protected rename(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim();
    if (value) this.session()?.step((m) => m.setTitle(value));
    else input.value = this.view()?.title ?? '';
  }

  protected titleKey(event: KeyboardEvent): void {
    if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
    if (event.key === 'Escape') {
      const input = event.target as HTMLInputElement;
      input.value = this.view()?.title ?? '';
      input.blur();
    }
  }

  protected toggleSort(): void {
    const session = this.session();
    if (!session) return;
    session.sort.update((s) => (s === 'manual' ? 'votes' : 'manual'));
    this.ctx.announce(
      session.sort() === 'votes' ? 'Sorted by most votes.' : 'Showing your manual order.',
    );
  }

  /** How many notes the reveal would show: everyone else's, while the board is hidden. */
  protected hiddenCount(): number {
    const view = this.view();
    if (!view?.hidden) return 0;
    return view.columns.reduce((n, c) => n + c.cards.filter((card) => card.concealed).length, 0);
  }

  protected toggleHidden(): void {
    this.ctx.setHidden(!this.view()?.hidden);
  }

  protected toggleTimer(): void {
    this.timerOpen.update((open) => !open);
  }

  protected startTimer(minutes: number): void {
    this.ctx.startTimer(minutes);
    this.timerOpen.set(false);
  }

  protected extendTimer(): void {
    this.ctx.extendTimer(1);
  }

  protected stopTimer(): void {
    this.ctx.clearTimer();
    this.timerOpen.set(false);
    setTimeout(() => document.getElementById('timer-toggle')?.focus());
  }

  protected addColumn(): void {
    let id: string | null = null;
    this.session()?.step((m) => (id = m.addColumn('New column')));
    if (!id) return;
    this.ctx.announce('Column added at the end of the board.');
    // Scroll the new column into view on narrow screens.
    setTimeout(
      () =>
        document
          .getElementById('col-' + id)
          ?.scrollIntoView({ behavior: 'smooth', inline: 'end', block: 'nearest' }),
      50,
    );
  }

  protected toggleAssistant(): void {
    this.assistantOpen.update((open) => !open);
  }

  protected closeAssistant(): void {
    this.assistantOpen.set(false);
    document.getElementById('assistant-toggle')?.focus();
  }

  protected undo(): void {
    this.ctx.undo();
  }

  protected redo(): void {
    this.session()?.redo();
  }

  protected exportMarkdown(): void {
    const session = this.session();
    const view = this.view();
    if (!session || !view) return;
    const blob = new Blob(
      [session.model.toMarkdown(this.ctx.profile.profile().id, session.sort())],
      { type: 'text/markdown' },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug(view.title)}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.ctx.showToast('Board saved as Markdown.');
  }

  protected async share(): Promise<void> {
    const ref = this.dialog.open<boolean | undefined, ShareData>(ShareDialog, {
      data: { url: location.href, p2p: this.p2p() },
    });
    const result = await firstValueFrom(ref.closed);
    if (result === undefined) return;
    setP2pEnabled(result);
    this.p2p.set(result);
    this.ctx.showToast(
      result
        ? 'Peer-to-peer sync is on.'
        : 'Peer-to-peer sync is off. Only this browser’s tabs sync.',
    );
  }

  protected onKey(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const target = event.target as HTMLElement | null;
    // Text fields keep their own undo.
    if (target?.closest('input, textarea, [contenteditable="true"]')) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      this.undo();
    } else if ((key === 'z' && event.shiftKey) || key === 'y') {
      event.preventDefault();
      this.redo();
    }
  }

  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .map((part) => part[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }
}

/** After this long, a finished timer is no longer shown. */
const STALE_TIMER_MS = 10 * 60_000;

function spokenTime(minutes: number, seconds: number): string {
  const parts = [];
  if (minutes) parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
  if (seconds || !minutes) parts.push(`${seconds} ${seconds === 1 ? 'second' : 'seconds'}`);
  return `${parts.join(' ')} left`;
}

function slug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'board'
  );
}
