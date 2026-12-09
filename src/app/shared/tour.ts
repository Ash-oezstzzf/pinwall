import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TourService, findTarget } from './tour.service';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}
interface CardPlace {
  top: number | null;
  bottom: number | null;
  left: number | null;
  docked: boolean;
}

const GAP = 12;
const EDGE = 8;
const PAD = 6;
/** Below this width the card docks to the top or bottom edge, like the assistant's sheet. */
const NARROW = 600;

/**
 * The guided tour: dims the page, cuts a hole around the element being explained, and puts a
 * card next to it. It is a modal dialog: focus stays in the card, Esc ends the tour and focus
 * goes back to the help button.
 */
@Component({
  selector: 'app-tour',
  imports: [CdkTrapFocus],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'onKey($event)' },
  template: `
    @if (tour.current(); as step) {
      <div class="blocker" aria-hidden="true"></div>
      @if (hole(); as h) {
        <div
          class="hole"
          aria-hidden="true"
          [style.top.px]="h.top"
          [style.left.px]="h.left"
          [style.width.px]="h.width"
          [style.height.px]="h.height"
        ></div>
      } @else {
        <div class="dim" aria-hidden="true"></div>
      }
      <section
        #card
        class="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        cdkTrapFocus
        [class.docked]="place().docked"
        [style.top.px]="place().top"
        [style.bottom.px]="place().bottom"
        [style.left.px]="place().left"
      >
        <div class="head">
          <p class="count mono">Tour · {{ tour.index() + 1 }} of {{ tour.steps().length }}</p>
          <button
            type="button"
            class="close btn small icon ghost"
            (click)="tour.stop()"
            aria-label="End the tour"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <h2 id="tour-title" #title tabindex="-1">{{ step.title }}</h2>
        <div id="tour-body">
          <p>{{ step.body }}</p>
          @if (step.points?.length) {
            <ul>
              @for (p of step.points; track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }
        </div>
        <div class="progress" aria-hidden="true">
          @for (s of tour.steps(); track $index) {
            <span [class.on]="$index <= tour.index()"></span>
          }
        </div>
        <div class="actions">
          @if (tour.index() > 0) {
            <button type="button" class="btn small" (click)="tour.back()">Back</button>
          }
          <span class="spacer"></span>
          @if (step.action; as action) {
            <button type="button" class="btn small" (click)="runAction(action.run)">
              {{ action.label }}
            </button>
          }
          <button type="button" class="btn small primary" (click)="tour.next()">
            {{ last() ? 'Finish' : 'Next' }}
            @if (!last()) {
              <span aria-hidden="true">→</span>
            }
          </button>
        </div>
      </section>
    }
  `,
  styles: `
    .blocker {
      position: fixed;
      inset: 0;
      z-index: 1000;
    }
    .dim,
    .hole {
      position: fixed;
      z-index: 1001;
      pointer-events: none;
    }
    .dim {
      inset: 0;
      background: rgba(10, 9, 14, 0.62);
    }
    .hole {
      border-radius: 10px;
      outline: 3px solid var(--accent);
      outline-offset: 2px;
      box-shadow: 0 0 0 200vmax rgba(10, 9, 14, 0.62);
      transition:
        top 0.25s ease,
        left 0.25s ease,
        width 0.25s ease,
        height 0.25s ease;
    }
    .card {
      position: fixed;
      z-index: 1002;
      display: grid;
      gap: 0.6rem;
      width: min(380px, calc(100vw - 16px));
      max-height: calc(100vh - 16px);
      overflow-y: auto;
      padding: 0.9rem 1.1rem 1rem;
      border: 2.5px solid var(--line);
      border-radius: var(--radius);
      background: var(--surface);
      color: var(--ink);
      box-shadow: 6px 6px 0 var(--shadow);
    }
    .card.docked {
      left: 8px !important;
      right: 8px;
      width: auto;
      max-height: 55vh;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .count {
      margin: 0;
      font-size: 0.75rem;
      color: var(--ink-soft);
      letter-spacing: 0.04em;
    }
    h2 {
      margin: 0;
      font-size: 1.25rem;
      letter-spacing: -0.02em;
    }
    h2:focus {
      outline: none;
    }
    #tour-body p {
      margin: 0;
      line-height: 1.5;
    }
    ul {
      display: grid;
      gap: 0.3rem;
      margin: 0.55rem 0 0;
      padding-left: 1.1rem;
      color: var(--ink-soft);
      font-size: 0.92rem;
    }
    .progress {
      display: flex;
      gap: 4px;
    }
    .progress span {
      flex: 1;
      height: 4px;
      border-radius: 2px;
      background: var(--line-soft);
    }
    .progress span.on {
      background: var(--accent);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .spacer {
      flex: 1;
    }
    @media (prefers-reduced-motion: reduce) {
      .hole {
        transition: none;
      }
    }
  `,
})
export class Tour {
  protected readonly tour = inject(TourService);
  private readonly card = viewChild<ElementRef<HTMLElement>>('card');
  private readonly title = viewChild<ElementRef<HTMLElement>>('title');

