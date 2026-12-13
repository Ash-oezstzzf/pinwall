// Runs the in-browser model off the main thread, so the board stays responsive.
// WebLLM (Apache-2.0, github.com/mlc-ai/web-llm) is copied next to this file at build time.
import { WebWorkerMLCEngineHandler } from './web-llm/index.js';

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (event) => handler.onmessage(event);
