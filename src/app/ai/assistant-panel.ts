import { Dialog } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  afterNextRender,
  inject,
  output,
  signal,
} from '@angular/core';
import { NOTE_COLORS } from '../core/board-model';
import { BoardContext } from '../board/board-context';
import { AgentResult, Route, route as routeRequest, runAgent } from './agents';
import { AiSettingsDialog } from './ai-settings-dialog';
import { AiSettingsService } from './ai-settings.service';
import { browserModelStatus } from './browser-client';

type State =
  | { status: 'idle' }
  | { status: 'working'; label: string }
  | { status: 'done'; result: AgentResult; via?: string }
  | { status: 'error'; message: string };

const LABELS: Record<Exclude<Route, 'none'>, string> = {
  group: 'Grouping similar notes',
  summarise: 'Summarising the board',
  actions: 'Suggesting action items',
};

/**
 * The assistant: three agents behind a router. Agents only propose; nothing changes on the board
 * until a person presses Apply, and applying is one undo step.
 */
@Component({
  selector: 'app-assistant-panel',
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

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
    // Opening the panel moves focus to it, so keyboard and screen-reader users land in it.
    afterNextRender(() => document.getElementById('assistant-title')?.focus());
  }

  protected run(which: Exclude<Route, 'none'>): void {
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
      return {
        result: await runAgent(this.ai.runner(), choice.route, this.board(), signal),
        via: LABELS[choice.route],
      };
    });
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
      case 'none':
        return result.reason;
    }
  }
}
