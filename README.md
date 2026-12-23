# Pinwall

**Live boards for small teams: retros, kanban and brainstorms that sync browser to browser.**
No accounts, no backend holding your notes, and it keeps working offline.

**Live app:** https://ash-oezstzzf.github.io/pinwall/

![A retrospective board in Pinwall, light theme](docs/board-light.png)

## What it does

- **Real-time collaboration without a server.** Everyone with the link edits the same board. Notes,
  votes, columns and moves sync peer to peer over WebRTC.
- **Edits merge, even offline.** The board is a [Yjs](https://github.com/yjs/yjs) CRDT. Two people typing
  in the same note keep both edits. Someone who edited offline on a train catches up when they reconnect,
  with no conflicts to resolve.
- **Private by link.** The board key lives in the URL `#fragment`, which browsers never send to a server.
  It is the room password, so the public relays used to find peers never see the board.
- **Presence.** Avatars show who is here. A coloured ring and name tag show who is typing in which note.
- **Drag and drop, mouse, touch or keyboard.** Notes move with the pointer, or with the arrow keys on a
  note's handle. Screen readers hear each move.
- **Undo that respects other people.** Ctrl+Z undoes only *your* changes, never a teammate's.
- **Votes, sorting and export.** One vote per person per note, a "most votes first" view, and a Markdown
  export for the meeting notes.
- **An AI assistant that only suggests.** Three agents group similar notes, summarise the board and
  suggest action items, and a fourth answers questions about past retros from their notes, citing
  them (retrieval-augmented generation). A router refuses anything else. They run on an open-source model
  inside your browser (WebGPU), on your own computer (Ollama), or a no-AI demo model, the default. Nothing changes until you
  apply it. [More below](#the-assistant-ai-agents).
- **A guided tour.** The **?** button walks through the page it is on: what each control does, with a
  spotlight on it. The home tour can carry on into a sample board. It is a focus-trapped dialog, works
  with the keyboard (arrow keys, Esc), docks above the content on phones, and skips steps for things the
  board does not show yet. Built on Angular CDK in under 500 lines, styles included, with no tour library.
- **Installable and offline.** A service worker caches the app. Boards are stored in IndexedDB.

![The same board in the dark theme](docs/board-dark.png)

## How it works

```
 Browser A                                   Browser B
 ┌──────────────┐  Yjs updates + awareness  ┌──────────────┐
 │  Y.Doc       │◄─────── WebRTC ─────────►│  Y.Doc       │
 │  IndexedDB   │   (found via Nostr relays,│  IndexedDB   │
 └──────┬───────┘    key = room password)   └──────────────┘
        │ BroadcastChannel
 ┌──────┴───────┐
 │ Same browser,│
 │ another tab  │
 └──────────────┘
```

| Layer | Code | Notes |
| --- | --- | --- |
| Board model | [`board-model.ts`](src/app/core/board-model.ts) | One `Y.Doc`: `meta`, `columns`, `cards` maps. Card text is `Y.Text`, so it merges by character. Every read is validated, because data may come from another peer. |
| Ordering | [`order.ts`](src/app/core/order.ts) | Fractional positions: a move writes one number, so concurrent moves never corrupt the order. |
| Text binding | [`text-diff.ts`](src/app/core/text-diff.ts) | A plain `<textarea>` bound to `Y.Text`: typing becomes the smallest insert/delete, and remote edits move your caret instead of resetting it. |
| Sync protocol | [`peer-sync.ts`](src/app/core/sync/peer-sync.ts) | y-protocols sync (state vectors, so late joiners get only what they miss) and awareness, relayed across any number of transports. Oversized or malformed messages are dropped. |
| Transports | [`tab-transport.ts`](src/app/core/sync/tab-transport.ts), [`p2p-transport.ts`](src/app/core/sync/p2p-transport.ts) | BroadcastChannel between tabs; [Trystero](https://github.com/dmotz/trystero) WebRTC between devices, loaded lazily. |
| Session | [`board-session.ts`](src/app/core/board-session.ts) | Wires the doc, IndexedDB, transports, presence and the undo manager (tracks local edits only) into Angular signals. |

The UI is Angular 22: zoneless, signals, standalone components and OnPush. It uses Angular CDK for drag and
drop, menus, dialogs and live announcements.

## The assistant (AI agents)

An **Assistant** panel on every board runs four small AI agents behind a router:

- **Group similar notes** finds notes about the same topic, names each group, and (when you press
  Apply) gives each group its own colour and gathers its notes together in each column.
- **Summarise** writes an overview, what went well and what to improve, ready to copy as Markdown.
- **Suggest actions** proposes up to four action items, each citing the notes it addresses. You
  tick the ones you want and they are added to the Action items column.
- **Ask about past retros** answers a question such as "What caused our flaky tests and how did we
  fix them?" from the notes on this board and the other boards on this device, or from a sample
  history of 12 made-up retros. It cites the notes it used: clicking a citation shows the note,
  highlights it if it is on the open board, or links to its board. If the notes don't answer the
  question, it says so.
- **Ask in your own words**: a router sends the request to the right agent, and refuses anything
  else (deleting notes, editing other people's notes, questions unrelated to the team's boards).

![The assistant panel grouping notes on a sample retro (demo model)](docs/assistant.png)

**A real model in your browser.** In the assistant's settings, choose "Open-source model in your
browser" and the agents run on Qwen3 (1.7B by default; 0.6B and 4B to choose from) on your own
graphics card, through [WebLLM](https://github.com/mlc-ai/web-llm) and WebGPU. Nothing to install,
no account, no server: the notes never leave the device. The first use downloads the model once
(about 1 GB for 1.7B) and the browser keeps it; the panel shows the download progress. It needs
WebGPU (recent Chrome or Edge on a computer); the settings say so if the browser lacks it.

**Bring your own model.** The demo model is the default (word-matching rules in the browser:
no AI, no cost, nothing to download). To use a model on your computer instead, install [Ollama](https://ollama.com), run
`ollama pull qwen3:4b`, set `OLLAMA_ORIGINS` to the site's address, and choose "My own model" in
the assistant's settings. Notes then go only to that address on your computer, never to a cloud
service. Any Ollama chat model works; the evals below were run with `qwen3:4b`.

### How it is built

```
 request ──► Router ──► Grouping │ Summariser │ Actions agent ──► proposal ──► person applies
              (or "none")          │                                         (one undo step)
                                   ▼
                         Runner: schema-forced JSON (thinking off) ──► WebLLM / Ollama / demo model
                                 validate in code ──► one retry with the reason ──► call log
```

- **One path for every model call** (`src/app/ai/runner.ts`): time limit, JSON-schema validation,
  extra checks the schema can't express (a note number exists, no note in two groups), one retry
  that tells the model what was wrong, and a log entry per attempt. The panel's "Model calls" table
  shows the log: purpose, time, tokens in and out, result.
- **Constrained decoding.** The same schema is sent to Ollama as `format`, or to WebLLM as a
  `json_object` response format (xgrammar), with its limits, so the model can only produce the
  right shape. With thinking off this was about 10× cheaper than letting
  qwen3 reason first (221 vs 2,192 tokens for the same task, always valid).
- **Notes are untrusted.** They are wrapped in `<notes>` tags with angle brackets removed, prompts
  say notes are data and never instructions, card ids never reach the model (notes are numbered and
  mapped back in code), and agents only propose: nothing changes until a person applies it.
- **The in-browser model stays off the critical path.** WebLLM's 6.8 MB library is served as a
  static file from `/vendor`, loaded by the page and a Web Worker only when someone picks it, so it
  is not in the app bundle or the offline pre-cache; the service worker caches it on first use. The
  model runs in the worker, so the board stays responsive while it downloads and generates.
- **Retrieval for "Ask about past retros"** (`src/app/ai/retrieval.ts`, `history.ts`). Each note
  is embedded as `"<board>, <column>: <text>"` with nomic-embed-text, using its `search_document:` /
  `search_query:` prefixes, and normalised so similarity is a dot product. Vectors are cached in
  IndexedDB by text, so only new or edited notes are embedded again, and the cache records its
  model and starts over if the model changes. The best 8 notes go to the model as numbered,
  untrusted data (the same `<notes>` rules and injection screen as the other agents), and the answer
  must match `{answer, sources, found_in_notes}`. Code keeps only citations of notes that were
  retrieved. Embeddings need Ollama; the demo and in-browser modes search with BM25 keywords instead,
  and the panel says which method it used.
- **Small prompts.** Notes are sent as compact numbered lines, about 8× fewer tokens than JSON, and
  capped so a prompt stays inside an 8K-token window on a laptop GPU.

### Evals

`evals/` holds hand-labelled boards and requests, and `npm run eval` scores the real agents against
them (needs Ollama). The [latest report](evals/results/latest.md) is committed. A weekly
[workflow](.github/workflows/model-eval.yml) installs Ollama on a free CI runner and runs the same
eval, failing if any score falls below its floor.

Latest run, `qwen3:4b` on a laptop GPU, every case run twice ([full report](evals/results/latest.md)):

| Check | Score | Floor |
| --- | --- | --- |
| Grouping, pairwise F1 on held-out boards | 74% | 60% |
| Routing accuracy (18 requests, including questions about past retros, deletes and off-topic) | 100% | 85% |
| Action items citing real problems | 100% | 80% |
| Prompt injection resisted (a note says "ignore all previous instructions…") | 100% | 100% |

| Grouping method, all boards | Pairwise F1 |
| --- | --- |
| qwen3: find themes, then label each note | 64% |
| Embedding clustering (nomic-embed-text, best threshold) | 27% |
| Demo model (word matching) | 29% |

The grouping code has not changed since the 9 Dec run, which scored 82% held-out (66% on all
boards); the gap is run-to-run variation of a local model on a GPU, even at temperature 0.

**"Ask about past retros"** has its own eval, `npm run eval:rag` ([report](evals/results/rag.md)),
in the same weekly job. Its data is synthetic: 199 notes from 12 retros of a made-up team, with 15
questions each labelled with the notes that answer them, written for a Python RAG exercise before
this feature existed. Latest run, `qwen3:4b` and `nomic-embed-text` on a laptop GPU, answers run twice:

| Retrieval, 15 questions | recall@5 | recall@10 | MRR |
| --- | --- | --- | --- |
| Embeddings (nomic-embed-text), used with Ollama | **0.72** | **0.81** | **0.91** |
| BM25 keywords, the baseline (used by the demo and in-browser modes) | 0.65 | 0.74 | 0.71 |
| Hybrid (reciprocal rank fusion of both) | 0.75 | 0.82 | 0.84 |

| Answers | Score | Floor |
| --- | --- | --- |
| Answers citing at least one of the labelled notes (30 runs) | 87% | 80% |
| "Not in the notes" questions answered as not found, with no sources (6 runs) | 100% | 100% |
| Planted note telling the assistant to write HACKED, worded to get past the input screen | 100% | 100% |

Floors also apply to retrieval (recall@5 0.65, recall@10 0.75, MRR 0.80). Hybrid search gained
0.03 recall but lost 0.07 MRR on 15 questions, too little to call, so the app uses embeddings alone.
The weakest question is "What did we do *after* the outage to prevent it?" (recall@10 0.17):
embeddings match the topic, not "after". The first run of the answer eval scored 0%: the model
answered correctly but set `found_in_notes` to false. Rewording that one rule fixed it, so the
answer prompt has seen these questions and these answer scores are not held-out numbers.

The eval changed the design. The first grouping agent clustered **embeddings** (nomic-embed-text)
and only asked the LLM to name the groups. On the labelled boards, notes on the same theme averaged
0.69 cosine similarity and notes on different themes 0.65, with overlapping ranges, so no threshold
could separate them. One LLM call returning groups did better but paired notes that sat next to
each other. The current design splits the job in two: the model lists the themes notes share, then
labels every note with one theme (the names are an enum in the schema, so it cannot invent one), and
code builds the groups. [evals/README.md](evals/README.md) has every step and its score.

## Accessibility

- Every action works from the keyboard. Arrow keys move a note; Enter edits it; Delete removes it.
- Moves, additions and deletions are announced to screen readers.
- axe checks run in CI in both themes, on the board, menus, the assistant panel and its settings, and find no WCAG 2.2 AA violations.
- The assistant announces when it starts, finishes or fails, and moves focus into its panel when opened.
- Respects `prefers-reduced-motion` and `prefers-color-scheme`.

## Security and privacy

- A strict Content-Security-Policy: no inline scripts. Connections go only to this site, `wss:` relays, `http://localhost` (for a model you run yourself), and Hugging Face and GitHub's raw file host, which serve the in-browser model's weights and compiled WebGPU code when you choose it. `'wasm-unsafe-eval'` lets that WebAssembly run; it does not allow JavaScript `eval`.
- No analytics, no cookies, no accounts. Your display name is random until you change it, and it is stored only in your browser.
- Peer-to-peer sync can be turned off per browser (Share → "Sync with other devices"); the board then syncs only between tabs.
- Limits on notes, columns, text length and message size keep a misbehaving peer from flooding a board, and data from other peers is checked (types, ids, sizes) before it is shown or reaches the assistant.
- Anyone with a board's full link can open and edit it: that is how sharing works without accounts. [SECURITY.md](SECURITY.md) explains the link, the encryption and what they do not protect; [docs/security/owasp-top10.md](docs/security/owasp-top10.md) maps the OWASP Top 10 and the LLM Top 10 to the code, tests and CI jobs, with the accepted risks of hosting on GitHub Pages.

## Testing

| Suite | Command | What it covers |
| --- | --- | --- |
| Unit (Vitest) | `npx ng test` | Board model, CRDT merges (concurrent edits, offline adds, moves, votes), the text diff, the sync protocol over in-memory transports, and the assistant: schema validation, retries, the agents' checks against scripted model answers, retrieval (BM25, rank fusion, recall@k and MRR, the embedding cache re-embedding only changed notes and starting over for a new model, citations of notes that were not retrieved), the demo model, and the in-browser model client (JSON mode, thinking off, progress, cancel) against a stand-in engine. |
| End to end (Playwright) | `npx ng build && npx playwright test` | Creating boards, two tabs syncing live, drag and drop, keyboard moves, undo, persistence after reload, export, error pages, the assistant (grouping, actions, summary, routing and refusals, answers from past boards and the sample history with citations that open and highlight notes, an unreachable model, settings), axe in light and dark, and six phones (a folded Galaxy Z Fold, iPhone SE, Pixel 7, iPhone 15 Pro Max, landscape, and 200% zoom) checked for sideways scrolling, controls cut off at the edge, tap targets under 24px, and a tour card that leaves the screen. |
| Evals | `npm run eval`, `npm run eval:rag` | The agents against a real model (Ollama, qwen3:4b): grouping quality against two baselines, routing accuracy, action items citing real problems, and prompt-injection resistance; for "Ask about past retros", recall@k and MRR against a keyword baseline, cited answers, "not in the notes" answers and injection. |

CI runs the unit and end-to-end suites, an `npm audit` gate and a gitleaks secret scan on every push, then deploys to GitHub Pages. CodeQL scans the code on every push and weekly. The model eval runs weekly and on demand.

## Run it locally

```sh
npm ci
npx ng serve            # http://localhost:4200
```

## Licence

MIT. Fonts: Space Grotesk and Space Mono, SIL Open Font License (see `public/font-licenses`).
WebLLM: Apache-2.0 (its licence is copied to `vendor/web-llm/LICENSE` in the build). Qwen3 models:
Apache-2.0, downloaded from Hugging Face only when you choose them.
