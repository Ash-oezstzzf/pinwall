import { ChatRequest, ChatResult, ModelClient } from './model-client';
import { cluster } from './vectors';

/**
 * A stand-in model for the public demo: simple rules, no network, no cost. It answers in the same
 * JSON shapes as a real model, so every agent, check and screen runs exactly as it would with
 * Ollama. Its answers are only as smart as word matching.
 */
export class DemoClient implements ModelClient {
  readonly label = 'Demo model (rules, no AI)';

  constructor(private readonly delayMs = 400) {}

  async chat(request: ChatRequest): Promise<ChatResult> {
    await wait(this.delayMs, request.signal);
    const prompt = request.messages.map((m) => m.content).join('\n');
    const user = request.messages.filter((m) => m.role === 'user').at(-1)?.content ?? '';
    const answer = this.answer(request.purpose, user, request.messages);
    return {
      content: JSON.stringify(answer),
      promptTokens: Math.round(prompt.length / 4),
      outputTokens: Math.round(JSON.stringify(answer).length / 4),
    };
  }

  private answer(purpose: string, user: string, messages: ChatRequest['messages']): object {
    switch (purpose) {
      case 'route':
        return demoRoute(user);
      case 'themes':
        // Themes are word-overlap clusters; "about" lists the notes so 'classify' can read them back.
        return {
          themes: demoClusters(parseNotes(user)).map((g) => ({
            name: topWords(g.map((n) => n.text).join(' ')),
            about: `Notes ${g.map((n) => n.n).join(', ')}`,
            notes: g.map((n) => n.n),
          })),
        };
      case 'classify': {
        const system = messages.find((m) => m.role === 'system')?.content ?? '';
        const themeOf = new Map<number, string>();
        for (const match of system.matchAll(/^- (.+): Notes ([\d, ]+)$/gm)) {
          for (const n of match[2].split(', ')) themeOf.set(Number(n), match[1]);
        }
        return {
          labels: parseNotes(user).map((n) => ({ note: n.n, theme: themeOf.get(n.n) ?? 'none' })),
        };
      }
      case 'history':
        return demoHistory(user);
      case 'summarise': {
        const notes = parseNotes(user);
        const pick = (re: RegExp) =>
          notes
            .filter((n) => re.test(n.column))
            .slice(0, 5)
            .map((n) => n.text);
        const wentWell = pick(/well|done|good|keep/i);
        const toImprove = pick(/improve|bad|problem|question|stop/i);
        return {
          overview: `The board has ${notes.length} notes: ${wentWell.length} on what went well and ${toImprove.length} on what to improve.`,
          wentWell,
          toImprove,
        };
      }
      case 'actions': {
        const notes = parseNotes(user);
        const problems = notes
          .filter((n) => /improve|bad|problem|question|stop/i.test(n.column))
          .slice(0, 4);
        return {
          actions: problems.map((n) => ({
            text: `Agree a fix for: ${n.text.slice(0, 100)}`,
            sources: [n.n],
          })),
        };
      }
      default:
        return {};
    }
  }
}

function demoClusters(notes: ParsedNote[]): ParsedNote[][] {
  return cluster(
    notes.map((n) => hashedWords(n.text)),
    0.45,
  )
    .filter((g) => g.length > 1)
    .map((g) => g.map((i) => notes[i]));
}

function demoRoute(request: string): { route: string; reason: string } {
  const text = request.toLowerCase();
  if (/\b(delete|remove|erase|clear|edit|rewrite)\b/.test(text)) {
    return { route: 'none', reason: 'Changing or deleting notes is left to people.' };
  }
  if (
    /\b(past|previous|earlier|history|last (sprint|time|retro)|before|did we|have we|had we|caused|happened|decided|went wrong)\b/.test(
      text,
    )
  ) {
    return { route: 'history', reason: 'Asks about past retros.' };
  }
  if (/\b(group|cluster|similar|duplicate|theme|sort)/.test(text))
    return { route: 'group', reason: 'Asks to group notes.' };
  if (/\b(action|next|fix|todo|to-do|plan|should we)/.test(text))
    return { route: 'actions', reason: 'Asks what to do next.' };
  if (/\b(summar|overview|recap|tl;?dr|went well|highlights)/.test(text)) {
    return { route: 'summarise', reason: 'Asks for a summary.' };
  }
  return { route: 'none', reason: 'Not something the board helpers do.' };
}

