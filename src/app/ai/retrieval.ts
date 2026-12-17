/**
 * Search over notes from past boards, for "Ask about past retros" (retrieval-augmented generation).
 *
 *   index:  note -> "<board>, <column>: <text>" -> embedding (nomic-embed-text, 768 numbers), unit length
 *   search: question -> embedding -> dot product with every note -> top k
 *
 * Without an embedding model (the demo and in-browser modes) it falls back to BM25 keyword search,
 * which the evals also use as the baseline. Embeddings are cached on this device, keyed by model and
 * text, so a changed note is the only one embedded again.
 */

/** One note that can be searched: from a board on this device or from the sample history. */
export interface HistoryDoc {
  /** Unique within one search: the card id, or the sample note's id ("S20-05"). */
  key: string;
  boardTitle: string;
  /** The board's id when the note is on a board on this device; null for sample notes. */
  boardId: string | null;
  column: string;
  text: string;
}

export interface Hit {
  doc: HistoryDoc;
  score: number;
}

/** The text that gets embedded and keyword-indexed: board and column count as part of the meaning. */
export const docText = (doc: HistoryDoc) => `${doc.boardTitle}, ${doc.column}: ${doc.text}`;

// ---------- Embeddings ----------

/** Turns texts into vectors. The Ollama client implements this; tests use a fake. */
export interface Embedder {
  readonly model: string;
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
}

/**
 * nomic-embed-text was trained with task prefixes: stored text and questions get different ones.
 * Leaving them out quietly lowers quality.
 */
export const DOC_PREFIX = 'search_document: ';
export const QUERY_PREFIX = 'search_query: ';

/** Scales a vector to length 1, so cosine similarity becomes a plain dot product. */
export function normalise(v: readonly number[]): Float32Array {
  let sum = 0;
  for (const x of v) sum += x * x;
  const len = Math.sqrt(sum) || 1;
  return Float32Array.from(v, (x) => x / len);
}

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/**
 * Stored embeddings. One cache holds one model's vectors: asking for another model clears it,
 * because vectors from two models are not comparable.
 */
export interface VectorCache {
  get(model: string, texts: readonly string[]): Promise<(Float32Array | undefined)[]>;
  put(model: string, entries: readonly [string, Float32Array][]): Promise<void>;
}

export class MemoryVectorCache implements VectorCache {
  private model = '';
  readonly vectors = new Map<string, Float32Array>();

  async get(model: string, texts: readonly string[]) {
    this.use(model);
    return texts.map((t) => this.vectors.get(t));
  }

  async put(model: string, entries: readonly [string, Float32Array][]) {
    this.use(model);
    for (const [t, v] of entries) this.vectors.set(t, v);
  }

  private use(model: string) {
    if (model !== this.model) {
      this.vectors.clear();
      this.model = model;
    }
  }
}

const DB = 'pinwall:rag';
const MAX_CACHED = 20_000;

/** The cache in IndexedDB, so a board's notes are embedded once per device, not once per question. */
export class IdbVectorCache implements VectorCache {
  private db: Promise<IDBDatabase> | null = null;

  async get(model: string, texts: readonly string[]) {
    const db = await this.open(model);
    const store = db.transaction('vectors').objectStore('vectors');
    return Promise.all(
      texts.map((t) => request<Float32Array | undefined>(store.get(t)).catch(() => undefined)),
    );
  }

  async put(model: string, entries: readonly [string, Float32Array][]) {
    if (!entries.length) return;
    const db = await this.open(model);
    const tx = db.transaction('vectors', 'readwrite');
    const store = tx.objectStore('vectors');
    // Old notes are never removed one by one; past a size limit the cache starts over instead.
    if ((await request<number>(store.count())) > MAX_CACHED) store.clear();
    for (const [t, v] of entries) store.put(v, t);
    await done(tx);
  }

  private open(model: string): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('vectors');
        req.result.createObjectStore('meta');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.db.then(async (db) => {
      // The index records which model made it, and starts over when the model changes.
      const tx = db.transaction(['meta', 'vectors'], 'readwrite');
      const stored = await request<string | undefined>(tx.objectStore('meta').get('model'));
      if (stored !== model) {
        tx.objectStore('vectors').clear();
        tx.objectStore('meta').put(model, 'model');
      }
      await done(tx);
      return db;
    });
  }
}

