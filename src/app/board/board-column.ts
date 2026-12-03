import { Dialog } from '@angular/cdk/dialog';
import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { CdkMenu, CdkMenuItem, CdkMenuTrigger } from '@angular/cdk/menu';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CardView, ColumnView, LIMITS, NOTE_COLORS, NoteColor } from '../core/board-model';
import { ConfirmData, ConfirmDialog } from '../shared/confirm-dialog';
import { BoardContext } from './board-context';
import { COLOR_NAMES, NoteCard } from './note-card';

const COMPOSER_COLOR = 'pinwall:composer-color';

@Component({
  selector: 'app-board-column',
  imports: [CdkDropList, CdkDrag, CdkMenuTrigger, CdkMenu, CdkMenuItem, NoteCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './board-column.html',
  styleUrl: './board-column.css',
})
export class BoardColumn {
  protected readonly ctx = inject(BoardContext);
  private readonly dialog = inject(Dialog);
  readonly column = input.required<ColumnView>();
  readonly index = input.required<number>();

  protected readonly colors = NOTE_COLORS;
  protected readonly colorNames = COLOR_NAMES;
  protected readonly maxText = LIMITS.text;
  protected readonly maxTitle = LIMITS.columnTitle;
  protected readonly draft = signal('');
  protected readonly color = signal<NoteColor>(initialColor());
  protected readonly renaming = signal(false);
  protected readonly sortedByVotes = computed(() => this.ctx.sort() === 'votes');

  private readonly composer = viewChild<ElementRef<HTMLTextAreaElement>>('composer');
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('renameInput');
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');

  protected add(event?: Event): void {
    event?.preventDefault();
    if (this.ctx.addCard(this.column().id, this.draft(), this.color())) {
      this.draft.set('');
      this.composer()?.nativeElement.focus();
    }
  }

  protected composerKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) this.add(event);
  }

  protected pickColor(color: NoteColor): void {
    this.color.set(color);
    try {
      localStorage.setItem(COMPOSER_COLOR, color);
    } catch {
      // Not remembered; fine.
    }
  }

  protected drop(event: CdkDragDrop<string, string, CardView>): void {
    const sameColumn = event.previousContainer === event.container;
    if (sameColumn && (event.previousIndex === event.currentIndex || this.sortedByVotes())) return;
    // Sorted by votes, the drop position means nothing; keep the note's manual place at the top.
    const index = this.sortedByVotes() ? 0 : event.currentIndex;
    this.ctx.moveTo(event.item.data.id, this.column().id, index);
  }

  protected startRename(): void {
    this.renaming.set(true);
    queueMicrotask(() => this.renameInput()?.nativeElement.select());
  }

  protected finishRename(value: string | null): void {
    if (!this.renaming()) return;
    this.renaming.set(false);
    if (value !== null) this.ctx.session()?.step((m) => m.renameColumn(this.column().id, value));
    queueMicrotask(() => this.menuButton()?.nativeElement.focus());
  }

  protected renameKey(event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.finishRename(input.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.finishRename(null);
    }
  }

  protected move(by: -1 | 1): void {
    const target = this.index() + by;
    const total = this.ctx.view()?.columns.length ?? 0;
    if (target < 0 || target >= total) return;
    this.ctx.session()?.step((m) => m.moveColumn(this.column().id, target));
    this.ctx.announce(`Column moved to position ${target + 1} of ${total}.`);
  }

  protected async remove(): Promise<void> {
    const column = this.column();
    const count = column.cards.length;
    const ref = this.dialog.open<boolean, ConfirmData>(ConfirmDialog, {
      data: {
        title: `Delete the “${column.title}” column?`,
        message: count
          ? `Its ${count === 1 ? 'note goes' : count + ' notes go'} with it, for everyone on the board. You can undo this with Ctrl+Z.`
          : 'It goes for everyone on the board. You can undo this with Ctrl+Z.',
        confirm: 'Delete column',
      },
    });
    if (await firstValueFrom(ref.closed)) {
      this.ctx.session()?.step((m) => m.removeColumn(column.id));
      this.ctx.showToast(`Column “${column.title}” deleted.`, true);
    }
  }
}

function initialColor(): NoteColor {
  try {
    const saved = localStorage.getItem(COMPOSER_COLOR) as NoteColor | null;
    if (saved && NOTE_COLORS.includes(saved)) return saved;
  } catch {
    // Use the default below.
  }
  return 'sun';
}
