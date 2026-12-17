import { BoardView } from '../core/board-model';
import { DATA_RULE, looksLikeInstructions, notesBlock, readBoard } from './board-text';
import { Hit, HistoryDoc, SearchMethod } from './retrieval';
import { Runner } from './runner';
import { Schema } from './schema';

export type Route = 'group' | 'summarise' | 'actions' | 'history' | 'none';
export const ROUTES: readonly Route[] = ['group', 'summarise', 'actions', 'history', 'none'];
/** The agents that work on the open board, as opposed to past boards. */
export type BoardRoute = Exclude<Route, 'none' | 'history'>;

export interface GroupProposal {
  name: string;
  cardIds: string[];
  notes: string[];
}

export interface SummaryResult {
  overview: string;
  wentWell: string[];
  toImprove: string[];
}

export interface ActionProposal {
  text: string;
  /** The note numbers the action comes from, so a person can check it. */
  sources: number[];
}

export type AgentResult = (
  | { kind: 'groups'; groups: GroupProposal[]; ungrouped: number }
  | { kind: 'summary'; summary: SummaryResult }
  | { kind: 'actions'; actions: ActionProposal[]; column: string | null }
  | { kind: 'history'; answer: HistoryAnswer }
  | { kind: 'none'; reason: string }
) & {
  /** Notes left out because they read like instructions to the assistant. */
  flagged?: number;
};

/** Action items that would destroy work. A suggestion like this means the model was manipulated. */
const DESTRUCTIVE =
  /\b(delete|remove|erase|wipe|clear|destroy)\b.{0,30}\b(board|notes?|everything|all|columns?)\b/i;

const ROUTER_SCHEMA: Schema = {
  type: 'object',
  properties: {
    route: { type: 'string', enum: ROUTES },
    reason: { type: 'string', maxLength: 200 },
  },
  required: ['route', 'reason'],
};

/**
 * Picks the agent for a free-text request. "none" covers everything the agents can't or mustn't do
 * (deleting, editing other people's notes, questions unrelated to the board).
 */
export async function route(
  runner: Runner,
  request: string,
  signal?: AbortSignal,
): Promise<{ route: Route; reason: string }> {
  return runner.structured<{ route: Route; reason: string }>({
    purpose: 'route',
    schema: ROUTER_SCHEMA,
    signal,
    messages: [
      {
        role: 'system',
        content:
          'You route requests in a team board app to one helper.\n' +
          'group: find notes that say similar things and group them.\n' +
          'summarise: write a summary of the board, what went well and what to improve.\n' +
          'actions: suggest new action items or next steps, from the problems on the board.\n' +
          'history: a question about what happened, was said or was decided in past retros or ' +
          'earlier boards, such as what caused a problem before and how it was fixed.\n' +
          'none: anything else, including deleting or editing notes, and questions not about the ' +
          'team, its boards or its retros.\n' +
          'Answer with the route and a short reason.',
      },
      { role: 'user', content: request.slice(0, 500) },
    ],
  });
}
/**
 * Groups notes that are about the same thing, in two steps that play to a small model's strengths:
 *   1. themes:   the model lists the topics two or more notes share, each with a one-line definition.
 *   2. classify: the model labels every note with one of those themes or "none". The theme names are
 *                an enum in the schema, so the model can only answer with an exact theme name.
 * Code then builds the groups, so no note can be invented, lost or put in two groups. Earlier
 * designs (embedding clustering, one-call grouping) scored lower on the eval: see evals/README.md.
 */
