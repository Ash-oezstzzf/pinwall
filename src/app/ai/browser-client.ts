import { signal } from '@angular/core';
import { browserModel } from './browser-models';
import { ChatRequest, ChatResult, ModelClient, ModelError } from './model-client';
import { toJsonSchema } from './schema';

/** The parts of WebLLM's engine this client uses, so tests can stand in for it. */
export interface ChatEngine {
  chat: {
    completions: {
      create(request: Record<string, unknown>): Promise<{
        choices: { message: { content: string | null }; finish_reason?: string | null }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      }>;
    };
  };
  interruptGenerate(): void;
}

export interface LoadStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  /** Downloading the weights (first use only), or putting them on the graphics card. */
  phase: 'download' | 'start';
  /** 0 to 1 within the phase. */
  progress: number;
  text: string;
}

/** WebLLM reports "Fetching param cache[…]" while downloading, then "Loading model from cache[…]". */
export function phaseOf(text: string): LoadStatus['phase'] {
  return /fetch/i.test(text) ? 'download' : 'start';
}

/** Download and start-up progress of the in-browser model, for the assistant panel. */
export const browserModelStatus = signal<LoadStatus>({
  state: 'idle',
  phase: 'start',
  progress: 0,
  text: '',
});

export type EngineLoader = (
  modelId: string,
  onProgress: (progress: number, text: string) => void,
) => Promise<ChatEngine>;

/**
 * Starts WebLLM in a worker. Its prebuilt file (6.8 MB) is served from /vendor and loaded only when
 * someone picks this model, by both the page and the worker, so it downloads once and never sits in
 * the app's own bundle or the offline pre-cache.
 */
const loadWebLlm: EngineLoader = async (modelId, onProgress) => {
  const base = document.baseURI;
  const webllm = (await import(
    /* @vite-ignore */ new URL('vendor/web-llm/index.js', base).href
  )) as typeof import('@mlc-ai/web-llm');
  const worker = new Worker(new URL('vendor/webllm-worker.js', base), { type: 'module' });
  return webllm.CreateWebWorkerMLCEngine(
    worker,
    modelId,
    { initProgressCallback: (report) => onProgress(report.progress, report.text) },
    // The agents' prompts are sized for an 8K-token window (see AI_LIMITS).
    { context_window_size: 8192 },
  ) as unknown as Promise<ChatEngine>;
};

/** One engine per page: switching back to a model already loaded is instant. */
let current: { modelId: string; engine: Promise<ChatEngine> } | null = null;

/**
 * A model running in this browser on the graphics card. The first call downloads it (once; the
 * browser caches it) and starts it; nothing is sent to any server.
 */
export class BrowserModelClient implements ModelClient {
  readonly label: string;

  constructor(
    private readonly modelId: string,
    private readonly load: EngineLoader = loadWebLlm,
  ) {
    this.label = `${browserModel(modelId).name} in your browser`;
  }

  /** Downloads and starts the model if needed. Stopping only stops waiting: the load carries on. */
  async prepare(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const engine = this.engine();
    if (!signal) {
      await engine;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      engine.then(
        () => (signal.removeEventListener('abort', onAbort), resolve()),
        (err: unknown) => (signal.removeEventListener('abort', onAbort), reject(err)),
      );
    });
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    const engine = await this.engine();
    const onAbort = () => engine.interruptGenerate();
    request.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      request.signal?.throwIfAborted();
      const reply = await engine.chat.completions.create({
        messages: request.schema ? withJsonInstruction(request) : request.messages,
        temperature: request.temperature ?? 0,
        max_tokens: 1500,
        // As with Ollama: no thinking when the schema forces JSON; it is far cheaper.
        extra_body: { enable_thinking: false },
        ...(request.schema
          ? {
              response_format: {
                type: 'json_object',
                schema: JSON.stringify(toJsonSchema(request.schema)),
              },
            }
          : {}),
      });
      request.signal?.throwIfAborted();
      const choice = reply.choices[0];
      if (choice?.finish_reason === 'length') {
        throw new ModelError('The answer was cut off. Try a smaller board or a shorter request.');
      }
      return {
        content: (choice?.message.content ?? '').trim(),
        promptTokens: reply.usage?.prompt_tokens ?? 0,
        outputTokens: reply.usage?.completion_tokens ?? 0,
      };
    } catch (err) {
      if (request.signal?.aborted) throw request.signal.reason ?? err;
      if (err instanceof ModelError) throw err;
      const message = (err as Error)?.message ?? String(err);
      if (isGpuLost(message)) {
        // The engine is dead; the next request starts it again (from the browser's cache).
        if (current?.modelId === this.modelId) current = null;
        browserModelStatus.set({ state: 'idle', phase: 'start', progress: 0, text: '' });
        throw new ModelError(
          'The graphics card stopped the model (Windows resets it when one step runs too long, ' +
            'common on built-in graphics). Try again; a smaller model in the settings helps.',
        );
      }
      throw new ModelError(`The in-browser model failed: ${message}`);
    } finally {
      request.signal?.removeEventListener('abort', onAbort);
    }
  }

  private engine(): Promise<ChatEngine> {
    if (current?.modelId === this.modelId) return current.engine;
    browserModelStatus.set({ state: 'loading', phase: 'start', progress: 0, text: 'Starting…' });
    const engine = this.load(this.modelId, (progress, text) =>
      browserModelStatus.set({ state: 'loading', phase: phaseOf(text), progress, text }),
    ).then(
      (ready) => {
        browserModelStatus.set({ state: 'ready', phase: 'start', progress: 1, text: 'Ready' });
        return ready;
      },
      (err: unknown) => {
        current = null;
        const message = (err as Error)?.message ?? String(err);
        browserModelStatus.set({ state: 'error', phase: 'start', progress: 0, text: message });
        throw new ModelError(`Could not start the in-browser model: ${message}`);
      },
    );
    current = { modelId: this.modelId, engine };
    return engine;
  }
}

/**
 * WebLLM's JSON mode needs the prompt to ask for JSON too, or a small model can stall on whitespace.
 * The schema itself still forces the shape token by token.
 */
function withJsonInstruction(request: ChatRequest): ChatRequest['messages'] {
  const rule =
    'Answer with one JSON object only, matching this JSON Schema: ' +
    JSON.stringify(toJsonSchema(request.schema!));
  const [first, ...rest] = request.messages;
  return first?.role === 'system'
    ? [{ role: 'system', content: `${first.content}\n\n${rule}` }, ...rest]
    : [{ role: 'system', content: rule }, ...request.messages];
}

/** WebGPU's ways of saying the device is gone. */
export function isGpuLost(message: string): boolean {
  return /device (was )?lost|instance reference no longer exists|GPUDevice.*destroyed|DXGI_ERROR/i.test(
    message,
  );
}

/** For tests: forget the loaded engine. */
export function resetBrowserEngine(): void {
  current = null;
  browserModelStatus.set({ state: 'idle', phase: 'start', progress: 0, text: '' });
}
