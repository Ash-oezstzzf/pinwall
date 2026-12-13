/**
 * Open-source models that run inside the browser on the graphics card (WebGPU), through WebLLM.
 * Weights come from Hugging Face (mlc-ai) once, then stay in the browser's cache. Notes never leave
 * the device: the model runs on it.
 */
export interface BrowserModel {
  id: string;
  name: string;
  /** Rough first download, for the settings screen. */
  download: string;
  /** Graphics memory it needs while running, from WebLLM's model list (8K context adds a little). */
  memory: string;
}

export const BROWSER_MODELS: readonly BrowserModel[] = [
  {
    id: 'Qwen3-1.7B-q4f16_1-MLC',
    name: 'Qwen3 1.7B',
    download: 'about 1 GB',
    memory: 'about 2.5 GB',
  },
  { id: 'Qwen3-4B-q4f16_1-MLC', name: 'Qwen3 4B', download: 'about 2.3 GB', memory: 'about 4 GB' },
  {
    id: 'Qwen3-0.6B-q4f16_1-MLC',
    name: 'Qwen3 0.6B',
    download: 'about 0.4 GB',
    memory: 'about 1.5 GB',
  },
];

export const DEFAULT_BROWSER_MODEL = BROWSER_MODELS[0].id;

export function browserModel(id: string): BrowserModel {
  return BROWSER_MODELS.find((m) => m.id === id) ?? BROWSER_MODELS[0];
}

/** Whether this browser can run a model on the graphics card. */
export async function hasWebGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}
