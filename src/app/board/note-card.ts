import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { CdkMenu, CdkMenuItem, CdkMenuItemRadio, CdkMenuTrigger } from '@angular/cdk/menu';
import {
  ChangeDetectionStrategy,
  AfterViewInit,
  Component,
  OnDestroy,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import * as Y from 'yjs';
import {
  CardView,
  LIMITS,
  LOCAL,
  MAX_SHOWN_TEXT,
  NOTE_COLORS,
  NoteColor,
} from '../core/board-model';
import { DeltaOp, diffText, transformIndex } from '../core/text-diff';
import { BoardContext } from './board-context';

export const COLOR_NAMES: Record<NoteColor, string> = {
  sun: 'Sun',
  rose: 'Rose',
  sky: 'Sky',
  mint: 'Mint',
  tangerine: 'Tangerine',
  lilac: 'Lilac',
};

/** A small stable tilt per note, so the wall looks pinned by hand but never shuffles. */
function tiltOf(id: string): number {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return ((Math.abs(hash) % 9) - 4) * 0.45;
}

@Component({
  selector: 'app-note-card',
  imports: [CdkDragHandle, CdkMenuTrigger, CdkMenu, CdkMenuItem, CdkMenuItemRadio],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './note-card.html',
  styleUrl: './note-card.css',
  host: {
    '[style.--tilt.deg]': 'tilt()',
    '[class.spotlight]': 'ctx.spotlight() === card().id',
  },
})
export class NoteCard implements AfterViewInit, OnDestroy {
  protected readonly ctx = inject(BoardContext);
  readonly card = input.required<CardView>();
  readonly columnTitle = input.required<string>();
  readonly position = input.required<number>();

  protected readonly colors = NOTE_COLORS;
  protected readonly colorNames = COLOR_NAMES;
  protected readonly maxText = LIMITS.text;

  private readonly textarea = viewChild.required<ElementRef<HTMLTextAreaElement>>('text');
  private readonly handle = viewChild.required<ElementRef<HTMLButtonElement>>('handle');

  protected readonly editors = computed(() => this.ctx.editors().get(this.card().id) ?? []);
  protected readonly otherColumns = computed(() =>
    (this.ctx.view()?.columns ?? []).filter((c) => c.id !== this.card().columnId),
  );
  protected readonly label = computed(() => {
    const card = this.card();
    const votes = card.votes === 1 ? '1 vote' : `${card.votes} votes`;
    if (card.concealed) return `Hidden note ${this.position()} in ${this.columnTitle()}, ${votes}`;
    return `Note ${this.position()} in ${this.columnTitle()}, by ${card.author || 'someone'}, ${votes}`;
  });

  /** Only the flag: the textarea is filled or emptied when the note is hidden or revealed. */
  private readonly concealed = computed(() => this.card().concealed);

  /** Only the id: re-binding on every edit would reset the caret. */
  protected readonly tilt = computed(() => tiltOf(this.cardId()));
  private readonly cardId = computed(() => this.card().id);
  private ytext: Y.Text | null = null;

  constructor() {
    // Keyboard moves re-create the note in its new place; give it focus back there.
    effect(() => {
      if (this.ctx.focusRequest() === this.cardId()) {
        this.ctx.focusRequest.set(null);
        queueMicrotask(() => this.handle().nativeElement.focus());
      }
    });
    // Hidden notes keep their text out of the page; revealing fills it in.
    effect(() => {
      const concealed = this.concealed();
      const el = this.textarea().nativeElement;
      if (!this.ytext) return;
      el.value = concealed ? '' : shown(this.ytext);
    });
  }

  /** Notes are tracked by id, so one instance always shows the same note: bind its text once. */
  ngAfterViewInit(): void {
    const ytext = this.ctx.session()?.model.textOf(this.card().id) ?? null;
    if (!ytext) return;
    this.ytext = ytext;
    this.textarea().nativeElement.value = this.card().concealed ? '' : shown(ytext);
    ytext.observe(this.observer);
  }

  ngOnDestroy(): void {
    this.ytext?.unobserve(this.observer);
    this.ytext = null;
  }

  private readonly observer = (event: Y.YTextEvent) => this.applyRemote(event);

  protected onInput(): void {
    const ytext = this.ytext;
    if (!ytext?.doc || this.card().concealed) return;
    const el = this.textarea().nativeElement;
    const change = diffText(ytext.toString(), el.value.slice(0, LIMITS.text));
    if (!change) return;
    ytext.doc.transact(() => {
      if (change.remove) ytext.delete(change.index, change.remove);
      if (change.insert) ytext.insert(change.index, change.insert);
    }, LOCAL);
  }

  protected onFocus(): void {
    this.ctx.session()?.setEditing(this.card().id);
  }

  protected onBlur(): void {
    this.ctx.session()?.setEditing(null);
  }

  protected onTextKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.handle().nativeElement.focus();
      event.preventDefault();
    }
  }

  protected onHandleKey(event: KeyboardEvent): void {
    const moves: Record<string, [-1 | 0 | 1, -1 | 0 | 1]> = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      this.ctx.moveBy(this.card().id, ...move);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (this.card().concealed) return;
      this.textarea().nativeElement.focus();
    } else if (event.key === 'Delete') {
      event.preventDefault();
      this.ctx.deleteCard(this.card().id);
    }
  }

  /** Another person (or undo) changed the text: update the textarea and keep the caret in place. */
  private applyRemote(event: Y.YTextEvent): void {
    if (event.transaction.origin === LOCAL || this.card().concealed) return;
    const el = this.textarea().nativeElement;
    const next = shown(event.target);
    if (el.value === next) return;
    const focused = document.activeElement === el;
    const delta = event.delta as DeltaOp[];
    const start = transformIndex(delta, el.selectionStart);
    const end = transformIndex(delta, el.selectionEnd);
    el.value = next;
    if (focused) el.setSelectionRange(start, end);
  }
}

const shown = (text: Y.Text): string => text.toString().slice(0, MAX_SHOWN_TEXT);
