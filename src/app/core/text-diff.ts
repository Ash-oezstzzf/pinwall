// Bridges a plain <textarea> and a collaborative Y.Text.
// Local typing becomes the smallest insert/delete, so two people editing the same note keep both
// edits. Remote edits arrive as a delta, which moves the local caret instead of resetting it.

export interface TextChange {
  index: number;
  remove: number;
  insert: string;
}

/** The single changed range between two strings (common prefix and suffix trimmed). */
export function diffText(previous: string, next: string): TextChange | null {
  if (previous === next) return null;
  let start = 0;
  const max = Math.min(previous.length, next.length);
  while (start < max && previous[start] === next[start]) start++;
  let endPrev = previous.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && previous[endPrev - 1] === next[endNext - 1]) {
    endPrev--;
    endNext--;
  }
  return { index: start, remove: endPrev - start, insert: next.slice(start, endNext) };
}

export type DeltaOp = { insert?: unknown; delete?: number; retain?: number };

/** Where a caret at `index` ends up after a remote change described by a Yjs delta. */
export function transformIndex(delta: readonly DeltaOp[], index: number): number {
  let cursor = 0;
  let result = index;
  for (const op of delta) {
    if (op.retain !== undefined) {
      cursor += op.retain;
    } else if (op.insert !== undefined) {
      const length = typeof op.insert === 'string' ? op.insert.length : 1;
      // Text inserted before (or at) the caret pushes it right.
      if (cursor <= result) result += length;
      cursor += length;
    } else if (op.delete !== undefined) {
      if (cursor < result) result -= Math.min(op.delete, result - cursor);
    }
    if (cursor > result && op.insert === undefined && op.delete === undefined) break;
  }
  return result;
}