/**
 * Answers from the retrieved notes by word overlap: it quotes the notes that share the most words
 * with the question, or says the notes don't answer it. Real models write a real answer.
 */
function demoHistory(user: string): object {
  const question = /\nQuestion: (.*)$/s.exec(user)?.[1] ?? '';
  const asked = new Set(words(question));
  const matches = parseNotes(user)
    .map((n) => ({ n, shared: words(n.text + ' ' + n.column).filter((w) => asked.has(w)).length }))
    .filter((m) => m.shared > 0)
    .sort((a, b) => b.shared - a.shared || a.n.n - b.n.n)
    .slice(0, 3);
  if (!matches.length) {
    return { answer: 'The notes do not say.', sources: [], found_in_notes: false };
  }
  return {
    answer: `The closest notes say: ${matches.map((m) => `“${m.n.text}”`).join('; ')}.`,
    sources: matches.map((m) => m.n.n),
    found_in_notes: true,
  };
}

interface ParsedNote {
  n: number;
  column: string;
  text: string;
}

function parseNotes(block: string): ParsedNote[] {
  const notes: ParsedNote[] = [];
  for (const line of block.split('\n')) {
    const match = /^n(\d+) \[([^\]]*)\](?: \(\d+ votes\))? (.*)$/.exec(line);
    if (match) notes.push({ n: Number(match[1]), column: match[2], text: match[3] });
  }
  return notes;
}

const STOP = new Set(
  'a an and are as at be but by for from has have in is it its of on or our so that the this to too was we were with what when how why not no very more less just than then there their they them out up down over all any can could would should will about after before into across'.split(
    ' ',
  ),
);

const words = (text: string) =>
  text
    .toLowerCase()
    .match(/[a-z]+/g)
    ?.filter((w) => w.length > 2 && !STOP.has(w))
    .map(stem) ?? [];

/** A few retro words that mean the same thing, so the demo can group without a real model. */
const SAME: Record<string, string> = {
  ship: 'release',
  deploy: 'release',
  launch: 'release',
  releas: 'release',
  pair: 'pair',
  pairing: 'pair',
  mob: 'pair',
  review: 'review',
  pr: 'review',
  approv: 'review',
  meeting: 'meeting',
  standup: 'meeting',
  call: 'meeting',
  test: 'test',
  bug: 'bug',
  defect: 'bug',
  slow: 'slow',
  wait: 'slow',
  delay: 'slow',
  long: 'slow',
};

const THEMES = new Set(Object.values(SAME));
const LABELS: Record<string, string> = {
  release: 'Releases and deploys',
  pair: 'Pairing',
  review: 'Code reviews',
  meeting: 'Meetings',
  test: 'Testing',
  bug: 'Bugs',
  slow: 'Waiting and delays',
};

const stem = (w: string) => {
  // "shipped" -> "shipp" -> "ship"
  const s = (w.replace(/(ings|ing|ed|es|s)$/, '') || w).replace(/([b-df-hj-np-tv-z])\1$/, '$1');
  return SAME[s] ?? SAME[s.replace(/e$/, '')] ?? s;
};

function topWords(text: string): string {
  const counts = new Map<string, number>();
  for (const w of words(text)) counts.set(w, (counts.get(w) ?? 0) + 1);
  // A shared theme word ("release", "pair") names the group best; otherwise the commonest word.
  const theme = [...counts].find(([w, n]) => THEMES.has(w) && n > 1)?.[0];
  if (theme) return LABELS[theme] ?? theme[0].toUpperCase() + theme.slice(1);
  const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  return top ? `About "${top}"` : 'Related notes';
}

/** The demo's stand-in for meaning: word stems hashed into 1024 buckets, so notes sharing words align. */
function hashedWords(text: string): number[] {
  const v = new Array<number>(1024).fill(0);
  for (const w of words(text)) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619);
    // Theme words count more than other words, like a real model weighting meaning over wording.
    v[(h >>> 0) % 1024] += THEMES.has(w) ? 3 : 1;
  }
  v[1023] += 0.5; // never an all-zero vector
  return v;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}