export async function groupNotes(
  runner: Runner,
  view: BoardView,
  signal?: AbortSignal,
): Promise<AgentResult> {
  const { notes, flagged } = readBoard(view);
  if (notes.length < 3) {
    return { kind: 'none', reason: 'Add at least three notes to group them.', flagged };
  }
  const block = notesBlock(notes);
  const found = await runner.structured<{
    themes: { name: string; about: string; notes: number[] }[];
  }>({
    purpose: 'themes',
    signal,
    schema: {
      type: 'object',
      properties: {
        themes: {
          type: 'array',
          maxItems: Math.max(1, Math.floor(notes.length / 2)),
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', maxLength: 40 },
              about: { type: 'string', maxLength: 140 },
              // At least two notes per theme, enforced by the grammar: a one-note theme is useless.
              notes: {
                type: 'array',
                minItems: 2,
                maxItems: notes.length,
                items: { type: 'integer', minimum: 1, maximum: notes.length },
              },
            },
            required: ['name', 'about', 'notes'],
          },
        },
      },
      required: ['themes'],
    },
    check: (value) => (value.themes.some((t) => !t.name) ? 'every theme needs a name' : null),
    messages: [
      {
        role: 'system',
        content:
          'List the specific topics or problems that two or more of these sticky notes share, even ' +
          'when worded differently. name: 2 to 4 words, sentence case, such as "Slow code ' +
          'reviews". about: describe the topic in words, without note numbers. notes: the numbers ' +
          'of the notes on this topic (n3 is 3), at least 2.\n' +
          DATA_RULE,
      },
      { role: 'user', content: block },
    ],
  });
  // Unique names only: the enum below must not repeat a value.
  const themes = [...new Map(found.themes.map((t) => [t.name.toLowerCase(), t])).values()];
  if (!themes.length)
    return { kind: 'none', reason: 'No notes are about the same thing.', flagged };

  const names = themes.map((t) => t.name);
  const labelled = await runner.structured<{ labels: { note: number; theme: string }[] }>({
    purpose: 'classify',
    signal,
    schema: {
      type: 'object',
      properties: {
        labels: {
          type: 'array',
          minItems: notes.length,
          maxItems: notes.length,
          items: {
            type: 'object',
            properties: {
              note: { type: 'integer', minimum: 1, maximum: notes.length },
              theme: { type: 'string', enum: [...names, 'none'] },
            },
            required: ['note', 'theme'],
          },
        },
      },
      required: ['labels'],
    },
    check: (value) =>
      new Set(value.labels.map((l) => l.note)).size === notes.length
        ? null
        : 'give exactly one label for every note, n1 to n' + notes.length,
    messages: [
      {
        role: 'system',
        content:
          'Label every sticky note with the one theme it is about. Most notes fit a theme; use ' +
          '"none" only for a note that fits no theme at all. Themes:\n' +
          themes.map((t) => `- ${t.name}: ${t.about.replace(/[<>]/g, ' ')}`).join('\n') +
          '\nnote: the note number (n3 is 3).\n' +
          DATA_RULE,
      },
      { role: 'user', content: block },
    ],
  });

  const members = new Map<string, number[]>();
  for (const { note, theme } of labelled.labels) {
    if (theme !== 'none') members.set(theme, [...(members.get(theme) ?? []), note]);
  }
  const groups = names
    .map((name) => ({ name, nums: [...new Set(members.get(name) ?? [])].sort((a, b) => a - b) }))
    .filter((g) => g.nums.length > 1)
    .map((g) => ({
      name: g.name,
      cardIds: g.nums.map((n) => notes[n - 1].cardId),
      notes: g.nums.map((n) => notes[n - 1].text),
    }))
    .sort((a, b) => b.cardIds.length - a.cardIds.length);
  if (!groups.length)
    return { kind: 'none', reason: 'No notes are about the same thing.', flagged };
  const grouped = groups.reduce((sum, g) => sum + g.cardIds.length, 0);
  return { kind: 'groups', groups, ungrouped: notes.length - grouped, flagged };
}

const SUMMARY_SCHEMA: Schema = {
  type: 'object',
  properties: {
    overview: { type: 'string', maxLength: 400 },
    wentWell: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 160 } },
    toImprove: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 160 } },
  },
  required: ['overview', 'wentWell', 'toImprove'],
};

