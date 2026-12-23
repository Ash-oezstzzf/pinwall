# Security

## Reporting a problem

Please report security problems through GitHub's private vulnerability reporting on this
repository (Security → Report a vulnerability), not in a public issue. Pinwall is a portfolio
project with no real users, so there is no support team or response-time promise.

## How access works

Pinwall has no accounts and no server. **Anyone who has a board's full link can read and edit
that board.** This is by design: sharing the link is how you invite people. There are no roles, no
read-only links, and no way to remove someone who already has the link. If a link leaks, make a
new board and copy over the notes you need.

A board link looks like `/b/<board id>#<board key>` (`src/app/core/ids.ts`):

- The **board id** (12 random base58 characters) is in the path. It names the room peers meet in.
- The **board key** (22 random base58 characters, about 128 bits, from `crypto.getRandomValues`)
  is in the URL fragment after `#`. Browsers never send the fragment to a server, so neither
  GitHub Pages nor any relay sees it. A `no-referrer` policy (`src/index.html`) keeps links out of
  `Referer` headers.

## How the encryption works

- **Finding peers.** Browsers find each other through public Nostr relays, using
  [Trystero](https://github.com/dmotz/trystero) (MIT). The board key is Trystero's room password
  (`src/app/core/sync/p2p-transport.ts`): Trystero encrypts the WebRTC handshake with a key derived
  from it before posting it, so relays see only encrypted messages. Without the key, nobody can read
  the handshake or join the board.
- **Board data** then flows browser to browser over WebRTC data channels, which are always encrypted
  (DTLS). It never passes through the relays or this site's host.
- **Tabs of one browser** sync through a `BroadcastChannel`, which never leaves the browser.
- **Peer-to-peer sync can be switched off** per browser (Share → "Sync with other devices"); the
  board then syncs only between tabs.

What this does not protect:

- **On your device, boards are stored unencrypted** in IndexedDB, and the list of recent boards,
  with their keys, is kept in `localStorage`. Anyone with access to your browser profile can read
  them. Clearing the site's data removes them.
- **Relays see metadata**: that a room is in use, when, and from which IP address. WebRTC also shows
  each peer's IP address to the other peers on the board.
- **People on the board can change it.** A peer running modified code can do anything the board
  allows, including deleting notes. Undo takes back only your own edits.

## Data from other peers is untrusted

Any peer can send anything, so Pinwall checks what it receives:

- Sync messages over 2 MB, empty messages and messages that fail to decode are dropped, and the
  board keeps working (`src/app/core/sync/peer-sync.ts`).
- The board model checks every value it reads (`src/app/core/board-model.ts`):
  - wrong types are skipped;
  - column and note ids that this app would not make (anything but short base58) are ignored;
  - titles, names and note text are clipped, and the note editor shows the same clipped text;
  - a board shows at most 8 columns and 400 notes, and every peer keeps the same, oldest notes.
- Presence (names, colours, which note someone is editing) is checked the same way
  (`src/app/core/board-session.ts`).
- Notes are rendered as text by Angular. The app uses no `innerHTML` and no `bypassSecurityTrust*`.
- The assistant only ever sees this checked view of a board, never raw sync data.

Tests: "data written by a peer that does not run this code" in `src/app/core/board-model.spec.ts`,
and "survives truncated, oversized and junk sync messages" in `src/app/core/sync/peer-sync.spec.ts`.

## The AI assistant

Notes are untrusted input to the model. The assistant wraps them as data with a rule never to
follow instructions inside them, holds back notes that look like instructions, shows the model
numbered notes rather than real ids, checks every answer against a schema and in code, and only
proposes changes: nothing changes on the board until a person applies it. The model runs on your
own device (in the browser or through Ollama on `localhost`), or the built-in demo model runs with
no model at all. Details in [docs/security/owasp-top10.md](docs/security/owasp-top10.md#llm-safeguards).

## Browser protections and their limits

The site is served by GitHub Pages, which cannot send custom HTTP headers, so the
Content-Security-Policy is a `<meta>` tag in `src/index.html`. Some protections cannot be set that
way. They are accepted risks, listed in
[docs/security/owasp-top10.md](docs/security/owasp-top10.md#accepted-risks).
