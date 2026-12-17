import { Dialog } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NOTE_COLORS } from '../core/board-model';
import { readStoredBoard } from '../core/board-session';
import { RecentBoardsService } from '../core/recent-boards.service';
import { BoardContext } from '../board/board-context';
import { AgentResult, BoardRoute, Route, route as routeRequest, runAgent } from './agents';
import { AiSettingsDialog } from './ai-settings-dialog';
import { AiSettingsService } from './ai-settings.service';
import { browserModelStatus } from './browser-client';
import { EMBED_MODEL, HistoryScope, askHistory, docsFromView, sampleDocs } from './history';
import { ModelError } from './model-client';
import { HistoryDoc } from './retrieval';

type State =
  | { status: 'idle' }
  | { status: 'working'; label: string }
  | { status: 'done'; result: AgentResult; via?: string }
  | { status: 'error'; message: string };

const LABELS: Record<Exclude<Route, 'none'>, string> = {
  group: 'Grouping similar notes',
  summarise: 'Summarising the board',
  actions: 'Suggesting action items',
  history: 'Searching past retros',
};

/**
 * The assistant: four agents behind a router. Three work on the open board; the fourth answers
 * questions from notes on past boards, citing them. Agents only propose; nothing changes on the board
 * until a person presses Apply, and applying is one undo step.
 */
@Component({
  selector: 'app-assistant-panel',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './assistant-panel.html',
  styleUrl: './assistant-panel.css',
})
export class AssistantPanel {
  private readonly ctx = inject(BoardContext);
  private readonly dialog = inject(Dialog);
  protected readonly ai = inject(AiSettingsService);
  protected readonly loadStatus = browserModelStatus.asReadonly();
  readonly closed = output<void>();

  protected readonly state = signal<State>({ status: 'idle' });
  /** Which suggested actions are ticked, by index. */
  protected readonly picked = signal<boolean[]>([]);
  protected readonly copied = signal(false);
  private controller: AbortController | null = null;
  private readonly recent = inject(RecentBoardsService);

  /** Other boards this device has, which "Ask about past retros" can search. */
  protected readonly otherBoards = computed(() =>
    this.recent.boards().filter((b) => b.id !== this.ctx.session()?.boardId),
  );
  protected readonly scope = signal<HistoryScope>(
    this.recent.boards().length > 1 ? 'device' : 'sample',
  );
  /** The citation whose note is shown, by key. */
  protected readonly openSource = signal<string | null>(null);
  /** Why the last search fell back to keywords, if it did. */
  protected readonly searchNote = signal('');
  protected readonly currentBoardId = computed(() => this.ctx.session()?.boardId ?? null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
    // Opening the panel moves focus to it, so keyboard and screen-reader users land in it.
    afterNextRender(() => document.getElementById('assistant-title')?.focus());
  }

  protected run(which: BoardRoute): void {
    void this.execute(LABELS[which], async (signal) => ({
      result: await runAgent(this.ai.runner(), which, this.board(), signal),
    }));
  }

