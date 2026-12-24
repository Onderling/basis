# deploy/web — publish a web app to any web server, from your own machine

Basis, and every web app derived from it, is a Vite app: `npm run build` turns the source into an
`index.html` plus an `assets` folder, and that folder runs on **any web server** that speaks HTTPS —
shared hosting, a VPS, the box. Nothing on the server runs; the browser does the work and talks to the
relay over `wss://`. The one thing a server cannot do is the build, so the build happens here, on the
machine that publishes, and only the result travels. No GitHub in the path.

```
npm run publish:web -- basis --target transip     # build · stamp · upload with a swap · verify
npm run publish:web -- basis --zip                # build · stamp · one archive to upload by hand
npm run publish:web -- basis --dry-run --target transip   # build · stamp · say what would happen
```

What a publish does:

1. **Build** `apps/basis` with the release stamp baked in (`VITE_APP_VERSION` = the nearest git tag, or
   the short sha, `-dirty` when the tree has uncommitted changes) and write `dist/version.json`.
2. **Upload with a swap**: the folder goes up *beside* the live one (`<path>.new`), then is renamed into
   place, so visitors never see a half-uploaded site. Three ways, chosen by the target's `WEB_MODE`:
   `rsync` (a host with SSH), `sftp` (any SFTP-only web host — one batch, no shell needed), `local` (a
   directory on this machine — what the box's web role uses).
3. **Verify**: fetch `WEB_URL/version.json` back and refuse to say "done" unless it reports the tag just
   built. The exit code is the truth.

## Targets

A target is a small env file **outside git**: `deploy/web/targets/<name>.env` (gitignored; copy
`example.env`). It names the host, user, port, path and the public URL. It holds **no password**: the
SSH/SFTP key is your own, in `ssh-agent`.

A target may also carry **`VITE_` keys**, which are passed to the build. That is where a DEPLOYMENT's
defaults live — the repo deliberately holds none. The one that matters today is
`VITE_CIRCLE_RELAY_URL`: the relay a hosted build should use out of the box, so someone opening the
page is on a working transport without touching a setting (they can still change it in the app). The
second is `VITE_SEEDED_CONTACT_CARD`: the contact the build ships with — the maker's own card, printed with
`/share-my-contact` on any device of that account — so a fresh install has someone to write to (the
alpha's feedback path). It must be a PERSON's card: a household bot's card (a function profile) lands in the bot's inbox,
which has no screen anyone reads. The third pair is `VITE_HOST_RETURN_TO` / `VITE_HOST_RETURN_LABEL`: the site the
build belongs to, which gets one line at the top of the page linking back to it; without them there is no
line. All are in `example.env`. Publishing to a second host is a second file.

A target's `WEB_URL` is the app's **own origin**: a host with nothing else on it, `WEB_BASE` left at `/`. An app under
a path of the site (`WEB_BASE=/basis/`) shares the site's origin, and with it its storage: any site script reaches the
app's account and key door. Why and how to check: `deploy/DEPLOY-RUNBOOK.md`, "The web app is served from its own
origin".

## A derived app

`npm run publish:web -- <app> --target <name>` for any `apps/<app>` with a `build` script. Same swap,
same stamp, same verify.

## Tests

`node --test deploy/web/test/` — target parsing, the stamp, a build of a tiny stand-in app with the
stamp baked in, the local swap upload replacing (not merging) the old folder, the sftp batch, and
verify against a server that first serves a stale version. Runs inside `npm run guards`.
