// Ordering without renumbering: each card stores a number, and a card dropped between two others
// gets the midpoint. Two people moving cards at once can never produce an invalid order, at worst
// equal positions, which the sort breaks by id so every peer shows the same order.

export function positionBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1;
  if (before === null) return (after as number) - 1;
  if (after === null) return before + 1;
  return (before + after) / 2;
}

/** Position for an item placed at `index` in a list that does not contain it yet. */
export function positionAt(sortedPositions: readonly number[], index: number): number {
  const i = Math.max(0, Math.min(index, sortedPositions.length));
  return positionBetween(sortedPositions[i - 1] ?? null, sortedPositions[i] ?? null);
}

export function byPosition<T extends { pos: number; id: string }>(a: T, b: T): number {
  return a.pos - b.pos || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
