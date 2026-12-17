import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Injectable, computed, inject, signal } from '@angular/core';
import { NoteColor } from '../core/board-model';
import { BoardSession } from '../core/board-session';
import { ProfileService } from '../core/profile.service';

export interface Toast {
  id: number;
  message: string;
  undo: boolean;
}

/**
 * Everything a column or note needs from the open board, provided by BoardPage so the child
 * components stay small. Board actions live here so pointer, keyboard and menu paths share one
 * implementation and one set of screen-reader announcements.
 */
@Injectable()
export class BoardContext {
  private readonly announcer = inject(LiveAnnouncer);
  readonly profile = inject(ProfileService);

  readonly session = signal<BoardSession | null>(null);
  /** The note whose drag handle should take focus after it re-renders (keyboard moves). */
  readonly focusRequest = signal<string | null>(null);
  /** A note to highlight briefly, such as one the assistant cites. */
  readonly spotlight = signal<string | null>(null);
  private spotlightTimer: ReturnType<typeof setTimeout> | undefined;
  readonly toast = signal<Toast | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  readonly view = computed(() => this.session()?.view() ?? null);
  readonly sort = computed(() => this.session()?.sort() ?? 'manual');
  /** Who is typing in which note, for the coloured rings. */
  readonly editors = computed(() => {
    const map = new Map<string, { name: string; color: string }[]>();
    for (const person of this.session()?.people() ?? []) {
      if (!person.editing) continue;
      map.set(person.editing, [...(map.get(person.editing) ?? []), person]);
    }
    return map;
  });

  addCard(columnId: string, text: string, color: NoteColor): boolean {
    let id: string | null = null;
    this.session()?.step((m) => {
      const { name, id: authorId } = this.profile.profile();
      id = m.addCard(columnId, text, color, name, authorId);
    });
    if (!id) return false;
    this.announce(`Note added to ${this.columnTitle(columnId)}.`);
    return true;
  }

  /** Keyboard moves: up/down within a column, left/right to the neighbouring column. */
  moveBy(cardId: string, dx: -1 | 0 | 1, dy: -1 | 0 | 1): void {
    const session = this.session();
    const view = this.view();
    if (!session || !view) return;
    const col = view.columns.findIndex((c) => c.cards.some((card) => card.id === cardId));
    if (col < 0) return;
    const index = view.columns[col].cards.findIndex((card) => card.id === cardId);
    const target = view.columns[col + dx];
    if (!target) return;
    if (dx === 0 && this.sort() === 'votes') {
      this.announce('Notes are sorted by votes. Switch to manual order to rearrange them.');
      return;
    }
    const others = target.cards.filter((c) => c.id !== cardId).length;
    const toIndex = Math.max(0, Math.min(dx === 0 ? index + dy : index, others));
    if (dx === 0 && toIndex === index) return;
    session.step((m) => m.moveCard(cardId, target.id, toIndex));
    this.focusRequest.set(cardId);
    this.announce(`Moved to ${target.title}, position ${toIndex + 1} of ${others + 1}.`);
  }

  moveTo(cardId: string, columnId: string, index: number, announce = true): void {
    const session = this.session();
    if (!session) return;
    session.step((m) => m.moveCard(cardId, columnId, index));
    if (announce) this.announce(`Moved to ${this.columnTitle(columnId)}.`);
  }

  deleteCard(cardId: string): void {
    this.session()?.step((m) => m.deleteCard(cardId));
    this.showToast('Note deleted.', true);
  }

  vote(cardId: string): void {
    this.session()?.step((m) => m.toggleVote(cardId, this.profile.profile().id));
  }

  /** Retro reveal mode: hide everyone else's notes, or reveal them all. */
  setHidden(hidden: boolean): void {
    this.session()?.step((m) => m.setHidden(hidden));
    this.announce(
      hidden
        ? 'Notes are hidden. Everyone sees only their own until someone reveals them.'
        : 'All notes revealed.',
    );
  }

  /** Moves focus to a note and highlights it for a moment. */
  showNote(cardId: string): void {
    clearTimeout(this.spotlightTimer);
    this.spotlight.set(cardId);
    this.focusRequest.set(cardId);
    this.spotlightTimer = setTimeout(() => this.spotlight.set(null), 2500);
  }

  /** Starts the shared retro timer for everyone on the board. */
  startTimer(minutes: number): void {
    this.session()?.model.startTimer(minutes * 60_000);
    this.announce(
      `Timer started: ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} for everyone.`,
    );
  }

  extendTimer(minutes: number): void {
    this.session()?.model.extendTimer(minutes * 60_000);
    this.announce(`Added ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} to the timer.`);
  }

  clearTimer(): void {
    this.session()?.model.clearTimer();
    this.announce('Timer stopped.');
  }

  setColor(cardId: string, color: NoteColor): void {
    this.session()?.step((m) => m.setColor(cardId, color));
  }

  undo(): void {
    this.session()?.undo();
    this.dismissToast();
  }

  showToast(message: string, undo = false): void {
    clearTimeout(this.toastTimer);
    this.toast.set({ id: Date.now(), message, undo });
    this.announce(undo ? `${message} Press Control Z to undo.` : message);
    this.toastTimer = setTimeout(() => this.toast.set(null), 6000);
  }

  dismissToast(): void {
    clearTimeout(this.toastTimer);
    this.toast.set(null);
  }

  announce(message: string): void {
    void this.announcer.announce(message, 'polite');
  }

  private columnTitle(columnId: string): string {
    return this.view()?.columns.find((c) => c.id === columnId)?.title ?? 'the column';
  }
}