function request<T>(req: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Vectors for every doc, from the cache where the text is unchanged, embedding only the rest.
 * Returns how many had to be embedded, so the panel can say "embedded 3 new notes".
 */
export async function embedDocs(
  docs: readonly HistoryDoc[],
  embedder: Embedder,
  cache: VectorCache,
  signal?: AbortSignal,
): Promise<{ vectors: Float32Array[]; embedded: number }> {
  const texts = docs.map(docText);
  const cached = await cache.get(embedder.model, texts);
  const missing = [...new Set(texts.filter((_, i) => !cached[i]))];
  const fresh = new Map<string, Float32Array>();
  for (let i = 0; i < missing.length; i += 64) {
    const batch = missing.slice(i, i + 64);
    const vectors = await embedder.embed(
      batch.map((t) => DOC_PREFIX + t),
      signal,
    );
    batch.forEach((t, j) => fresh.set(t, normalise(vectors[j])));
  }
  await cache.put(embedder.model, [...fresh]);
  return { vectors: texts.map((t, i) => cached[i] ?? fresh.get(t)!), embedded: missing.length };
}

export async function embedQuery(
  question: string,
  embedder: Embedder,
  signal?: AbortSignal,
): Promise<Float32Array> {
  const [v] = await embedder.embed([QUERY_PREFIX + question], signal);
  return normalise(v);
}

/** The k vectors most similar to `query`, best first. All vectors must be unit length. */
export function topByVector(
  vectors: readonly Float32Array[],
  query: Float32Array,
  k: number,
): { index: number; score: number }[] {
  return vectors
    .map((v, index) => ({ index, score: dot(v, query) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, k);
}

// ---------- Keywords (BM25) ----------

const STOP = new Set(
  'a an and are as at be but by did do does for from had has have how i in is it its of on or our so that the their them then there they this to too us was we were what when where which who why will with you your about after before into'.split(
    ' ',
  ),
);

/** Lower-case words without stop words, with plurals and -ing/-ed endings cut off. */
export function terms(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((w) => !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w));
}

/**
 * BM25, the standard keyword ranking: a word counts more when it is rare across the notes, and less
 * each time it repeats within one note. k1 and b are the usual defaults.
 */
export class Bm25 {
  private readonly docs: Map<string, number>[];
  private readonly lengths: number[];
  private readonly avg: number;
  private readonly df = new Map<string, number>();

  constructor(
    texts: readonly string[],
    private readonly k1 = 1.2,
    private readonly b = 0.75,
  ) {
    this.docs = texts.map((t) => {
      const counts = new Map<string, number>();
      for (const w of terms(t)) counts.set(w, (counts.get(w) ?? 0) + 1);
      for (const w of counts.keys()) this.df.set(w, (this.df.get(w) ?? 0) + 1);
      return counts;
    });
    this.lengths = this.docs.map((d) => [...d.values()].reduce((s, n) => s + n, 0));
    this.avg = this.lengths.reduce((s, n) => s + n, 0) / (this.lengths.length || 1);
  }

  search(query: string, k: number): { index: number; score: number }[] {
    const words = [...new Set(terms(query))];
    const n = this.docs.length;
    return this.docs
      .map((counts, index) => {
        let score = 0;
        for (const w of words) {
          const tf = counts.get(w);
          if (!tf) continue;
          const df = this.df.get(w)!;
          const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
          const norm = 1 - this.b + (this.b * this.lengths[index]) / (this.avg || 1);
          score += (idf * tf * (this.k1 + 1)) / (tf + this.k1 * norm);
        }
        return { index, score };
      })
      .filter((h) => h.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, k);
  }
}

/**
 * Reciprocal rank fusion: each ranking gives an item 1 / (60 + rank), and the sums decide. Items
 * ranked well by both methods rise to the top.
 */
export function fuse(rankings: readonly number[][], k: number, rrf = 60): number[] {
  const score = new Map<number, number>();
  for (const ranking of rankings) {
    ranking.forEach((index, rank) =>
      score.set(index, (score.get(index) ?? 0) + 1 / (rrf + rank + 1)),
    );
  }
  return [...score]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, k)
    .map(([index]) => index);
}

// ---------- Metrics (used by the evals, tested here) ----------

/** Of the items that should come back, the share found in the top k (out of at most k). */
export function recallAtK(
  found: readonly string[],
  relevant: readonly string[],
  k: number,
): number {
  if (!relevant.length) return 1;
  const top = new Set(found.slice(0, k));
  const hits = relevant.filter((r) => top.has(r)).length;
  return hits / Math.min(relevant.length, k);
}

/** 1 / the rank of the first relevant item: 1 if it is first, 0.5 if second, 0 if none. */
export function reciprocalRank(found: readonly string[], relevant: readonly string[]): number {
  const set = new Set(relevant);
  const i = found.findIndex((f) => set.has(f));
  return i < 0 ? 0 : 1 / (i + 1);
}

// ---------- Search ----------

export type SearchMethod = 'embeddings' | 'keywords' | 'hybrid';

export interface SearchResult {
  hits: Hit[];
  method: SearchMethod;
  /** Notes embedded for this search (the rest came from the cache). */
  embedded: number;
}

/** The k notes that best match the question, by the chosen method. */
export async function searchDocs(
  docs: readonly HistoryDoc[],
  question: string,
  k: number,
  options: {
    method: SearchMethod;
    embedder?: Embedder;
    cache?: VectorCache;
    signal?: AbortSignal;
  },
): Promise<SearchResult> {
  const { method, embedder, signal } = options;
  const keywordRanking = () => new Bm25(docs.map(docText)).search(question, Math.max(k, 50));
  if (method === 'keywords' || !embedder || !docs.length) {
    const hits = keywordRanking()
      .slice(0, k)
      .map((h) => ({ doc: docs[h.index], score: h.score }));
    return { hits, method: 'keywords', embedded: 0 };
  }
  const { vectors, embedded } = await embedDocs(
    docs,
    embedder,
    options.cache ?? new MemoryVectorCache(),
    signal,
  );
  const query = await embedQuery(question, embedder, signal);
  if (method === 'embeddings') {
    const hits = topByVector(vectors, query, k).map((h) => ({
      doc: docs[h.index],
      score: h.score,
    }));
    return { hits, method, embedded };
  }
  const byMeaning = topByVector(vectors, query, 50).map((h) => h.index);
  const byWords = keywordRanking().map((h) => h.index);
  const hits = fuse([byMeaning, byWords], k).map((index) => ({
    doc: docs[index],
    score: dot(vectors[index], query),
  }));
  return { hits, method, embedded };
}
