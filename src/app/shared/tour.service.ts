import { Injectable, computed, signal } from '@angular/core';

/** One stop on a tour. With no target the card sits in the middle of the screen. */
export interface TourStep {
  /** Matches an element's data-tour attribute; the first visible one is highlighted. */
  target?: string;
  title: string;
  body: string;
  /** Short "try this" lines under the body. */
  points?: readonly string[];
  /** An extra button on this step, e.g. "Tour a sample board". */
  action?: { label: string; run: () => void };
}

const SEEN_KEY = 'pinwall:tour-seen';

/**
 * Pages register the tour for what they show; the help button starts it.
 * Steps whose element isn't on screen (an empty board has no notes) are left out when it starts.
 */
@Injectable({ providedIn: 'root' })
export class TourService {
  private readonly registered = signal<readonly TourStep[]>([]);
  private readonly running = signal<readonly TourStep[]>([]);
  readonly index = signal(0);
  /** Has this browser finished or skipped a tour? Until then the help button shows a dot. */
  readonly seen = signal(readSeen());

  readonly available = computed(() => this.registered().length > 0);
  readonly steps = this.running.asReadonly();
  readonly current = computed(() => this.running()[this.index()] ?? null);
  readonly active = computed(() => this.current() !== null);

  private returnFocus: HTMLElement | null = null;
  private queued = false;

  /** Returns a function that removes these steps again (call it when the page goes). */
  register(steps: readonly TourStep[]): () => void {
    this.registered.set(steps);
    return () => {
      if (this.registered() === steps) this.registered.set([]);
      if (this.active()) this.stop();
    };
  }

  start(): void {
    const steps = this.registered().filter((s) => !s.target || findTarget(s.target));
    if (!steps.length) return;
    this.returnFocus = document.activeElement as HTMLElement | null;
    this.index.set(0);
    this.running.set(steps);
  }

  next(): void {
    if (this.index() < this.running().length - 1) this.index.update((i) => i + 1);
    else this.stop();
  }

  back(): void {
    this.index.update((i) => Math.max(0, i - 1));
  }

  stop(): void {
    if (!this.active()) return;
    this.running.set([]);
    this.markSeen();
    const back = this.returnFocus;
    this.returnFocus = null;
    if (back?.isConnected) queueMicrotask(() => back.focus());
  }

  /** Start the next page's tour as soon as it registers (used to go from home to a board). */
  queueNextPage(): void {
    this.queued = true;
  }
  takeQueued(): boolean {
    const was = this.queued;
    this.queued = false;
    return was;
  }

  private markSeen(): void {
    this.seen.set(true);
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      // Private mode or storage full: the dot just shows again next time.
    }
  }
}

/** The first element with this data-tour value that takes up space on the page. */
export function findTarget(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

function readSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}