  protected ask(event: Event): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const input = form.elements.namedItem('request') as HTMLInputElement;
    const request = input.value.trim();
    if (!request) return;
    void this.execute('Choosing a helper', async (signal) => {
      const choice = await routeRequest(this.ai.runner(), request, signal);
      if (choice.route === 'none') {
        return {
          result: { kind: 'none', reason: `I can't help with that here. ${choice.reason}` },
        };
      }
      this.state.set({ status: 'working', label: LABELS[choice.route] });
      if (choice.route === 'history') {
        return { result: await this.searchHistory(request, signal), via: LABELS.history };
      }
      return {
        result: await runAgent(this.ai.runner(), choice.route, this.board(), signal),
        via: LABELS[choice.route],
      };
    });
  }

  protected askPast(event: Event): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const input = form.elements.namedItem('question') as HTMLInputElement;
    const question = input.value.trim();
    if (!question) return;
    void this.execute(LABELS.history, async (signal) => ({
      result: await this.searchHistory(question, signal),
    }));
  }

  protected setScope(scope: HistoryScope): void {
    this.scope.set(scope);
  }

  /** Shows a cited note; a note on this board is also highlighted there. */
  protected showSource(doc: HistoryDoc): void {
    const open = this.openSource() === doc.key;
    this.openSource.set(open ? null : doc.key);
    if (!open && doc.boardId && doc.boardId === this.currentBoardId()) this.ctx.showNote(doc.key);
  }

  /** The link to another board on this device, if it is still in the list. */
  protected boardKey(doc: HistoryDoc): string | null {
    return this.recent.boards().find((b) => b.id === doc.boardId)?.key ?? null;
  }

  protected methodText(method: string): string {
    if (method === 'embeddings') return `by meaning (${EMBED_MODEL} embeddings)`;
    if (method === 'hybrid') return 'by meaning and keywords';
    return 'by keywords (BM25)';
  }

  protected stop(): void {
    this.controller?.abort();
    this.state.set({ status: 'idle' });
    this.ctx.announce('Stopped.');
  }

  protected discard(): void {
    this.state.set({ status: 'idle' });
  }

  protected togglePick(i: number): void {
    this.picked.update((p) => p.map((v, j) => (j === i ? !v : v)));
  }

  /** Gives each group its own colour and gathers its notes together within each column. */
  protected applyGroups(result: Extract<AgentResult, { kind: 'groups' }>): void {
    const session = this.ctx.session();
    if (!session) return;
    const view = session.view();
    const groupOf = new Map<string, number>();
    result.groups.forEach((g, i) => g.cardIds.forEach((id) => groupOf.set(id, i)));
    session.step((model) => {
      for (const [id, g] of groupOf) model.setColor(id, NOTE_COLORS[g % NOTE_COLORS.length]);
      if (session.sort() !== 'manual') return;
      for (const column of view.columns) {
        const order = [...column.cards]
          .map((card, i) => ({ id: card.id, g: groupOf.get(card.id) ?? Infinity, i }))
          .sort((a, b) => a.g - b.g || a.i - b.i);
        order.forEach((card, index) => model.moveCard(card.id, column.id, index));
      }
    });
    this.state.set({ status: 'idle' });
    this.ctx.showToast(`Grouped ${groupOf.size} notes into ${result.groups.length} colours.`, true);
  }

  protected addActions(result: Extract<AgentResult, { kind: 'actions' }>): void {
    const session = this.ctx.session();
    if (!session || !result.column) return;
    const chosen = result.actions.filter((_, i) => this.picked()[i]);
    if (!chosen.length) return;
    const author = `${this.ctx.profile.profile().name} (assistant)`;
    session.step((model) => {
      // New notes go on top, so add in reverse to keep the suggested order.
      for (const action of [...chosen].reverse())
        model.addCard(result.column!, action.text, 'mint', author, this.ctx.profile.profile().id);
    });
    this.state.set({ status: 'idle' });
    this.ctx.showToast(
      `Added ${chosen.length} action ${chosen.length === 1 ? 'item' : 'items'}.`,
      true,
    );
  }

  protected async copySummary(result: Extract<AgentResult, { kind: 'summary' }>): Promise<void> {
    const { overview, wentWell, toImprove } = result.summary;
    const list = (items: string[]) =>
      items.length ? items.map((i) => `- ${i}`).join('\n') : '_Nothing noted_';
    const text = `## Summary\n\n${overview}\n\n### Went well\n\n${list(wentWell)}\n\n### To improve\n\n${list(toImprove)}\n`;
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      this.ctx.announce('Summary copied as Markdown.');
      setTimeout(() => this.copied.set(false), 2500);
    } catch {
      this.ctx.announce('Could not copy. Select the summary text instead.');
    }
  }

  protected columnTitle(id: string | null): string {
    return this.ctx.view()?.columns.find((c) => c.id === id)?.title ?? 'the board';
  }

  protected settings(): void {
    this.dialog.open(AiSettingsDialog);
  }

  protected formatMs(ms: number): string {
    return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
  }

  /** Retrieval, then an answer from the retrieved notes. Embeddings need Ollama; else keywords. */
  private async searchHistory(question: string, signal: AbortSignal): Promise<AgentResult> {
    this.openSource.set(null);
    this.searchNote.set('');
    const docs = await this.historyDocs();
    const embedder = this.ai.embedder();
    const runner = this.ai.runner();
    const cache = this.ai.vectorCache;
    if (embedder) {
      try {
        return await askHistory(runner, question, docs, {
          method: 'embeddings',
          embedder,
          cache,
          signal,
        });
      } catch (err) {
        // Only an embedding failure falls back; a failed answer is a real error.
        if (!(err instanceof ModelError)) throw err;
        this.searchNote.set(
          `${EMBED_MODEL} did not answer, so this searched by keywords. Install it with: ollama pull ${EMBED_MODEL}`,
        );
      }
    }
    return askHistory(runner, question, docs, { method: 'keywords', signal });
  }

  private async historyDocs(): Promise<HistoryDoc[]> {
    if (this.scope() === 'sample') return sampleDocs();
    const docs: HistoryDoc[] = [];
    const current = this.ctx.view();
    const id = this.currentBoardId();
    if (current && id) docs.push(...docsFromView(current, id));
    const viewer = this.ctx.profile.profile().id;
    for (const board of this.otherBoards()) {
      try {
        const view = await readStoredBoard(board.id, viewer);
        if (view) docs.push(...docsFromView(view, board.id));
      } catch {
        // A board that can't be read is skipped; the rest are still searched.
      }
    }
    return docs;
  }

  private board() {
    const view = this.ctx.view();
    if (!view) throw new Error('The board is not open yet.');
    return view;
  }

  private async execute(
    label: string,
    work: (signal: AbortSignal) => Promise<{ result: AgentResult; via?: string }>,
  ): Promise<void> {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.state.set({ status: 'working', label });
    this.ctx.announce(`${label}…`);
    try {
      const { result, via } = await work(controller.signal);
      if (controller.signal.aborted) return;
      if (result.kind === 'actions') this.picked.set(result.actions.map(() => true));
      this.state.set({ status: 'done', result, via });
      this.ctx.announce(this.describe(result));
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = (err as Error).message || 'Something went wrong.';
      this.state.set({ status: 'error', message });
      this.ctx.announce(`The assistant failed: ${message}`);
    } finally {
      if (this.controller === controller) this.controller = null;
    }
  }

  private describe(result: AgentResult): string {
    switch (result.kind) {
      case 'groups':
        return `Found ${result.groups.length} groups. Review them, then apply or discard.`;
      case 'summary':
        return 'Summary ready.';
      case 'actions':
        return `${result.actions.length} action items suggested. Review them, then add or discard.`;
      case 'history':
        return result.answer.foundInNotes
          ? `Answer ready, citing ${result.answer.sources.length} ${result.answer.sources.length === 1 ? 'note' : 'notes'}.`
          : 'The notes on past boards do not answer that.';
      case 'none':
        return result.reason;
    }
  }
}
