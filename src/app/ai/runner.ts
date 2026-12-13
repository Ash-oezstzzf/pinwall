import { ChatRequest, ModelClient } from './model-client';
import { Schema, parseAndValidate } from './schema';

export interface CallLogEntry {
  at: number;
  purpose: string;
  model: string;
  ok: boolean;
  ms: number;
  promptTokens: number;
  outputTokens: number;
  attempt: number;
  error?: string;
}

/** A request whose answer must match `schema`; `rules` answers in demo mode without a model. */
export interface StructuredRequest<T> extends Omit<ChatRequest, 'schema'> {
  schema: Schema;
  /** Extra checks the schema can't express (note numbers exist, no duplicates). Returns an error. */
  check?: (value: T) => string | null;
}

export class AiError extends Error {}

const TIME_LIMIT_MS = 180_000;

/**
 * The single path every model call takes: a time limit, schema validation plus extra checks,
 * one retry that tells the model what was wrong, and a log line per attempt.
 */
export class Runner {
  constructor(
    readonly client: ModelClient,
    private readonly log: (entry: CallLogEntry) => void = () => {},
  ) {}

  async structured<T>(request: StructuredRequest<T>): Promise<T> {
    if (this.client.prepare) {
      try {
        await this.client.prepare(request.signal);
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        throw new AiError((err as Error).message);
      }
    }
    const messages = [...request.messages];
    let lastError = '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      const started = Date.now();
      const signal = request.signal
        ? AbortSignal.any([request.signal, AbortSignal.timeout(TIME_LIMIT_MS)])
        : AbortSignal.timeout(TIME_LIMIT_MS);
      try {
        const result = await this.client.chat({ ...request, messages: [...messages], signal });
        const parsed = parseAndValidate<T>(request.schema, result.content);
        const error = parsed.ok ? (request.check?.(parsed.value) ?? null) : parsed.error;
        this.log({
          at: started,
          purpose: request.purpose,
          model: this.client.label,
          ok: !error,
          ms: Date.now() - started,
          promptTokens: result.promptTokens,
          outputTokens: result.outputTokens,
          attempt,
          ...(error ? { error } : {}),
        });
        if (parsed.ok && !error) return parsed.value;
        lastError = error ?? 'invalid answer';
        messages.push(
          { role: 'assistant', content: result.content.slice(0, 2000) },
          {
            role: 'user',
            content: `That answer was rejected: ${lastError}. Reply again with JSON only, following the same rules.`,
          },
        );
      } catch (err) {
        const e = err as Error;
        const message =
          e.name === 'TimeoutError' ? 'the model took longer than 3 minutes' : e.message;
        this.log({
          at: started,
          purpose: request.purpose,
          model: this.client.label,
          ok: false,
          ms: Date.now() - started,
          promptTokens: 0,
          outputTokens: 0,
          attempt,
          error: message,
        });
        if (e.name === 'AbortError') throw err;
        throw new AiError(message);
      }
    }
    throw new AiError(`The model's answer failed the checks twice (${lastError}).`);
  }
}
