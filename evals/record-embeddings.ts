// Records real embeddings of the eval notes, so the grouping eval can run in CI without a model.
// Run locally with Ollama and nomic-embed-text:  npm run eval:record
import { writeFileSync } from 'node:fs';
import { OllamaClient } from '../src/app/ai/model-client';
import { BOARDS } from './data';

const client = new OllamaClient({
  url: process.env['OLLAMA_URL'] ?? 'http://localhost:11434',
  chatModel: 'qwen3:4b',
});

const boards: Record<string, number[][]> = {};
for (const board of BOARDS) {
  const vectors = await client.embed(
    'nomic-embed-text',
    board.notes.map((n) => `clustering: ${n.text}`),
  );
  // 5 decimals keeps the file small; the cosine changes by less than 1e-4.
  boards[board.name] = vectors.map((v) => v.map((x) => Math.round(x * 1e5) / 1e5));
  console.log(`${board.name}: ${vectors.length} notes, ${vectors[0].length} dimensions`);
}
writeFileSync(
  'evals/fixtures/nomic-embed-text.json',
  JSON.stringify({
    model: 'nomic-embed-text',
    prefix: 'clustering: ',
    recorded: new Date().toISOString(),
    boards,
  }),
);
console.log('Saved evals/fixtures/nomic-embed-text.json');
