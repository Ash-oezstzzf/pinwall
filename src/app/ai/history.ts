import { BoardView } from '../core/board-model';
import { AgentResult, HISTORY_TOP_K, answerFromHistory } from './agents';
import { Embedder, HistoryDoc, SearchMethod, VectorCache, searchDocs } from './retrieval';
import { Runner } from './runner';

/** Where "Ask about past retros" looks: boards on this device, or the sample team history. */
export type HistoryScope = 'device' | 'sample';

/** The embedding model "Ask about past retros" uses with Ollama. */
export const EMBED_MODEL = 'nomic-embed-text';

/** Retrieve a few more than the model gets, so notes the injection screen removes are replaced. */
const RETRIEVE_K = HISTORY_TOP_K + 4;

/** The notes on one board as searchable docs. Notes hidden by reveal mode have no text and are skipped. */
export function docsFromView(view: BoardView, boardId: string): HistoryDoc[] {
  return view.columns.flatMap((column) =>
    column.cards
      .filter((card) => !card.concealed && card.text.trim())
      .map((card) => ({
        key: card.id,
        boardTitle: view.title,
        boardId,
        column: column.title,
        text: card.text.replace(/\s+/g, ' ').trim(),
      })),
  );
}

/** The synthetic sample history, loaded only when someone searches it. */
export async function sampleDocs(): Promise<HistoryDoc[]> {
  const { SAMPLE_HISTORY } = await import('./sample-history');
  return SAMPLE_HISTORY.map((n) => ({
    key: n.id,
    boardTitle: `Sprint ${n.sprint} retro`,
    boardId: null,
    column: n.column,
    text: n.text,
  }));
}

/**
 * The whole pipeline: retrieve the best notes for the question, then answer from them. The app and
 * the evals both run this, so the eval measures exactly what people use.
 */
export async function askHistory(
  runner: Runner,
  question: string,
  docs: readonly HistoryDoc[],
  options: { method: SearchMethod; embedder?: Embedder; cache?: VectorCache; signal?: AbortSignal },
): Promise<AgentResult & { kind: 'history' | 'none' }> {
  if (!docs.length) {
    return { kind: 'none', reason: 'There are no notes on past boards to search yet.' };
  }
  const search = await searchDocs(docs, question, RETRIEVE_K, options);
  return answerFromHistory(
    runner,
    question,
    search.hits,
    { searched: docs.length, method: search.method, embedded: search.embedded },
    options.signal,
  ) as Promise<AgentResult & { kind: 'history' }>;
}
