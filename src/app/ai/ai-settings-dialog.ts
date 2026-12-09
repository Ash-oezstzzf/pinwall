import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AiSettings, AiSettingsService } from './ai-settings.service';
import { OllamaClient } from './model-client';

@Component({
  selector: 'app-ai-settings-dialog',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      class="dialog ai-settings"
      role="dialog"
      aria-labelledby="ai-settings-title"
      (ngSubmit)="save()"
    >
      <h2 id="ai-settings-title">Assistant model</h2>
      <fieldset>
        <legend class="visually-hidden">Model</legend>
        <label class="choice">
          <input type="radio" name="mode" value="demo" [(ngModel)]="draft.mode" />
          <span>
            <strong>Demo model</strong>
            <span class="hint"
              >Simple word-matching rules in your browser. No AI, nothing to install.</span
            >
          </span>
        </label>
        <label class="choice">
          <input type="radio" name="mode" value="ollama" [(ngModel)]="draft.mode" />
          <span>
            <strong>My own model (Ollama)</strong>
            <span class="hint">
              Open-source models running on your computer. Notes go only to the address below, never
              to a cloud service.
            </span>
          </span>
        </label>
      </fieldset>

      @if (draft.mode === 'ollama') {
        <div class="fields">
          <label for="ai-url">Ollama address</label>
          <input
            id="ai-url"
            class="input mono"
            name="url"
            [(ngModel)]="draft.url"
            autocomplete="off"
          />
          <label for="ai-chat">Model</label>
          <input
            id="ai-chat"
            class="input mono"
            name="chat"
            [(ngModel)]="draft.chatModel"
            autocomplete="off"
          />
        </div>
        <div class="test-row">
          <button type="button" class="btn small" (click)="test()" [disabled]="testing()">
            {{ testing() ? 'Checking…' : 'Check connection' }}
          </button>
          <p class="status" role="status">{{ status() }}</p>
        </div>
        <details>
          <summary>How to set up Ollama</summary>
          <ol>
            <li>Install Ollama from ollama.com.</li>
            <li>Download a model: <code>ollama pull qwen3:4b</code> (2.5 GB).</li>
            <li>
              Let this site talk to it: set the environment variable
              <code>OLLAMA_ORIGINS</code> to <code>{{ origin }}</code>, then restart Ollama.
            </li>
          </ol>
        </details>
      }

      <div class="dialog-actions">
        <button type="button" class="btn" (click)="ref.close()">Cancel</button>
        <button type="submit" class="btn primary">Save</button>
      </div>
    </form>
  `,
  styles: `
    fieldset {
      display: grid;
      gap: 0.6rem;
      margin: 0 0 1rem;
      padding: 0;
      border: 0;
    }
    .choice {
      display: flex;
      gap: 0.7rem;
      align-items: flex-start;
      padding: 0.75rem;
      border: 2px solid var(--line);
      border-radius: var(--radius);
      background: var(--paper);
      cursor: pointer;
    }
    .choice input {
      width: 18px;
      height: 18px;
      margin-top: 0.15rem;
      accent-color: var(--accent);
      flex: none;
    }
    .choice strong,
    .hint {
      display: block;
    }
    .hint {
      margin-top: 0.2rem;
      color: var(--ink-soft);
      font-size: 0.88rem;
    }
    .fields {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.5rem 0.75rem;
      align-items: center;
    }
    .fields label {
      font-weight: 600;
      font-size: 0.9rem;
    }
    .fields .input {
      min-width: 0;
      font-size: 0.85rem;
    }
    .test-row {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      margin: 0.8rem 0;
    }
    .status {
      margin: 0 !important;
      font-size: 0.85rem;
    }
    details {
      font-size: 0.9rem;
    }
    summary {
      cursor: pointer;
      font-weight: 600;
    }
    code {
      font-family: var(--mono);
      font-size: 0.82rem;
      overflow-wrap: anywhere;
    }
    @media (max-width: 480px) {
      .fields {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class AiSettingsDialog {
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
  private readonly service = inject(AiSettingsService);
  protected readonly draft: AiSettings = { ...this.service.settings() };
  protected readonly testing = signal(false);
  protected readonly status = signal('');
  protected readonly origin = location.origin;

  protected async test(): Promise<void> {
    this.testing.set(true);
    this.status.set('');
    try {
      const models = await new OllamaClient(this.draft).models(AbortSignal.timeout(8000));
      const m = this.draft.chatModel.trim();
      const installed = models.some((name) => name === m || name === `${m}:latest`);
      this.status.set(
        installed
          ? `Connected. ${m} is installed.`
          : `Connected, but ${m} is not installed. Installed: ${models.join(', ') || 'none'}.`,
      );
    } catch (err) {
      this.status.set(
        (err as Error).name === 'TimeoutError'
          ? 'No answer within 8 seconds.'
          : (err as Error).message,
      );
    } finally {
      this.testing.set(false);
    }
  }

  protected save(): void {
    this.service.save(this.draft);
    this.ref.close(true);
  }
}
