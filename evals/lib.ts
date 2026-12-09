import { BoardView } from '../src/app/core/board-model';
import { cluster, centre } from '../src/app/ai/vectors';
import { EvalBoard } from './data';

/** The board as the app would show it, without Yjs. Card ids are the note's index: "c0", "c1"… */
export function toView(board: EvalBoard): BoardView {
  return {
    title: board.name,
    template: null,
    cardCount: board.notes.length,
    columns: board.columns.map((title, pos) => ({
      id: `col${pos}`,
      title,
      pos,
      cards: board.notes
        .map((note, i) => ({ note, i }))
        .filter(({ note }) => note.column === title)
        .map(({ note, i }) => ({
          id: `c${i}`,
          columnId: `col${pos}`,
          pos: i,
          color: 'sun' as const,
          text: note.text,
          author: 'eval',
          createdAt: 0,
          votes: 0,
          votedByMe: false,
        })),
    })),
  };
}

/** Note indices in the order the app numbers them (column by column). */
export function boardOrder(board: EvalBoard): number[] {
  return board.columns.flatMap((title) =>
    board.notes
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => n.column === title)
      .map(({ i }) => i),
  );
}

export interface PairCounts {
  tp: number;
  fp: number;
  fn: number;
}

/**
 * Pairwise scoring: every pair of notes is either "should be together" (same theme) or not, and
 * either "was put together" or not. Precision: of the pairs we joined, how many belong together.
 * Recall: of the pairs that belong together, how many we joined.
 */
export function pairCounts(groups: number[][], themes: string[]): PairCounts {
  const groupOf = new Map<number, number>();
  groups.forEach((g, gi) => g.forEach((i) => groupOf.set(i, g.length > 1 ? gi : -1 - i)));
  // A note in no group is on its own: it is never "together" with another note.
  const of = (i: number) => groupOf.get(i) ?? -1 - i;
  const counts = { tp: 0, fp: 0, fn: 0 };
  for (let i = 0; i < themes.length; i++) {
    for (let j = i + 1; j < themes.length; j++) {
      const together = of(i) === of(j);
      const same = themes[i] === themes[j];
      if (together && same) counts.tp++;
      else if (together) counts.fp++;
      else if (same) counts.fn++;
    }
  }
  return counts;
}

export function score(c: PairCounts): { precision: number; recall: number; f1: number } {
  const precision = c.tp + c.fp ? c.tp / (c.tp + c.fp) : 1;
  const recall = c.tp + c.fn ? c.tp / (c.tp + c.fn) : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1 };
}

export const add = (a: PairCounts, b: PairCounts): PairCounts => ({
  tp: a.tp + b.tp,
  fp: a.fp + b.fp,
  fn: a.fn + b.fn,
});

/** Groups vectors the way the grouping agent does. */
export function groupVectors(
  vectors: number[][],
  doCentre: boolean,
  threshold: number,
): number[][] {
  return cluster(doCentre ? centre(vectors) : vectors, threshold);
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;
