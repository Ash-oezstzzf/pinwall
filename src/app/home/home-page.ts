import { Dialog } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { LIMITS, TEMPLATES, TemplateId } from '../core/board-model';
import { createBoard, deleteLocalCopy } from '../core/board-session';
import { BOARD_ID_LENGTH, BOARD_KEY_LENGTH, randomId } from '../core/ids';
import { ProfileService } from '../core/profile.service';
import { RecentBoard, RecentBoardsService } from '../core/recent-boards.service';
import { ConfirmData, ConfirmDialog } from '../shared/confirm-dialog';
import { homeTour } from '../shared/tour-steps';
import { TourService } from '../shared/tour.service';

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home-page.html',
  styleUrl: './home-page.css',
})
export class HomePage {
  private readonly router = inject(Router);
  private readonly dialog = inject(Dialog);
  private readonly profile = inject(ProfileService);
  protected readonly recent = inject(RecentBoardsService);

  protected readonly templates = (Object.keys(TEMPLATES) as TemplateId[]).map((id) => ({
    id,
    ...TEMPLATES[id],
  }));
  protected readonly maxTitle = LIMITS.title;
  protected readonly title = signal('');
  protected readonly template = signal<TemplateId>('retro');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  constructor() {
    const tour = inject(TourService);
    const unregister = tour.register(
      homeTour(() => {
        tour.queueNextPage();
        void this.create(new Event('submit'), true);
      }),
    );
    inject(DestroyRef).onDestroy(unregister);
  }

  async create(event: Event, sample = false): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const id = randomId(BOARD_ID_LENGTH);
    const key = randomId(BOARD_KEY_LENGTH);
    const template: TemplateId = sample ? 'retro' : this.template();
    const title = sample ? 'Sample retro' : this.title().trim() || TEMPLATES[template].name;
    try {
      await createBoard(id, title, template, sample ? this.profile.profile().name : undefined);
      this.recent.remember({ id, key, title });
      await this.router.navigate(['/b', id], { fragment: key });
    } catch {
      this.error.set(
        'This browser would not let Pinwall store the board (private mode can block storage). Try a normal window.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  async forget(board: RecentBoard): Promise<void> {
    const ref = this.dialog.open<boolean, ConfirmData>(ConfirmDialog, {
      data: {
        title: `Remove “${board.title}” from this device?`,
        message:
          'Your copy of the board is deleted from this browser. People you shared it with keep theirs, and you can rejoin with the link.',
        confirm: 'Remove',
      },
    });
    if (await firstValueFrom(ref.closed)) {
      this.recent.forget(board.id);
      await deleteLocalCopy(board.id).catch(() => undefined);
    }
  }
}