  protected readonly hole = signal<Box | null>(null);
  protected readonly place = signal<CardPlace>({
    top: null,
    bottom: null,
    left: null,
    docked: false,
  });
  protected readonly last = computed(() => this.tour.index() === this.tour.steps().length - 1);

  private frame = 0;
  private pendingStep = false;
  private pendingFocus = false;

  constructor() {
    // Each new step: bring its element into view, then place the hole and card and move focus.
    effect(() => {
      const step = this.tour.current();
      if (!step) return;
      untracked(() => {
        const el = step.target ? findTarget(step.target) : null;
        el?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        this.schedule(true);
      });
    });

    const relayout = () => this.tour.active() && this.schedule(false);
    window.addEventListener('resize', relayout);
    window.addEventListener('scroll', relayout, true);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('resize', relayout);
      window.removeEventListener('scroll', relayout, true);
      cancelAnimationFrame(this.frame);
    });
  }

  protected onKey(event: KeyboardEvent): void {
    if (!this.tour.active()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.tour.stop();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.tour.next();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.tour.back();
    }
  }

  protected runAction(run: () => void): void {
    this.tour.stop();
    run();
  }

  /** Measure after the card has rendered with the new text (two frames: render, then layout). */
  private schedule(newStep: boolean): void {
    // A scroll caused by moving to the new step must not cancel that step's room-making and focus.
    this.pendingStep ||= newStep;
    this.pendingFocus ||= newStep;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.layout();
      const fresh = this.pendingStep;
      this.pendingStep = false;
      if (fresh) this.makeRoom();
      this.frame = requestAnimationFrame(() => {
        this.layout();
        if (this.pendingFocus) {
          this.pendingFocus = false;
          this.title()?.nativeElement.focus({ preventScroll: true });
        }
      });
    });
  }

  /** On a narrow screen, scroll the page so the element sits in the space above the docked card. */
  private makeRoom(): void {
    const step = this.tour.current();
    const card = this.card()?.nativeElement;
    const el = step?.target ? findTarget(step.target) : null;
    if (!card || !el || document.documentElement.clientWidth >= NARROW) return;
    const r = el.getBoundingClientRect();
    const free = window.innerHeight - card.offsetHeight - EDGE - GAP;
    const want = Math.max(EDGE + PAD, (free - r.height) / 2);
    window.scrollBy({ top: r.top - want, behavior: 'instant' });
    this.layout();
  }

  private layout(): void {
    const step = this.tour.current();
    const card = this.card()?.nativeElement;
    if (!step || !card) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const el = step.target ? findTarget(step.target) : null;
    const r = el?.getBoundingClientRect();
    const box: Box | null = r
      ? {
          top: Math.max(EDGE / 2, r.top - PAD),
          left: Math.max(EDGE / 2, r.left - PAD),
          width: Math.min(r.width + PAD * 2, vw - EDGE),
          height: Math.min(r.height + PAD * 2, vh - EDGE),
        }
      : null;
    this.hole.set(box);

    const w = card.offsetWidth;
    const h = card.offsetHeight;
    if (vw < NARROW) {
      // Dock to the bottom edge; makeRoom() has scrolled the element into the space above.
      // Only if it still sits under the card (the page can't scroll further) dock to the top.
      const covered = box ? box.top + box.height > vh - EDGE - h - GAP : false;
      const roomAbove = box ? box.top > h + EDGE + GAP : false;
      this.place.set(
        covered && roomAbove
          ? { top: EDGE, bottom: null, left: EDGE, docked: true }
          : { top: null, bottom: EDGE, left: EDGE, docked: true },
      );
      return;
    }
    if (!box) {
      this.place.set({ top: (vh - h) / 2, bottom: null, left: (vw - w) / 2, docked: false });
      return;
    }
    const clampX = (x: number) => Math.min(Math.max(x, EDGE), vw - w - EDGE);
    const clampY = (y: number) => Math.min(Math.max(y, EDGE), vh - h - EDGE);
    const below = box.top + box.height + GAP;
    const above = box.top - GAP - h;
    if (below + h <= vh - EDGE) {
      this.place.set({ top: below, bottom: null, left: clampX(box.left), docked: false });
    } else if (above >= EDGE) {
      this.place.set({ top: above, bottom: null, left: clampX(box.left), docked: false });
    } else {
      // A tall element: put the card beside it, on whichever side has room.
      const right = box.left + box.width + GAP;
      const left = right + w <= vw - EDGE ? right : box.left - GAP - w;
      this.place.set({ top: clampY(box.top), bottom: null, left: clampX(left), docked: false });
    }
  }
}