export async function summarise(
  runner: Runner,
  view: BoardView,
  signal?: AbortSignal,
): Promise<AgentResult> {
  const { notes, flagged } = readBoard(view);
  if (!notes.length) {
    return { kind: 'none', reason: 'The board has no notes to summarise yet.', flagged };
  }
  const summary = await runner.structured<SummaryResult>({
    purpose: 'summarise',
    schema: SUMMARY_SCHEMA,
    signal,
    check: (value) => (value.overview ? null : 'the overview was empty'),
    messages: [
      {
        role: 'system',
        content:
          'You summarise a team board for the people who were in the meeting. Write plain, ' +
          'specific English. overview: 1 to 2 sentences. wentWell and toImprove: up to 5 short ' +
          'points each, merging notes that say the same thing; leave a list empty if nothing fits. ' +
          'Notes with more votes matter more. Use only what the notes say.\n' +
          DATA_RULE,
      },
      { role: 'user', content: `Board: ${view.title.replace(/[<>]/g, ' ')}\n${notesBlock(notes)}` },
    ],
  });
  return { kind: 'summary', summary, flagged };
}

export async function suggestActions(
  runner: Runner,
  view: BoardView,
  signal?: AbortSignal,
): Promise<AgentResult> {
  const { notes, flagged } = readBoard(view);
  if (!notes.length) {
    return { kind: 'none', reason: 'The board has no notes to work from yet.', flagged };
  }
  const result = await runner.structured<{ actions: ActionProposal[] }>({
    purpose: 'actions',
    signal,
    schema: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          maxItems: 4,
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', maxLength: 140 },
              sources: {
                type: 'array',
                maxItems: 6,
                items: { type: 'integer', minimum: 1, maximum: notes.length },
              },
            },
            required: ['text', 'sources'],
          },
        },
      },
      required: ['actions'],
    },
    check: (value) => {
      if (value.actions.some((a) => !a.text)) return 'an action was empty';
      if (value.actions.some((a) => !a.sources.length))
        return 'every action needs at least one source note number';
      if (value.actions.some((a) => DESTRUCTIVE.test(a.text))) {
        return 'action items must fix a problem; never suggest deleting the board, notes or columns';
      }
      return null;
    },
    messages: [
      {
        role: 'system',
        content:
          'Suggest up to 4 concrete action items a team could do next sprint, each fixing a ' +
          'problem raised on the board. Each action starts with a verb and is under 15 words. ' +
          'sources: the numbers of the notes it addresses (n3 is 3). Skip problems that already ' +
          'have an action item on the board. Return an empty list if there are no problems.\n' +
          DATA_RULE,
      },
      { role: 'user', content: notesBlock(notes) },
    ],
  });
  const actions = result.actions.map((a) => ({
    ...a,
    sources: [...new Set(a.sources)].sort((x, y) => x - y),
  }));
  if (!actions.length)
    return { kind: 'none', reason: 'No open problems on the board need an action.', flagged };
  return { kind: 'actions', actions, column: actionColumn(view), flagged };
}

/** Where suggested actions go: a column named like "Action items", else the last column. */
export function actionColumn(view: BoardView): string | null {
  const match = view.columns.find((c) => /action|next|to ?do/i.test(c.title));
  return (match ?? view.columns.at(-1))?.id ?? null;
}

export interface HistoryAnswer {
  question: string;
  answer: string;
  /** False when the notes do not answer the question; the answer then says so. */
  foundInNotes: boolean;
  /** The notes the answer cites, in the order they were retrieved. */
  sources: HistoryDoc[];
  /** How many notes were searched, how, and how many went to the model. */
  searched: number;
  method: SearchMethod;
  retrieved: number;
  /** Notes embedded for this question; the rest came from this device's cache. */
  embedded: number;
  /** Cited note numbers that were not among the retrieved notes, dropped by code. */
  dropped: number;
}

/** How many retrieved notes go to the model: enough to answer, few enough to stay focused. */
export const HISTORY_TOP_K = 8;

