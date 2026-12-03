import { Injectable, signal } from '@angular/core';
import { isBoardId, isBoardKey } from './ids';

export interface RecentBoard {
  id: string;
  key: string;
  title: string;
  openedAt: number;
}

const STORAGE_KEY = 'pinwall:boards';
const MAX_BOARDS = 24;

/** Boards opened on this device, newest first. The list never leaves the browser. */
@Injectable({ providedIn: 'root' })
export class RecentBoardsService {
  readonly boards = signal<RecentBoard[]>(load());

  remember(board: Omit<RecentBoard, 'openedAt'>): void {
    const others = this.boards().filter((b) => b.id !== board.id);
    this.save([{ ...board, openedAt: Date.now() }, ...others].slice(0, MAX_BOARDS));
  }

  rename(id: string, title: string): void {
    const boards = this.boards();
    const board = boards.find((b) => b.id === id);
    if (board && board.title !== title) {
      this.save(boards.map((b) => (b.id === id ? { ...b, title } : b)));
    }
  }

  forget(id: string): void {
    this.save(this.boards().filter((b) => b.id !== id));
  }

  private save(boards: RecentBoard[]): void {
    this.boards.set(boards);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(boards));
    } catch {
      // Storage unavailable: the list lasts for this visit.
    }
  }
}

function load(): RecentBoard[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (b): b is RecentBoard =>
          b &&
          isBoardId(b.id) &&
          isBoardKey(b.key) &&
          typeof b.title === 'string' &&
          typeof b.openedAt === 'number',
      )
      .map((b) => ({ id: b.id, key: b.key, title: b.title.slice(0, 80), openedAt: b.openedAt }))
      .slice(0, MAX_BOARDS);
  } catch {
    return [];
  }
}
