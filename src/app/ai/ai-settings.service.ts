import { Injectable, computed, signal } from '@angular/core';
import { DemoClient } from './demo-client';
import { ModelClient, OllamaClient, OllamaConfig } from './model-client';
import { CallLogEntry, Runner } from './runner';

export type AiMode = 'demo' | 'ollama';

export interface AiSettings extends OllamaConfig {
  mode: AiMode;
}

const KEY = 'pinwall:ai';

export const DEFAULT_AI_SETTINGS: AiSettings = {
  mode: 'demo',
  url: 'http://localhost:11434',
  chatModel: 'qwen3:4b',
};

/**
 * Which model the assistant uses, kept on this device only. The default is the demo model, so the
 * public site works with nothing installed; "bring your own model" points it at Ollama.
 */
@Injectable({ providedIn: 'root' })
export class AiSettingsService {
  readonly settings = signal<AiSettings>(load());
  /** The last 50 model calls, newest first, for the "what happened" view. */
  readonly log = signal<CallLogEntry[]>([]);

  readonly client = computed<ModelClient>(() => {
    const s = this.settings();
    return s.mode === 'ollama' ? new OllamaClient(s) : new DemoClient();
  });

  readonly runner = computed(
    () => new Runner(this.client(), (entry) => this.log.update((l) => [entry, ...l].slice(0, 50))),
  );

  save(settings: AiSettings): void {
    const clean: AiSettings = {
      mode: settings.mode === 'ollama' ? 'ollama' : 'demo',
      url: settings.url.trim() || DEFAULT_AI_SETTINGS.url,
      chatModel: settings.chatModel.trim() || DEFAULT_AI_SETTINGS.chatModel,
    };
    this.settings.set(clean);
    try {
      localStorage.setItem(KEY, JSON.stringify(clean));
    } catch {
      // Storage unavailable: the setting lasts for this visit.
    }
  }
}

function load(): AiSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<AiSettings> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT_AI_SETTINGS;
    const str = (v: unknown, d: string) =>
      typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : d;
    return {
      mode: raw.mode === 'ollama' ? 'ollama' : 'demo',
      url: str(raw.url, DEFAULT_AI_SETTINGS.url),
      chatModel: str(raw.chatModel, DEFAULT_AI_SETTINGS.chatModel),
    };
  } catch {
    return DEFAULT_AI_SETTINGS;
  }
}
