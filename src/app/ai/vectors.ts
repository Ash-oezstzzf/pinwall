/** Vector maths for grouping notes by meaning. */

export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * Subtracts the average vector. Embedding models give every text a shared direction, so raw
 * similarities bunch together (0.6–0.75 for related and unrelated notes alike, measured with
 * nomic-embed-text). Centring removes that shared part and spreads the scores out.
 */
export function centre(vectors: readonly number[][]): number[][] {
  if (vectors.length < 3) return vectors.map((v) => [...v]);
  const dims = vectors[0].length;
  const mean = new Array<number>(dims).fill(0);
  for (const v of vectors) for (let d = 0; d < dims; d++) mean[d] += v[d] / vectors.length;
  return vectors.map((v) => v.map((x, d) => x - mean[d]));
}

/**
 * Agglomerative clustering with average linkage: start with every note on its own and keep
 * merging the two most similar groups while their average similarity is at least `threshold`.
 * Deterministic, needs no group count up front, and leaves outliers alone.
 */
export function cluster(vectors: readonly number[][], threshold: number): number[][] {
  const n = vectors.length;
  const sim: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : cosine(vectors[i], vectors[j]))),
  );
  let groups: number[][] = Array.from({ length: n }, (_, i) => [i]);
  const linkage = (a: number[], b: number[]) => {
    let total = 0;
    for (const i of a) for (const j of b) total += sim[i][j];
    return total / (a.length * b.length);
  };
  for (;;) {
    let best = -Infinity;
    let pair: [number, number] | null = null;
    for (let a = 0; a < groups.length; a++) {
      for (let b = a + 1; b < groups.length; b++) {
        const s = linkage(groups[a], groups[b]);
        if (s > best) {
          best = s;
          pair = [a, b];
        }
      }
    }
    if (!pair || best < threshold) break;
    const [a, b] = pair;
    groups = [
      ...groups.filter((_, i) => i !== a && i !== b),
      [...groups[a], ...groups[b]].sort((x, y) => x - y),
    ];
  }
  // Biggest groups first, then by first note, so the result is stable.
  return groups.sort((x, y) => y.length - x.length || x[0] - y[0]);
}
