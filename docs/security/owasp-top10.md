# Pinwall and the OWASP Top 10

Each category of the [OWASP Top 10:2025](https://owasp.org/Top10/2025/) mapped to what Pinwall
does about it, with the code, config, test or CI job that backs it. The 2021 numbers are given too,
since many checklists still use them. Checked on 23 Dec 2026.

Pinwall is a static site with no server, no accounts and no database: boards live in each browser
and sync peer to peer. Several categories therefore apply in a different form, or not at all, and
this says so instead of claiming a control that does not exist. It is a portfolio project with no
real users.

## Summary

| Category                                   | Status                                                             | Main evidence                             |
| ------------------------------------------ | ------------------------------------------------------------------ | ----------------------------------------- |
| A01 Broken Access Control                  | By design: the link is the access                                  | `SECURITY.md`, `src/app/core/ids.ts`      |
| A02 Security Misconfiguration              | CSP as a meta tag; two headers impossible on GitHub Pages          | `src/index.html`, `e2e/security.spec.ts`  |
| A03 Software Supply Chain Failures         | Lockfile, audit gate, pinned actions, Dependabot, CodeQL, gitleaks | `.github/workflows/`                      |
| A04 Cryptographic Failures                 | Web Crypto ids, fragment key, encrypted handshake, DTLS            | `src/app/core/ids.ts`, `p2p-transport.ts` |
| A05 Injection                              | No HTML injection paths; prompt injection handled separately       | Angular text binding, `board-text.ts`     |
| A06 Insecure Design                        | Peers untrusted, limits on everything, agents only propose         | `board-model.ts`, `peer-sync.ts`          |
| A07 Authentication Failures                | Not applicable: no accounts or passwords                           | —                                         |
| A08 Software or Data Integrity Failures    | Peer data checked before use; no CDN scripts                       | `board-model.ts`, unit tests              |
| A09 Security Logging and Alerting Failures | Mostly not applicable: no server to log on                         | Model call log, CI alerts                 |
| A10 Mishandling of Exceptional Conditions  | Bad messages dropped, model failures recovered                     | `peer-sync.ts`, `runner.ts`               |

## A01 Broken Access Control (2021: A01)

- **Anyone with a board's full link can read and edit it.** This is the sharing model, not a bug,
  and `SECURITY.md` says so plainly, along with what it means: no roles, no read-only links, no
  removing someone.
- The board key (about 128 bits) sits in the URL fragment, which browsers never send to a server,
  and is the password for the peer-to-peer room. Without it a peer cannot join.
- Board ids and keys from the URL are checked for exact length and alphabet before use
  (`isBoardId`, `isBoardKey` in `src/app/core/ids.ts`).
- Hidden-notes mode hides other people's notes in the view and in the Markdown export. It is a
  courtesy for retros, not access control: the data is on every peer's device. Tests: "reveal mode"
  in `src/app/core/board-model.spec.ts`.

## A02 Security Misconfiguration (2021: A05)

- A strict Content-Security-Policy as a `<meta>` tag in `src/index.html`: `default-src 'self'`,
  `script-src 'self' 'wasm-unsafe-eval'` (no inline scripts, no `eval`), `object-src 'none'`,
  `base-uri 'self'`, `form-action 'none'`, `worker-src 'self'`, and a `no-referrer` policy.
- `e2e/security.spec.ts` runs the board and the assistant, and registers the service worker, while
  listening for CSP violations, and fails on any. It also checks that an injected inline script is
  blocked. A live check on 23 Dec with two separate browsers syncing over the public relays showed
  no violations either.
- Two directives stay broader than ideal, on purpose (see [accepted risks](#accepted-risks)):
  `connect-src wss:` and `style-src 'unsafe-inline'`.
- Production builds have no source maps and no debug endpoints; there is no server to misconfigure.

## A03 Software Supply Chain Failures (2021: A06 and part of A08)

- `npm ci` from a committed `package-lock.json` in every CI run.
- `npm audit --omit=dev --audit-level=high` fails the deploy job on a high or critical advisory in a
  shipped dependency (`.github/workflows/deploy.yml`). 0 vulnerabilities on 23 Dec.
- Every GitHub Action is pinned to a full commit SHA, and workflows default to
  `permissions: contents: read`.
- Dependabot opens update pull requests; they go through the same tests before merging.
- CodeQL scans the TypeScript and the workflows with the `security-extended` queries on every push,
  every pull request and weekly (`.github/workflows/codeql.yml`).
- gitleaks (MIT), a pinned release checked against its SHA-256, scans the whole git history for
  secrets, and the deploy waits for it (`secrets` job in `deploy.yml`, rules in `.gitleaks.toml`).
- All dependencies are open source. The in-browser model's weights come from Hugging Face only when
  a user picks that mode.

## A04 Cryptographic Failures (2021: A02)

- Ids and keys come from `crypto.getRandomValues`, with rejection sampling so the alphabet carries no
  bias (`randomId` in `src/app/core/ids.ts`).
- The handshake through the relays is encrypted with AES-GCM under a key derived from the board key
  (Trystero, set up in `src/app/core/sync/p2p-transport.ts`). Board data travels over WebRTC, which
  is always encrypted with DTLS.
- The site is served only over HTTPS by GitHub Pages.
- Known gap: boards are stored unencrypted on the device (IndexedDB), as `SECURITY.md` explains.

## A05 Injection (2021: A03)

- No SQL, no shell, no server. HTML injection is the browser risk: notes, titles and names are
  rendered by Angular's text binding, which escapes them. The codebase has no `innerHTML` and no
  `bypassSecurityTrust*`, and the CSP blocks inline scripts even if something slipped through.
- Markdown export writes plain text to a file; nothing renders it as HTML.
- Prompt injection, the injection risk that does apply here, is covered under
  [LLM safeguards](#llm-safeguards).

## A06 Insecure Design (2021: A04)

- **Threat model:** other peers on a board are not trusted to send well-formed data, the relays are
  not trusted with content, and notes are not trusted as instructions to the model.
- **Limits everywhere:** 2 MB per sync message, 600 characters per note when typed, 80 per title,
  8 columns and 400 notes per board, 30 characters per display name, and a timer of at most an hour.
  A peer that ignores the limits cannot push more onto anyone's screen or into the assistant
  (A08 below).
- **Agents only propose.** The assistant never edits the board; a person reviews and applies, and
  applying is one undo step.
- Peer-to-peer sync can be switched off per browser.

## A07 Authentication Failures (2021: A07)

Not applicable. Pinwall has no accounts, passwords, sessions or tokens. The display name is a label
chosen by each person and stored only in their browser; it proves nothing about who they are.

## A08 Software or Data Integrity Failures (2021: A08)

- **Peer data is checked before it renders or reaches the assistant.** The board model reads the
  shared Yjs document defensively (`src/app/core/board-model.ts`): wrong types are skipped, ids that
  are not short base58 are ignored, text is clipped (`MAX_SHOWN_TEXT`, also used by the note
  editor), and only the first 8 columns and the 400 oldest notes are shown, the same ones on every
  peer. Presence is checked the same way (`src/app/core/board-session.ts`).
- **Malformed sync messages** (empty, over 2 MB, truncated or random bytes, bad awareness data) are
  dropped without breaking the board, and later valid updates still apply
  (`src/app/core/sync/peer-sync.ts`).
- Tests: "data written by a peer that does not run this code" (wrong shapes and ids, oversized text,
  flooding past the limits, and that two peers agree on what is shown) in
  `src/app/core/board-model.spec.ts`; "drops malformed messages" and "survives truncated, oversized
  and junk sync messages, then keeps syncing" in `src/app/core/sync/peer-sync.spec.ts`.
- All scripts are served from the site itself, built in CI from the repository; no CDN scripts.
  The Angular service worker checks file hashes from its manifest before caching an update.

## A09 Security Logging and Alerting Failures (2021: A09)

Mostly not applicable: there is no server to log requests or detect attacks, and collecting logs
from users' browsers would go against the no-tracking design. What exists:

- The assistant keeps a log of its last 50 model calls (what it was for, model, time taken, token counts, attempt, error) that the user
  can open ("what happened").
- CI alerts by failing: the audit gate, gitleaks, CodeQL findings under Security → Code scanning, and
  Dependabot alerts.

## A10 Mishandling of Exceptional Conditions (new in 2025)

- A message that fails to decode is caught and dropped; the board keeps working
  (`PeerSync.receive`).
- Unreachable relays show as "No relay": edits are kept locally and sync later.
- Model calls have a 3-minute time limit, schema validation with one retry, and clear errors; the
  in-browser model recovers from a lost GPU (`src/app/ai/runner.ts`, `browser-client.ts`).
- The app reloads once if a deploy removed a lazily loaded file (`src/app/core/stale-chunk.ts`).

## LLM safeguards

Mapped to the [OWASP Top 10 for LLM Applications 2025](https://genai.owasp.org/llm-top-10/).

| Risk                                   | What Pinwall does                                                                                                                                        | Evidence                                                                                                            |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| LLM01 Prompt injection                 | Notes go inside `<notes>` tags with angle brackets removed, under a rule that they are data; notes that read like instructions are held back and counted | `src/app/ai/board-text.ts`; tests in `ai.spec.ts`; injection cases in `evals/` (100% resisted in the measured runs) |
| LLM02 Sensitive information disclosure | The model runs on the user's own device (in the browser or Ollama on localhost) or not at all (demo); notes never go to a third-party API                | `src/app/ai/ai-settings.service.ts`, CSP `connect-src`                                                              |
| LLM05 Improper output handling         | Answers must match a JSON schema and pass checks in code; cited notes that were not given to the model are dropped; output is shown as text              | `src/app/ai/runner.ts`, `agents.ts`; tests in `ai.spec.ts`, `history.spec.ts`                                       |
| LLM06 Excessive agency                 | Agents only propose; a person applies, as one undo step; the router refuses destructive requests                                                         | `src/app/ai/assistant-panel.ts`; routing evals                                                                      |
| LLM08 Vector and embedding weaknesses  | Embeddings are made locally and cached only on the device; retrieved notes are screened like any other notes                                             | `src/app/ai/retrieval.ts`, `agents.ts`                                                                              |
| LLM10 Unbounded consumption            | Answers have length limits, at most 8 notes go to the model per question, calls time out after 3 minutes                                                 | `agents.ts`, `runner.ts`                                                                                            |

The model sees notes numbered `n1`, `n2` and so on, never the board's real ids, so an answer cannot
point at a note it was not shown.

## Accepted risks

These are known and left as they are, for the reasons given.

| Risk                                                        | Why it stays                                                                                                                                                                                                                                                        | What would fix it                                                                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| No `frame-ancestors`: the site can be framed (clickjacking) | `frame-ancestors` is ignored in a `<meta>` CSP, and GitHub Pages cannot send headers. Impact is low: there is no account to take over, and a tricked click on the board can be taken back with undo                                                                 | A free host that sends custom headers, such as Cloudflare Pages or Netlify's free plan, with `Content-Security-Policy: frame-ancestors 'none'` |
| No `X-Content-Type-Options: nosniff`                        | A header only; GitHub Pages does not let a site set it                                                                                                                                                                                                              | The same move to a host with custom headers                                                                                                    |
| `connect-src wss:` allows any WebSocket host                | Peers meet through public Nostr relays picked by Trystero from its own list of about 30, which changes with library updates and is not set in Pinwall's config. Pinning a list would break sync whenever those relays go down. Relays only see encrypted handshakes | Run Pinwall's own relays, or pin a list in the Trystero config and narrow `connect-src` to it, accepting the upkeep                            |
| `connect-src http://localhost:* http://127.0.0.1:*`         | The Ollama address is a user setting, so any local port is allowed. It is limited to the user's own computer                                                                                                                                                        | Fix the port at 11434, at the cost of the setting                                                                                              |
| `style-src 'unsafe-inline'`                                 | Angular adds component styles as `<style>` elements at run time (7 on a board page). Allowing them without `'unsafe-inline'` needs a nonce per page load, which a static host cannot generate. Inline styles cannot run script, and `script-src` stays strict       | Server-side rendering on a host that sets a nonce per request                                                                                  |
| Boards stored unencrypted on the device                     | Encrypting at rest would need a key the device also stores, so it would not protect against someone with access to the browser profile                                                                                                                              | —                                                                                                                                              |
| Anyone with the link can edit                               | It is how sharing works without accounts                                                                                                                                                                                                                            | Accounts and roles, which would need a server                                                                                                  |