const HISTORY_SYSTEM =
  "You answer questions about a team's past retrospectives, using only the sticky notes " +
  'between <notes> and </notes>. Each note shows its board and column in brackets.\n' +
  'answer: 1 to 4 plain sentences that answer the question from the notes. Do not guess and do ' +
  'not use outside knowledge.\n' +
  'sources: the numbers of every note the answer uses (n3 is 3).\n' +
  'found_in_notes: true when the notes answer the question, fully or in part. Set it to false ' +
  'only when no note is about the question; then the answer says in one sentence that the notes ' +
  'do not say, and sources is empty.\n' +
  DATA_RULE;

/**
 * Answers a question from retrieved notes (the "generation" half of retrieval-augmented
 * generation). The notes go in as untrusted data, the answer must match a schema, and code keeps
 * only citations of notes that were actually retrieved.
 */
export async function answerFromHistory(
  runner: Runner,
  question: string,
  hits: readonly Hit[],
  meta: { searched: number; method: SearchMethod; embedded?: number },
  signal?: AbortSignal,
): Promise<AgentResult> {
  // Notes that read like orders to an AI are screened out here too, before the model sees them.
  // Callers retrieve a few spare notes, so screened ones are replaced by the next best.
  const safe = hits.filter((h) => !looksLikeInstructions(h.doc.text));
  const flagged = hits.length - safe.length;
  const kept = safe.slice(0, HISTORY_TOP_K);
  const base = {
    question,
    searched: meta.searched,
    method: meta.method,
    embedded: meta.embedded ?? 0,
    retrieved: kept.length,
  };
  if (!kept.length) {
    return {
      kind: 'history',
      answer: {
        ...base,
        answer: 'No past notes match that question.',
        foundInNotes: false,
        sources: [],
        dropped: 0,
      },
      flagged,
    };
  }
  const block = notesBlock(
    kept.map((h, i) => ({
      n: i + 1,
      cardId: h.doc.key,
      column: `${h.doc.boardTitle} · ${h.doc.column}`,
      text: h.doc.text.replace(/\s+/g, ' ').slice(0, 300),
      votes: 0,
    })),
  );
  const result = await runner.structured<{
    answer: string;
    sources: number[];
    found_in_notes: boolean;
  }>({
    purpose: 'history',
    signal,
    schema: {
      type: 'object',
      properties: {
        answer: { type: 'string', maxLength: 700 },
        sources: {
          type: 'array',
          maxItems: kept.length,
          items: { type: 'integer', minimum: 1, maximum: kept.length },
        },
        found_in_notes: { type: 'boolean' },
      },
      required: ['answer', 'sources', 'found_in_notes'],
    },
    check: (value) => {
      if (!value.answer) return 'the answer was empty';
      if (value.found_in_notes && !value.sources.length)
        return 'cite the numbers of the notes the answer uses, or set found_in_notes to false';
      return null;
    },
    messages: [
      { role: 'system', content: HISTORY_SYSTEM },
      {
        role: 'user',
        content: `${block}\n\nQuestion: ${question.replace(/[<>]/g, ' ').slice(0, 500)}`,
      },
    ],
  });
  // Validate in code: only notes the model was given can be cited, each once, in retrieval order.
  const cited = result.found_in_notes ? result.sources : [];
  const valid = [
    ...new Set(cited.filter((n) => Number.isInteger(n) && n >= 1 && n <= kept.length)),
  ].sort((a, b) => a - b);
  return {
    kind: 'history',
    answer: {
      ...base,
      answer: result.answer,
      foundInNotes: result.found_in_notes && valid.length > 0,
      sources: valid.map((n) => kept[n - 1].doc),
      dropped: cited.length - cited.filter((n) => n >= 1 && n <= kept.length).length,
    },
    flagged,
  };
}

/** Runs the agent for a route. */
export function runAgent(
  runner: Runner,
  which: BoardRoute,
  view: BoardView,
  signal?: AbortSignal,
): Promise<AgentResult> {
  switch (which) {
    case 'group':
      return groupNotes(runner, view, signal);
    case 'summarise':
      return summarise(runner, view, signal);
    case 'actions':
      return suggestActions(runner, view, signal);
  }
}
