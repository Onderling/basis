# deploy/box — run any Onderling role on any VPS, self-updating from the release branch

A **box** is one machine that runs one or more *roles* (relay · pod · companion · caddy · backup, and
the feedback repo's collect/aggregate) from the `live` branch of the repos that provide them, and keeps
itself current: a timer checks the release branch every minute, rebuilds what changed, waits for
every role's health check, and rolls back when a role does not come up.

`deploy/` already holds the Dockerfiles, compose files and the runbook. The box is their runner.

## Bring a box up

Two DNS A-records by hand (`relay.<your-domain>` → the VPS), then on the VPS as root:

```bash
curl -fsSL https://raw.githubusercontent.com/Onderling/basis/live/deploy/box/install.sh | sudo bash
```

It installs Docker, makes the `onderling` user, opens 80 + 443 only, clones the repos at `live` under
`/opt/onderling/repos/`, asks for the profile, the relay hostname and a Let's Encrypt e-mail, writes
`box.conf` + `.env`, installs the timer, brings the stack up and waits for the health gate. Set
`PROFILE`, `RELAY_DOMAIN`, `ACME_EMAIL` in the environment to skip the questions; `BOX_REPO_URL` for a
private clone URL (a read-only deploy key, see the runbook).

Profiles today: **`relay`** (relay + caddy — the first box, go-live's public relay), **`platform`**
(relay + pod + companion + caddy; asks for the pod hostname too) and **`feedback-project`** (relay + pod +
caddy + the feedback repo's `feedback-collect` and `feedback-aggregate`; asks the activation and portal
hostnames and the Privatemode key; clones the feedback repo at `live` beside this one) and **`personal`**
(companion + the basis assistant on Telegram, dialing the SHARED relay — no hostname, no Caddy, no
certificate; asks the relay URL, the bot token, your chat id and the Privatemode key). `platform` and
`feedback-project` also run the `backup` role.

## One machine or two — which roles may share a box

Roles share a box freely: `ROLES` in `box.conf` is a list, and the `platform` profile is exactly relay +
pod + companion + caddy + backup on one machine. Adding a role to a running box is an edit, not an install:
add `role@repo` to `ROLES`, put its `.env` keys in place, run the updater as the box's user, the way its timer
does — `sudo -u onderling env BOX_DIR=/opt/onderling FORCE=1 bash /opt/onderling/repos/basis/deploy/box/update.sh`
(as root, git refuses the repo it does not own and the update keeps the old release) — the role is built, the
stack comes up, the health gate runs, `state.json` records it. **Two boxes on one machine is not a thing**:
a box is one directory, one compose project (`onderling`) and one timer, and a second one would collide on
all three.

Which roles SHOULD share a machine is a different question, and one pairing is wrong outside a test:
**your own always-on device (`assistant`, the `personal` profile: your companion, as docs/architecture.md defines
it) does not belong on the machine that runs the public relay.** A household bot's box (`ONDERLING_PROFILE_KIND=function`)
is the bot's node, not a companion. The relay box has 80 and 443 open to the world by design; the device holds the person's
profile keys, their contacts' keys and the content of every circle they are in, and needs no open port at
all — it only dials out. Putting the thing that holds the keys on the one machine that is exposed is the
pairing to avoid; a second small VPS is the cheap fix. (A co-located device also rebuilds the whole app image
on the relay's machine at every release that touches `apps/basis/`, which a relay-only box never does.)
Reaching the relay from a role on the same box works by its public name (`wss://<relay-domain>`, measured
2026-09-18 from inside a container: 8/8 smoke); the internal name `ws://relay:8787` also connects but is
the URL the device would then ADVERTISE on its contact card, which nobody outside can dial — use the public name.

## A household's agenda links (the `companion` role serves them, through the relay)

The `companion` role below is the companion-node app, which is being retired: serving these files becomes a role of
its own. Until then, "the companion" in this section means that role, not your always-on device.

A household bot can give each person their agenda as a link for a calendar app (`/agenda-link`, behind the admin's
`/huishouden agenda on`). The files are kept by the household's **companion**, sealed to a key only each link carries
(it holds ciphertext only); the bot puts each person's file there. The companion needs no public port: the link is
`https://<relay-domain>/feed/<companion address>/<id>.<k>.ics`, and the **relay** forwards it to the companion over the
companion's own connection and passes the answer on, holding nothing (`relay.caddy` sends that form to the relay, with
no access log). The companion will run on the household's tablet beside the bot; until it moves, the `companion` role
on the public box is a test instance, and its own older `/feed/<id>.<k>.ics` route still answers through Caddy.

The bot learns where from the companion's **contact card** (its address, and `serves`: where its links are served),
never from configuration: the person linked as the bot's admin hands it over from their app. Nothing is set on the box
beyond starting the roles (`companion@<repo>` and the assistant in `ROLES`; the role runs the companion with its agenda
files on and says its public address from `$RELAY_DOMAIN`). Step 0, from the admin's app:

1. **Link your app to the bot.** In your private chat with the bot: `/koppel`. Open the link it sends, tap "Maak de
   koppelregel", paste the line into the chat and pick the code your app shows. The bot is now a contact in your app,
   and your app's messages to it count as you — from every device of yours, not from one you revoke.
2. **Claim the companion.** Its claim line (ten minutes, then a new one) is in
   `docker compose -p onderling logs companion | grep 'Claim:' | tail -1`; paste it under My data → "Companion claimen".
3. **Give the bot the agenda files.** Under My data → "Mijn agents", at the companion: "Toegang geven", pick the bot,
   tick "agenda-bestanden plaatsen". In that one act your app hands the bot the companion's card and the companion gives
   the bot its access. Only the bot's admin can do this; a member's app is refused.
4. **Check:** `curl -s -o /dev/null -w '%{http_code}\n' https://<relay-domain>/feed/<companion address>/xxxxxxxxxxxxxxxxxxxxxx.yyyyyyyyyyyyyyyyyyyyyy.ics`
   answers `404` after a second (the route is there; nothing is served without a link, and a miss takes as long whether
   the companion is connected or not). Then in Telegram: `/huishouden agenda on`, `/agenda-link`.

Whoever holds a person's link reads that person's agenda, and the calendar service it is pasted into keeps it
readable — the bot says so when it sends the link. `/agenda-link` again makes a new link (the old one stops),
`/revoke` and `/huishouden agenda off` drop the files.

## The companion in the room (Nearby on a personal box)

`COMPANION_NEARBY` in `box.conf` turns on the companion's local-network radio: `browse` (see the room, announce
nothing), `publish` (also be found; this is what lets a phone on the same Wi-Fi see it) or `publish:<duration>`; `off`
or unset is the default. The radio is mDNS, and multicast does not cross docker's bridge network, so the updater then
composes `roles/companion.nearby.yml` over the role and the companion runs on the host's network. The companion then
has no compose network, so `relay:8787` and Caddy's `companion:8790` stop resolving: a box that also runs the relay or
Caddy (the platform box) refuses it and starts nothing. A personal box dials the shared relay and has neither. The
banner line `Nearby:` in `docker compose -p onderling logs companion` says what the radio is actually doing.

A phone that finds the companion then connects to it over plain TCP on the radio's data port, which is fixed so a
firewall can open it: `COMPANION_NEARBY_PORT` (default `45210`). The companion accepts on that port only while it
announces (a box that is only browsing opens no door) and holds at most a few inbound sockets at once. With ufw on, the
box needs two rules for the radio, both bound to the home LAN's interface (the one the default route leaves by; never
Tailscale's, never a bare port): mDNS on 5353/udp and the data port on tcp. `lib.sh nearby_firewall_rules` prints exactly
those for this box. The router's NAT keeps the internet out regardless, so the exposure is the home LAN only. The
companion's mDNS answer for its own name carries that same interface's address only (never a docker bridge's, which a
phone cannot reach); `LAN_IFACE` in `box.conf` names it when the default route is not the room, for the firewall and the
radio alike.
The installer applies them, as root, for a box installed with the radio on. The updater runs as the box user and never
touches the firewall, so a box that turns the radio on later gets its two rules by hand, once (`sudo ufw` + each printed
line).

## The box directory (`/opt/onderling`)

| file | what |
|---|---|
| `box.conf` | the profile: `REPOS="name=url#branch …"` and `ROLES="role@repo …"`; optional `COMPANION_NEARBY` and `COMPANION_NEARBY_PORT` (above) |
| `.env` | secrets + hostnames for compose (`RELAY_DOMAIN`, `POD_DOMAIN`, `ACTIVATE_HOST`, `PORTAL_HOST`, `ACME_EMAIL`, `PRIVATEMODE_API_KEY`, optional `R2_*`/push, the alert chat). **`update.sh` never writes it.** |
| `state.json` | what is RUNNING: per repo the sha + tag + when, `rolledBack`, `failedRole`, `lastGood` (the last version that passed the health gate) and `previousGood` (the one before it) — the answer to "what are testers on?" |
| `HOLD` | present ⇒ the updater does nothing. `touch HOLD` before a walk, `rm HOLD` after. |
| `box.log` | one line per event (fetches, updates, health, rollbacks) |
| `repos/<name>/` | one git checkout per repo, detached at the release sha |
| `data/` | the generated Caddyfile and the status page (`data/www/`); compose volumes hold the rest |

## The HTML face (kept simple)

`https://<relay-domain>/box/` is a **read-only status page**: profile and roles, whether `HOLD` is set,
the last update and whether it rolled back, and `state.json`. It is static HTML the updater rewrites on
every state change (`data/www/`), served by Caddy — no server code, no login, nothing secret on it.
`box.log` is not on it: the page is public and the log also takes raw command output, so the operator
reads it on the box (`tail /opt/onderling/box.log`, or under `BOX_DIR`). Anything interactive
(freeze, force an update) stays a command on the box.

## The updater (`update.sh`, every minute via `onderling-box.timer`)

1. `HOLD` present → exit.
2. Per repo: ask the remote for the release branch's sha (`git ls-remote`, one request). Same sha as
   `state.json` → nothing to do, nothing fetched. A sha this box rolled back or refused (`RESET`) is left
   alone for `RETRY_AFTER` seconds (300) after that, so a bad release is not rebuilt (or alerted) every
   minute. Otherwise: fetch it with its tags.
   *A box installed before 2026-10-05 keeps its five-minute timer until the unit is copied again:*
   `sudo cp <repo>/deploy/box/systemd/onderling-box.timer /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl restart onderling-box.timer`.
3. **A fresh export comes first.** Before the first checkout, when the assistant role is running, the updater asks it
   for an export of the household (`compose exec -T assistant node apps/basis/bin/export-now.mjs --sha <outgoing>`:
   the running assistant writes `exports/pre-update-<when>-<sha>.json` on its shelf, the last three kept beside the
   nightly ones). If that fails, the update is **held**: nothing is checked out, the log and the alert say so. An
   assistant that is not running cannot be asked: the update goes ahead only when its shelf already holds an export
   younger than a day (read from its volume without starting it); otherwise it is held too. **Only a household bot**
   (`ONDERLING_PROFILE_KIND=function`, read by name from the assistant's own environment) holds a household: a person's
   own device has none to export and is not asked — the update goes ahead and the log says so.
4. New sha → check it out (detached), `compose build` the roles of that repo **whose `<role>.paths` the
   release actually touched**, then `compose up -d`. This is what keeps a docs-only release from
   recreating the public relay container — which drops its in-memory hold-and-forward queue and
   disconnects every client (measured on the first box: the relay had been restarted by a release that
   changed only the web app).
5. If the rendered Caddyfile changed, reload Caddy in place — its config is a bind mount, so
   `compose up -d` never notices a change to it (a role added, a hostname edited) and the old config
   would keep serving.
6. Wait for every enabled role's health script (`HEALTH_TIMEOUT`, 60 s).
7. Green → the running version becomes `lastGood` (the one it replaces `previousGood`), write `state.json`. Red →
   check `lastGood` back out (the previous sha when there is none yet), restart, write `state.json` with
   `rolledBack: true` + the failing role, log it, and send one Telegram line when `BOX_ALERT_TG_TOKEN` +
   `BOX_ALERT_TG_CHAT` are set in `.env`.

**A repo that tags its releases is taken only at a tag.** When a tag is reachable from the version the box runs (this
repo tags every release on `live`), a new head that carries no tag of its own is not taken: the box logs once that it
waits for the tag, takes it at the first minute the tag is there, and so reads `RESET` from that tag. A head still
untagged after `TAG_WAIT` seconds (1800) is said again, with the alert line, and still not taken; `ALLOW_UNTAGGED=1`
takes it by hand. A repo that never tagged (a partner repo) is taken untagged, as before; the box logs that judgement
once, since a clone that lost its tags reads the same. A fetch that fails every minute (a tag moved on the remote, which
`fetch --tags` refuses) is said once with the alert line after `FETCH_FAIL_ALERT` failures in a row (30).

A release whose annotated tag has `RESET` in its FIRST line (a data reset by the no-backwards-compat rule) is refused
until the box is run with `ALLOW_RESET=1`; every tag between the running version and the new head is read, so a box
that was offline across a RESET release and a later plain one does not jump over the break. A release that adds a
`*.data-break.json` declaration the box does not have yet (the file `npm run release:check` reads) is refused as well,
whether its tag says RESET or not. `touch HOLD` before the merge and `rm HOLD` after the tag stay the release order; `npm run release:check` asks
for both when a data break is declared. **`ROLLBACK=1 update.sh`** is the way back by hand, for a release whose
health gate was green but which the household says is wrong: it returns to `previousGood` (the version before the
newest green one), which becomes `lastGood` again; the abandoned release is not taken again, a newer one is. `FORCE=1 update.sh` rebuilds without a new sha (the first
bring-up uses it). Run by hand: `sudo -u onderling BOX_DIR=/opt/onderling bash /opt/onderling/repos/basis/deploy/box/update.sh`.

## The role contract (how a repo plugs in)

A repo provides, under its own `deploy/roles/`:

| file | purpose |
|---|---|
| `<role>.yml` | a docker compose fragment; build contexts relative to the file |
| `<role>.health` | optional executable: exit 0 = healthy. Gets `COMPOSE` (the full compose command), `BOX_DIR`, `ROLE` |
| `<role>.caddy` | optional Caddy site snippet; `${VAR}` is substituted from `.env` |
| `<role>.paths` | optional: the repo paths this role's image is built from, one prefix per line. The updater rebuilds the role only when a release touched one of them. **No file = always rebuild** (the safe default). In this repo they are GENERATED from the real workspace dependency closure — `npm run box-role-paths`, checked by `npm run guards` |

The box merges the fragments of the enabled roles into one compose project (`onderling`) and renders
the Caddyfile from the snippets. This repo's roles live in `deploy/roles/` (`relay`, `caddy`, `pod`, `companion`, `assistant`, `backup`); the
feedback repo provides `feedback-collect` and `feedback-aggregate` the same way (its `deploy/roles/`),
and so can a partner's repo. The box knows a repo only by `name=url#branch` in `box.conf`.

A health script is told whether THIS update rebuilt its role (`ROLE_REBUILT=0|1`), so an expensive check
can prove a NEW build instead of re-proving a process that never stopped. Every role is still checked.

The relay's health check runs the **wire-protocol smoke** (`deploy/smoke`: register, two-party delivery,
offline hold and flush, fan-out) against the relay's own socket on every update — so a release that
breaks message delivery is rolled back rather than served. It uses the INTERNAL socket deliberately:
measured on the first box, the public `wss://` hangs from inside the container while `https://` to the
same name answers, so gating on it there would fail good releases. It runs when the relay was rebuilt;
`BOX_SMOKE=1` forces it on any update and `BOX_SMOKE=0` turns it off. The public name, its certificate and
the upgrade through Caddy are proven from OUTSIDE after a bring-up:
`node deploy/smoke/smoke.mjs wss://<relay-domain>`.

## When the assistant cannot read its keys (it stops, and says so)

The assistant (`apps/basis/bin/device-runner.mjs`) never makes a new key over one it could not read (ledger L1115). At a
start it stops, writing nothing, when:

- a key or marker in its vaults is there but will not read (a wrong passphrase, a damaged file, a storage error):
  `device-runner: a key on this box could not be read (<which>); nothing was changed. Stopping. ...`;
- `vault.json` or `chat-vault.json` is MISSING in a data folder that ran a box before: a backup put back without them.
  "Ran a box before" is `box-started` (written last at a start that came up) or, for a box that ran before that mark
  existed, a `registry/` folder that holds a row (a start writes it after both vault files). A folder with neither is a
  first start (also one that was cut short), so an interrupted first start simply goes on. **Not caught:** a data
  folder that did not mount (an empty mount point reads as a first start).

**What restarts it: the container's restart policy, and nothing else.** A failed start **backs off** and then EXITS:
1, 2, 4 … minutes, at most two hours (`box.startBackoffMs` and its window `box.startFailureWindowMs`), so a cause that
passes by itself (a slow mount, a storage hiccup) is retried without a tight loop. The retry is the container coming
back: the `assistant` role sets `restart: unless-stopped` (`deploy/roles/assistant.yml`), and any other way of running
the assistant needs a restart policy too (`unless-stopped`, `always` or `on-failure`; a systemd unit
`Restart=on-failure`). **Without one, the box stays down after its first back-off**: it waits, exits once, and nothing
tries again until a person starts it. `<data dir>/start-failures.json` counts the failed starts in the window, said in
each stop's line, and is removed when the assistant comes up.

**It holds only for a key that fails to decrypt** (that does not pass by itself): after 3 such starts
(`box.startFailuresBeforeHold`) it says `STOPPED TRYING ...` once and stays up without running. The bot's admin line in
Telegram hears it once at the third failure and once at the hold, when `TG_BOT_TOKEN` and `TG_ADMIN_UID` are set.

**The way out the lines name:** fix the data folder (the missing or damaged file back, the right mount), or start the
box over from the phrase: stop the container, move the data folder aside (keep it), and run the enrol (`--enrol`) on an
empty folder; its circles come back from the members. The enrol never counts as a failed start.

**Its own history back (same release):** the assistant mirrors its record into a sealed folder on its shelf,
`exports/history/` in the assistant's volume, which every snapshot carries. Between the enrol and the first start,
restore a snapshot (below) and copy that folder from it into the new data folder (`exports/history/`); the first start
then reads it back as a phone reads its pod: its circles, its reminder marks (so nothing is said twice), and each
thread's memory and language setting. The people's conversations with the bot are not in it (a forget is final). A
folder from another release with a data break is not read: the box sets it aside (`exports/history-other-version-…`)
and says so in its log; across a break only the household file crosses.

## Backups (role `backup`)

A restic sidecar snapshots every box volume (relay, pod, companion, assistant, feedback, caddy) plus
`state.json` to **every** target in `data/backup-targets/*.env` (one file per target — two providers
= redundancy; see `deploy/backup/targets.env.example`), daily by default (`BACKUP_INTERVAL`), then
prunes and verifies. No target files ⇒ the run says so and backs up nothing. Restore:
`docker compose --project-name onderling exec backup sh /backup/backup.sh restore <target> latest /tmp/r`.

**What a restore needs: two secrets, both kept OFF the box.** The restic password (in the target's `.env`) opens the
snapshot; the vault passphrase (`BOX_VAULT_PASSPHRASE` in `/opt/onderling/.env`) opens the sealed stores inside it. The
`.env` is not in any snapshot — the backup mounts the named volumes and `state.json` only — so a leaked snapshot alone
opens nothing. The vault passphrase also opens the history folder (`exports/history/`): it is sealed to a key the
vaults hold, as the other stores are. Keep a copy of both somewhere other than the box. What never enters a snapshot at all (`backup.sh`,
`DEVICE_ONLY`): the device runner's push store and any `vault.passphrase` a box made before still holds.

**The vault passphrase.** `install.sh` writes it into `.env` (a new box gets a fresh one; a box made before kept it as
`vault.passphrase` in the assistant's volume, and re-running `install.sh` moves it into `.env` once and deletes the
file — idempotent, the value never printed). Without it, a fresh assistant or companion refuses to boot; an existing
one boots on what it already has and warns until the move (the assistant also refuses when `.env` and a left-over file
disagree). The companion's identity vault is sealed under it; one left in the clear
by an older node is sealed in place on the first boot with the passphrase (the plaintext bytes overwritten).
`update.sh` never writes `.env`, so an existing box takes the move only by a re-run of `install.sh`.

**Before any copy of the restic repository leaves the box's operator** (a cloud target added later, a copy handed on):
every snapshot taken before this box ran the release that carries this change (the first after v0.1.75-alpha; check the
box's `state.json` for when it took it) holds the companion's identity keys in the clear, and the assistant's vault
passphrase beside its vaults, under the restic password alone. `restic forget` those snapshots and `prune` the
repository first — or rotate the companion identity instead.

## Tests

`node --test deploy/box/test/` proves the updater against a real git remote and a fake `docker`: no
change → no call; a new commit → checkout, build, up, recorded with its tag; a red health gate → rollback
to the previous sha, recorded and logged; `HOLD`; `RESET` refused; the Caddyfile rendered; `install.sh`
end to end with the system steps skipped, for the `relay`, `platform` and `feedback-project` profiles (the
last with a stand-in second repo honouring the contract). It runs inside `npm run guards`.
