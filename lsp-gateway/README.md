# LSP gateway

Gives the website's code editor autocomplete, diagnostics, hover, signature
help, and go-to-definition, and hosts collaborative rooms' shared documents
(see [Collaborative rooms](#collaborative-rooms)). Each browser WebSocket gets its own language
server process and scratch workspace; the gateway relays LSP messages between
them.

```
browser (Monaco) ──ws──▶ gateway ──stdio──▶ jdtls / pyright / clangd /
                  JSON per frame      typescript-language-server /
                                      rust-analyzer / csharp-ls
                                      (Content-Length framing)
```

The website works without it: if the gateway is unset or unreachable, the
editor falls back to syntax highlighting and shows a toast.

## Deploy

```sh
./deploy.sh   # builds, restarts, waits for /health, rolls back on failure
```

It reads settings from `lsp-gateway/.env` (git-ignored) and generates
`LSP_GATEWAY_SECRET` there on first run. Run `./deploy.sh --help` for options;
set `DOCKER_HOST=ssh://user@host` to deploy to a remote machine. The
equivalent manual steps:

```sh
docker build -t lsp-gateway .
docker run -d --name lsp-gateway --restart unless-stopped \
  -p 3100:3100 \
  --memory 6g \
  -e LSP_GATEWAY_SECRET='<same value as the website>' \
  -e ALLOWED_ORIGINS='https://your-site.example' \
  lsp-gateway
```

Put it behind a TLS-terminating proxy so browsers can reach it as `wss://`
(pages served over https can't open plain `ws://` connections), and make sure
the proxy forwards WebSocket upgrades.

Then set on the **website**:

```sh
LSP_GATEWAY_URL=wss://lsp.your-site.example
LSP_GATEWAY_SECRET=<same value as the gateway>   # 32+ characters
```

Generate a secret with `openssl rand -base64 48`.

## Configuration

| Variable                        | Default              | Meaning                                                                   |
| ------------------------------- | -------------------- | ------------------------------------------------------------------------- |
| `LSP_GATEWAY_SECRET`            | required             | Shared with the website; verifies connection tokens                       |
| `ALLOWED_ORIGINS`               | _(any)_              | Comma-separated browser origins; **set in production**                    |
| `PORT`                          | `3100`               |                                                                           |
| `MAX_SESSIONS`                  | `20`                 | Total concurrent language servers                                         |
| `MAX_SESSIONS_PER_USER`         | `2`                  |                                                                           |
| `IDLE_TIMEOUT_MINUTES`          | `15`                 | Close sessions with no editor activity                                    |
| `WORKSPACE_ROOT`                | `/tmp/lsp-sessions`  | Per-session scratch directories (deleted on disconnect)                   |
| `LSP_COMMAND_<ID>`              | see `src/servers.ts` | Override a server's command (`{project}`, `{session}` placeholders)       |
| `SESSION_UID_BASE`              | `20000` in the image | First user ID for sessions' servers; needs root (see Security model)      |
| `WEBSITE_URL`                   | _(unset)_            | The website, e.g. `https://uil.example.com`; turns on collaborative rooms |
| `MAX_ROOMS`                     | `100`                | Live collaborative rooms                                                  |
| `MAX_ROOM_CONNECTIONS_PER_USER` | `4`                  | Room connections (tabs) per user, across rooms                            |
| `COLLAB_SNAPSHOT_DELAY_MS`      | `10000`              | Save a room's snapshot this long after its last edit...                   |
| `COLLAB_SNAPSHOT_MAX_DELAY_MS`  | `60000`              | ...but at least this often while edits continue                           |
| `COLLAB_HOST_GRACE_MS`          | `20000`              | How long a room's host may be gone before someone else takes over         |

**Sizing:** approximate peak memory per session:

| Server                     | Languages              | Memory  |
| -------------------------- | ---------------------- | ------- |
| jdtls                      | Java                   | ~500 MB |
| rust-analyzer              | Rust                   | ~500 MB |
| typescript-language-server | JavaScript, TypeScript | ~300 MB |
| csharp-ls                  | C#                     | ~150 MB |
| pyright                    | Python                 | ~100 MB |
| clangd                     | C, C++                 | ~50 MB  |

jdtls's heap is capped at 512 MB. Set `MAX_SESSIONS` and the container memory limit together. The image is about
3.5 GB, mostly the .NET SDK, the Rust toolchain and the JDK.

## Collaborative rooms

With `WEBSITE_URL` set, `/collab/<roomId>?token=` hosts a room's shared
document. Browsers connect with y-websocket's `WebsocketProvider`; the
website mints the token (`collab.getConnection`) with the room's id, the
user's name and the room's size limit. While anyone is connected the
document lives in memory (`src/collab.ts`):

- **Saved state:** loaded from the website on the first connection, and
  saved back 10 s after the last edit, when the room empties, and on
  shutdown. Browsers keep their own copies too, so nothing is lost if the
  gateway restarts.
- **Presence and host:** the gateway reports who's connected, and hands host
  control to a random member when the host has been gone for 20 s (back to
  the room's creator as soon as they return). The current host is in the
  gateway's own awareness state, `{ gateway: true, host }`.
- **Names** on cursors come from the token, not the browser.
- **Website calls** go to `POST <WEBSITE_URL>/api/collab/events`, and the
  website calls `POST /internal/collab/<roomId>/kick` to disconnect people
  it removed. Both are signed with `LSP_GATEWAY_SECRET` (`src/signature.ts`).

| Close code | Meaning                                                  |
| ---------- | -------------------------------------------------------- |
| 4003       | Removed from the room, or left it in another tab         |
| 4004       | The room was deleted                                     |
| 4005       | The room is full                                         |
| 4006       | Too many rooms open for this user                        |
| 1012       | The gateway is restarting; reconnect                     |
| 1013       | Couldn't load the room right now; reconnect with backoff |

## Security model

- The website mints a 60-second HMAC token (`src/lib/lsp/token.ts`) for a
  signed-in user and one server; the gateway rejects anything else.
- WebSockets aren't covered by CORS, so `ALLOWED_ORIGINS` is what stops other
  sites from using a leaked token.
- Per-user and global session caps, plus idle timeouts, bound how many
  processes one person can start.
- Browser messages aren't passed through. `src/messages.ts` rebuilds the few
  the editor sends and refuses the rest, because startup options, settings and
  commands can make a language server run programs. The gateway answers the
  servers' own requests.
- Each session's server runs as its own unprivileged user (`src/isolation.ts`),
  with a short list of environment variables. It can't read the gateway's
  secret or other sessions' files, and the installed tools are read-only. The
  gateway itself runs as root to do this. Without `SESSION_UID_BASE` (outside
  the image) servers share the gateway's user, so only do that locally.
- Files are only written by base name inside the session directory, without
  following links.
- Room membership is checked by the website when it mints a token; removing
  someone also closes their open connections.
- Language servers can still read world-readable files in the container and
  use its network. Don't mount secrets into it, and don't put it on a network
  with services that trust their neighbors.

## Adding a language server

1. Install it in the `Dockerfile`.
2. Add its command, and any project files it needs, to `src/servers.ts`. Pin
   project files to the judge's language version where the server allows it.
   If the server needs `initializationOptions` or answers to
   `workspace/configuration`, add them there too, because the browser
   answers configuration requests with null.
3. Add its ID to `LSP_SERVER_IDS` and its language family to `LSP_TARGETS` in
   the website's `src/lib/lsp/servers.ts`.
4. If the editor will send new LSP methods, allow them in `src/messages.ts`.

## Develop

```sh
bun install
bun test          # includes an end-to-end test with a fake language server
bun run typecheck
LSP_GATEWAY_SECRET=$(openssl rand -base64 48) bun run dev
```
