import { Injectable, computed, signal } from '@angular/core';
import { BrowserModelClient } from './browser-client';
import { BROWSER_MODELS, DEFAULT_BROWSER_MODEL } from './browser-models';
import { DemoClient } from './demo-client';
import { ModelClient, OllamaClient, OllamaConfig } from './model-client';
import { EMBED_MODEL } from './history';
import { Embedder, IdbVectorCache, MemoryVectorCache, VectorCache } from './retrieval';
import { CallLogEntry, Runner } from './runner';

export type AiMode = 'demo' | 'browser' | 'ollama';

export interface AiSettings extends OllamaConfig {
  mode: AiMode;
  /** WebLLM model id for the in-browser mode. */
  browserModel: string;
}

const KEY = 'pinwall:ai';

export const DEFAULT_AI_SETTINGS: AiSettings = {
  mode: 'demo',
  url: 'http://localhost:11434',
  chatModel: 'qwen3:4b',
  browserModel: DEFAULT_BROWSER_MODEL,
};

const modeOf = (v: unknown): AiMode => (v === 'ollama' || v === 'browser' ? v : 'demo');
const browserModelOf = (v: unknown): string =>
  BROWSER_MODELS.some((m) => m.id === v) ? (v as string) : DEFAULT_BROWSER_MODEL;

/**
 * Which model the assistant uses, kept on this device only. The default is the demo model, so the
 * public site works with nothing installed and downloads nothing. "In your browser" runs an
 * open-source model on this device's graphics card; "bring your own model" points it at Ollama.
 */
@Injectable({ providedIn: 'root' })
export class AiSettingsService {
  readonly settings = signal<AiSettings>(load());
  /** The last 50 model calls, newest first, for the "what happened" view. */
  readonly log = signal<CallLogEntry[]>([]);

  readonly client = computed<ModelClient>(() => {
    const s = this.settings();
    if (s.mode === 'ollama') return new OllamaClient(s);
    if (s.mode === 'browser') return new BrowserModelClient(s.browserModel);
    return new DemoClient();
  });

  /**
   * Embeddings for "Ask about past retros", only with Ollama (nomic-embed-text). The demo and
   * in-browser modes search by keywords instead.
   */
  readonly embedder = computed<Embedder | null>(() => {
    const s = this.settings();
    if (s.mode !== 'ollama') return null;
    const client = new OllamaClient(s);
    return {
      model: EMBED_MODEL,
      embed: (texts, signal) => client.embed(EMBED_MODEL, texts, signal),
    };
  });

  /** Embeddings already made on this device, so each note is embedded once. */
  readonly vectorCache: VectorCache =
    typeof indexedDB === 'undefined' ? new MemoryVectorCache() : new IdbVectorCache();

  readonly runner = computed(
    () => new Runner(this.client(), (entry) => this.log.update((l) => [entry, ...l].slice(0, 50))),
  );

  save(settings: AiSettings): void {
    const clean: AiSettings = {
      mode: modeOf(settings.mode),
      browserModel: browserModelOf(settings.browserModel),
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
      mode: modeOf(raw.mode),
      browserModel: browserModelOf(raw.browserModel),
      url: str(raw.url, DEFAULT_AI_SETTINGS.url),
      chatModel: str(raw.chatModel, DEFAULT_AI_SETTINGS.chatModel),
    };
  } catch {
    return DEFAULT_AI_SETTINGS;
  }
}
