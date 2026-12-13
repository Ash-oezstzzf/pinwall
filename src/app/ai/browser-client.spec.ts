import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BrowserModelClient,
  ChatEngine,
  browserModelStatus,
  resetBrowserEngine,
} from './browser-client';
import { ModelError } from './model-client';
import { AiError, Runner } from './runner';
import { Schema } from './schema';

const schema: Schema = {
  type: 'object',
  properties: { route: { type: 'string', enum: ['group', 'none'] } },
  required: ['route'],
};

function fakeEngine(
  reply: { content: string; finish?: string } = { content: '{"route":"group"}' },
) {
  const create = vi.fn(async (_request: Record<string, unknown>) => ({
    choices: [{ message: { content: reply.content }, finish_reason: reply.finish ?? 'stop' }],
    usage: { prompt_tokens: 120, completion_tokens: 8 },
  }));
  const engine: ChatEngine = { chat: { completions: { create } }, interruptGenerate: vi.fn() };
  return { engine, create };
}

afterEach(() => resetBrowserEngine());

describe('BrowserModelClient', () => {
  it('asks for schema-shaped JSON with thinking off, and reports token counts', async () => {
    const { engine, create } = fakeEngine();
    const client = new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', async () => engine);
    const result = await client.chat({
      purpose: 'route',
      schema,
      messages: [
        { role: 'system', content: 'You route requests.' },
        { role: 'user', content: 'group these' },
      ],
    });

    expect(client.label).toBe('Qwen3 1.7B in your browser');
    expect(result).toEqual({ content: '{"route":"group"}', promptTokens: 120, outputTokens: 8 });
    const request = create.mock.calls[0][0] as Record<string, any>;
    expect(request['extra_body']).toEqual({ enable_thinking: false });
    expect(request['temperature']).toBe(0);
    expect(request['response_format'].type).toBe('json_object');
    expect(JSON.parse(request['response_format'].schema).properties.route.enum).toEqual([
      'group',
      'none',
    ]);
    // WebLLM needs the prompt itself to ask for JSON, added to the existing system message.
    expect(request['messages'][0].content).toMatch(
      /^You route requests\.\n\nAnswer with one JSON object only/,
    );
    expect(request['messages']).toHaveLength(2);
  });

  it('loads the model once, shows progress, and reuses it', async () => {
    const { engine } = fakeEngine();
    const load = vi.fn(async (_id: string, progress: (p: number, t: string) => void) => {
      progress(0.5, 'Fetching param cache[3/30]');
      expect(browserModelStatus()).toMatchObject({
        state: 'loading',
        phase: 'download',
        progress: 0.5,
      });
      return engine;
    });
    const a = new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', load);
    const b = new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', load);
    await a.chat({ purpose: 'x', messages: [{ role: 'user', content: 'hi' }] });
    await b.chat({ purpose: 'x', messages: [{ role: 'user', content: 'hi' }] });
    expect(load).toHaveBeenCalledTimes(1);
    expect(browserModelStatus().state).toBe('ready');
  });

  it('explains a model that fails to start, and tries again next time', async () => {
    const { engine } = fakeEngine();
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('WebGPU device lost'))
      .mockResolvedValueOnce(engine);
    const client = new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', load);
    const ask = () => client.chat({ purpose: 'x', messages: [{ role: 'user', content: 'hi' }] });
    await expect(ask()).rejects.toThrow(/Could not start the in-browser model: WebGPU device lost/);
    expect(browserModelStatus().state).toBe('error');
    await expect(ask()).resolves.toMatchObject({ content: '{"route":"group"}' });
  });

  it('treats a cut-off answer as an error', async () => {
    const { engine } = fakeEngine({ content: '{"route":', finish: 'length' });
    const client = new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', async () => engine);
    await expect(
      client.chat({ purpose: 'x', schema, messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toBeInstanceOf(ModelError);
  });

  it('stops the model when the request is cancelled', async () => {
    let finish!: () => void;
    const engine: ChatEngine = {
      chat: {
        completions: {
          create: () =>
            new Promise((resolve) => {
              finish = () => resolve({ choices: [{ message: { content: 'late' } }] });
            }),
        },
      },
      interruptGenerate: vi.fn(() => finish()),
    };
    const client = new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', async () => engine);
    const controller = new AbortController();
    const pending = client.chat({
      purpose: 'x',
      messages: [{ role: 'user', content: 'hi' }],
      signal: controller.signal,
    });
    await new Promise((r) => setTimeout(r));
    controller.abort();
    await expect(pending).rejects.toBeDefined();
    expect(engine.interruptGenerate).toHaveBeenCalled();
  });

  it('loads the model before the time limit of a call starts', async () => {
    vi.useFakeTimers();
    try {
      const { engine } = fakeEngine();
      // A download that takes 10 minutes, far past the 3-minute limit of one call.
      const load = () => new Promise<ChatEngine>((r) => setTimeout(() => r(engine), 600_000));
      const runner = new Runner(new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', load));
      const answer = runner.structured<{ route: string }>({
        purpose: 'route',
        schema,
        messages: [{ role: 'user', content: 'group' }],
      });
      await vi.advanceTimersByTimeAsync(600_000);
      await expect(answer).resolves.toEqual({ route: 'group' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a model that cannot start as an assistant error', async () => {
    const runner = new Runner(
      new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', async () => {
        throw new Error('out of memory');
      }),
    );
    const answer = runner.structured({ purpose: 'route', schema, messages: [] });
    await expect(answer).rejects.toBeInstanceOf(AiError);
    await expect(answer).rejects.toThrow(/out of memory/);
  });

  it('restarts the model after the graphics card drops it', async () => {
    const { engine, create } = fakeEngine();
    create.mockRejectedValueOnce(
      new Error(
        "Failed to execute 'mapAsync' on 'GPUBuffer': A valid external Instance reference no longer exists.",
      ),
    );
    const load = vi.fn(async () => engine);
    const client = new BrowserModelClient('Qwen3-1.7B-q4f16_1-MLC', load);
    const ask = () => client.chat({ purpose: 'x', messages: [{ role: 'user', content: 'hi' }] });
    await expect(ask()).rejects.toThrow(/graphics card stopped the model/);
    await expect(ask()).resolves.toMatchObject({ content: '{"route":"group"}' });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
