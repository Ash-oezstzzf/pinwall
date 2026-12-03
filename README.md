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

## Accessibility

- Every action works from the keyboard. Arrow keys move a note; Enter edits it; Delete removes it.
- Moves, additions and deletions are announced to screen readers.
- axe checks run in CI in both themes and find no WCAG 2.2 AA violations.
- Respects `prefers-reduced-motion` and `prefers-color-scheme`.

## Security and privacy

- A strict Content-Security-Policy: no inline scripts. Connections go only to this site and `wss:` relays.
- No analytics, no cookies, no accounts. Your display name is random until you change it, and it is stored only in your browser.
- Peer-to-peer sync can be turned off per browser (Share → "Sync with other devices"); the board then syncs only between tabs.
- Limits on notes, columns, text length and message size keep a misbehaving peer from flooding a board.

## Testing

| Suite | Command | What it covers |
| --- | --- | --- |
| Unit (Vitest) | `npx ng test` | Board model, CRDT merges (concurrent edits, offline adds, moves, votes), the text diff, and the sync protocol over in-memory transports. |
| End to end (Playwright) | `npx ng build && npx playwright test` | Creating boards, two tabs syncing live, drag and drop, keyboard moves, undo, persistence after reload, export, error pages, and axe in light and dark. |

CI runs both suites on every push, then deploys to GitHub Pages.

## Run it locally

```sh
npm ci
npx ng serve            # http://localhost:4200
```

## Licence

MIT. Fonts: Space Grotesk and Space Mono, SIL Open Font License (see `public/font-licenses`).
