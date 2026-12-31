# Building and publishing the itch.io HTML5 upload

itch.io hosts the game from its own CDN, in a subdirectory, at a different
origin than bashfighter.com. That needs two things the normal
`npm run build` output doesn't have:

- relative asset URLs (itch 404s on absolute `/assets/...` paths served
  from a subdirectory)
- a match-server URL that points at `wss://bashfighter.com/socket`
  instead of the page's own origin (there is no game server on itch's
  CDN)

## What produces the build

- `packages/app/portal-loader/` — the two-file itch loader (`index.html` +
  one small script) built by `npm run build:itch-loader` into
  `dist-itch-loader.zip`. On load it fetches `/portal/manifest.json` from
  `bashfighter.com` and loads the live client, so itch does not go stale
  when `PROTOCOL_VERSION` changes (see [`docs/PORTAL_BUILDS.md`](./PORTAL_BUILDS.md)).
- `packages/app/vite.config.itch.ts` — full-copy app build (same config
  as `vite.config.ts`, with `base: './'`, `outDir: 'dist-itch'`, and
  `define: { __ITCH_BUILD__: true }`) used for local verification and
  portals that need a self-contained copy.
- `packages/app/src/itch-bootstrap.ts` — loaded before `main.ts` in
  `index.html`. It is a no-op unless `__ITCH_BUILD__` is set (so it
  never affects local dev or the bashfighter.com build). When active,
  and the page is not served from bashfighter.com, it rewrites the
  page's query string to add `?server=wss://bashfighter.com/socket`
  before `main.ts` reads `location.search` — `main.ts`'s existing
  `serverUrl()` already supports that override, unchanged.
- `scripts/package-itch-zip.mjs` — zips `packages/app/dist-portal-loader/*`
  into `dist-itch-loader.zip` (or `packages/app/dist-itch/*` into
  `dist-itch.zip` for full-copy builds) at the repo root with `index.html`
  at the zip root (itch's required layout), using Python's `zipfile`
  module so we don't add an npm dependency just to zip a handful of files.

## Producing the zip

For itch.io, build the loader zip:

```
npm run build:itch-loader
```

Output: `dist-itch-loader.zip` at the repo root.

To produce a standalone full-copy zip instead (for local verification
below, or portals that require a complete copy — see
[`docs/PORTAL_BUILDS.md`](./PORTAL_BUILDS.md)):

```
npm run build:itch
```

Output: `dist-itch.zip` at the repo root.

## Uploading to itch.io

1. Go to the project's edit page: https://bashfighter.itch.io/bash-fighter/edit
2. "Kind of project" → HTML.
3. Uploads → upload `dist-itch-loader.zip`, check "This file will be
   played in the browser".
4. Embed options: viewport 1280x720 (the game's default resolution),
   "Enable fullscreen button" checked, "Automatically start on page
   load" off (bots fill the lobby, so leaving it on the start screen
   until the visitor clicks is the honest default).
5. Save, then reload the public page **logged out** and play a match to
   confirm.

## Local verification before uploading

To test the itch client configuration locally (relative asset URLs and
cross-origin socket connection) without waiting on a deployed `/portal/`
manifest, build and serve the full copy:

```
npm run build:itch
cd packages/app/dist-itch && python3 -m http.server 8099
```

(To rehearse the loader itself against a local `/portal/` origin, see
the `PORTAL_ORIGIN` workflow in [`docs/PORTAL_BUILDS.md`](./PORTAL_BUILDS.md).)

Serve that port through the browser preview tunnel (see the
`local_testing` skill) and click through to a live match against
**production** (`bashfighter.com`) — the same cross-origin path a real
itch visitor takes. Confirm no 404s in the network panel (relative
asset paths) and that the websocket connects to
`wss://bashfighter.com/socket` (not `ws://localhost:.../socket`, which
would mean the bootstrap override didn't fire).

## Known limitation

`itch-bootstrap.ts`'s override only fires when nothing has already set
a `server` query param, and only until nginx/the match server's origin
policy on bashfighter.com changes. Confirmed on 2026-09-14: neither
`deploy/nginx*.conf` nor the match server checks the WebSocket
`Origin` header, so the itch origin is accepted as-is. If that ever
changes, this build needs a matching change or it will silently fail to
connect.

## Standing rule: use the loader, not a full copy

Do not upload `dist-itch.zip` to itch.io: a full copy goes stale whenever
`PROTOCOL_VERSION` changes on the server. Always upload
`dist-itch-loader.zip` (`npm run build:itch-loader`, two files), which
fetches the live client from `bashfighter.com` on every load so itch needs
a re-upload only if the loader itself changes. Reserve `npm run build:itch`
for local verification and portals that require a complete self-contained
copy (see [`docs/PORTAL_BUILDS.md`](./PORTAL_BUILDS.md)).
