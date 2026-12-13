import { Schema, toJsonSchema } from './schema';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  /** What the call is for; shown in the call log and used by the demo model. */
  purpose: string;
  messages: ChatMessage[];
  /** Forces the answer into this shape (constrained decoding). */
  schema?: Schema;
  temperature?: number;
  signal?: AbortSignal;
}

export interface ChatResult {
  content: string;
  promptTokens: number;
  outputTokens: number;
}

/** Anything that can answer chat requests. Agents depend only on this. */
export interface ModelClient {
  readonly label: string;
  chat(request: ChatRequest): Promise<ChatResult>;
  /**
   * One-time set-up before the first call, such as downloading a model. It runs before a call's
   * time limit starts, so a slow first download is not mistaken for a stuck model.
   */
  prepare?(signal?: AbortSignal): Promise<void>;
}

export interface OllamaConfig {
  url: string;
  chatModel: string;
}

export class ModelError extends Error {}

/**
 * Talks to an Ollama server, usually on this computer. Answers are streamed, so a slow model never
 * hits a client timeout while it is still working.
 */
export class OllamaClient implements ModelClient {
  readonly label: string;
  private readonly base: string;

  constructor(private readonly config: OllamaConfig) {
    this.base = config.url.replace(/\/+$/, '');
    this.label = `${config.chatModel} via Ollama`;
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    const body = {
      model: this.config.chatModel,
      messages: request.messages,
      stream: true,
      // With a schema, thinking is off: the schema forces JSON from the first token, which is
      // about 10x cheaper than letting a reasoning model think first (measured on qwen3:4b).
      think: false,
      ...(request.schema ? { format: toJsonSchema(request.schema) } : {}),
      options: { temperature: request.temperature ?? 0, num_ctx: 8192 },
    };
    const res = await this.post('/api/chat', body, request.signal);
    let content = '';
    let last: Record<string, unknown> = {};
    for await (const line of ndjson(res)) {
      const message = line['message'] as { content?: string } | undefined;
      content += message?.content ?? '';
      last = line;
      if (typeof line['error'] === 'string') throw new ModelError(line['error']);
    }
    return {
      content: content.trim(),
      promptTokens: Number(last['prompt_eval_count'] ?? 0),
      outputTokens: Number(last['eval_count'] ?? 0),
    };
  }

  /** Embeddings, used by the evals to measure the embedding baseline. One vector per text. */
  async embed(model: string, texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (!texts.length) return [];
    const res = await this.post('/api/embed', { model, input: texts }, signal);
    const data = (await res.json()) as { embeddings?: number[][] };
    if (!Array.isArray(data.embeddings) || data.embeddings.length !== texts.length) {
      throw new ModelError('The embedding model returned an unexpected answer.');
    }
    return data.embeddings;
  }

  /** The models installed on the server, for the settings screen. */
  async models(signal?: AbortSignal): Promise<string[]> {
    const res = await fetch(`${this.base}/api/tags`, { signal });
    if (!res.ok) throw new ModelError(`Ollama answered ${res.status}.`);
    const data = (await res.json()) as { models?: { name: string }[] };
    return (data.models ?? []).map((m) => m.name);
  }

  private async post(path: string, body: object, signal?: AbortSignal): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError' || (err as Error).name === 'TimeoutError') throw err;
      throw new ModelError(
        `Could not reach Ollama at ${this.base}. Is it running, and does OLLAMA_ORIGINS allow this site?`,
      );
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new ModelError(`Ollama answered ${res.status}: ${text.slice(0, 160)}`);
    }
    return res;
  }
}

async function* ndjson(res: Response): AsyncGenerator<Record<string, unknown>> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) yield JSON.parse(line) as Record<string, unknown>;
    }
    if (done) break;
  }
  if (buffer.trim()) yield JSON.parse(buffer) as Record<string, unknown>;
}
