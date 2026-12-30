#!/usr/bin/env bash
# deploy/box/install.sh — one shot on a fresh Debian/Ubuntu machine: Docker, the box user, the repos at
# their release branch, the firewall (SSH, Tailscale when present, 80 + 443 only for a box that serves the web),
# the systemd timer, and the profile questions.
# Every step here is a step of deploy/DEPLOY-RUNBOOK.md Path B; the runbook stays the explanation.
#
#   curl -fsSL https://raw.githubusercontent.com/Onderling/basis/live/deploy/box/install.sh | sudo bash
#   # or, from a checkout:  sudo deploy/box/install.sh
#
# Non-interactive: set PROFILE, RELAY_DOMAIN, ACME_EMAIL (and BOX_REPO_URL for a private repo) in the
# environment and the questions are skipped. Idempotent: re-running keeps box.conf/.env and refreshes
# the rest.

set -euo pipefail
BOX_DIR="${BOX_DIR:-/opt/onderling}"
BOX_USER="${BOX_USER:-onderling}"
BOX_REPO_URL="${BOX_REPO_URL:-https://github.com/Onderling/basis.git}"
BOX_BRANCH="${BOX_BRANCH:-live}"
FEEDBACK_REPO_URL="${FEEDBACK_REPO_URL:-https://github.com/Onderling/feedback.git}"
SKIP_SYSTEM="${SKIP_SYSTEM:-0}"     # 1 = no apt/docker/user/firewall (tests, or a box you prepared yourself)

# The firewall rules for a box's roles, one `ufw` argument list per line.
#   firewall_rules "<roles>" <tailscale:0|1>
# SSH by port number: the "OpenSSH" ufw profile exists only with the openssh-server package, and a machine reached
# over Tailscale SSH may have none (the install stopped there on the household tablet, 2026-09-28). Tailscale's own
# interface stays open, so enabling the firewall cannot cut the way in. 80 + 443 only where a web server runs.
firewall_rules() {
  echo "allow 22/tcp"
  [ "${2:-0}" = 1 ] && echo "allow in on tailscale0"
  case " $1 " in *" caddy@"*) echo "allow 80/tcp"; echo "allow 443/tcp" ;; esac
  return 0
}

ask() {   # ask VAR "question" [default]
  local var="$1" q="$2" def="${3:-}"
  if [ -n "${!var:-}" ]; then return; fi
  # `curl … | bash` makes stdin the pipe, so ask on /dev/tty; only when there is no tty at all (a CI job)
  # is an unanswered question fatal — then the answer must come from the environment.
  if [ ! -r /dev/tty ] || [ ! -w /dev/tty ]; then
    [ -n "$def" ] && { printf -v "$var" '%s' "$def"; return; }
    echo "set $var in the environment (no terminal to ask)"; exit 2
  fi
  read -r -p "$q${def:+ [$def]}: " ans </dev/tty || ans=""
  printf -v "$var" '%s' "${ans:-$def}"
}

# ── 1. profile questions (before anything is installed, so a typo costs nothing) ──
ask PROFILE "Profile (relay | platform | feedback-project | personal)" relay
case "$PROFILE" in
  relay)            ROLES="caddy@basis relay@basis"; REPOS="basis=$BOX_REPO_URL#$BOX_BRANCH" ;;
  platform)         ROLES="caddy@basis relay@basis pod@basis companion@basis backup@basis"; REPOS="basis=$BOX_REPO_URL#$BOX_BRANCH" ;;
  # personal: the assistant only, for now — the companion's image cannot start (its core copy misses a dependency)
  personal)         ROLES="assistant@basis"; REPOS="basis=$BOX_REPO_URL#$BOX_BRANCH" ;;
  feedback-project) ROLES="caddy@basis relay@basis pod@basis backup@basis feedback-collect@feedback feedback-aggregate@feedback"; REPOS="basis=$BOX_REPO_URL#$BOX_BRANCH feedback=$FEEDBACK_REPO_URL#$BOX_BRANCH" ;;
  *) echo "profile '$PROFILE' is not built yet — only 'relay' is (plans/PLAN-vps-runner.md §6)"; exit 2 ;;
esac
if [ "$PROFILE" = personal ]; then
  ask COMPANION_RELAY_URL "The shared relay to dial (wss://<relay-domain>)"
  ask TG_BOT_TOKEN "Telegram bot token for your assistant"
  ask TG_ALLOWED_CHAT_IDS "Your Telegram chat id(s), comma-separated (empty = open door)" ""
  ask PRIVATEMODE_API_KEY "Privatemode API key (the assistant's confidential LLM route)"
  # whether direct messages land on this box rather than on the phone (you can move it later in the app's My data)
  ask PRIMARY_ANSWER "Should this box be your main contact address, where direct messages land? (yes/no)" yes
  RELAY_DOMAIN=""; ACME_EMAIL=""
else
  ask RELAY_DOMAIN "Relay hostname (DNS A-record must point here)"
fi
case "${PRIMARY_ANSWER:-no}" in y|Y|yes|Yes|YES|j|J|ja|Ja|JA) ONDERLING_PRIMARY_DEVICE_FLAG=1 ;; *) ONDERLING_PRIMARY_DEVICE_FLAG=0 ;; esac
COMPANION_RELAY_URL="${COMPANION_RELAY_URL:-}"; TG_BOT_TOKEN="${TG_BOT_TOKEN:-}"; TG_ALLOWED_CHAT_IDS="${TG_ALLOWED_CHAT_IDS:-}"
case "$PROFILE" in platform|feedback-project) ask POD_DOMAIN "Pod hostname (DNS A-record must point here)" ;; esac
case "$PROFILE" in feedback-project)
  ask ACTIVATE_HOST "Activation hostname (participants redeem their code here)"
  ask PORTAL_HOST "Portal hostname (the project leads' GUI)"
  ask PRIVATEMODE_API_KEY "Privatemode API key (the bots' confidential LLM route)" ;;
esac
POD_DOMAIN="${POD_DOMAIN:-}"; ACTIVATE_HOST="${ACTIVATE_HOST:-}"; PORTAL_HOST="${PORTAL_HOST:-}"; PRIVATEMODE_API_KEY="${PRIVATEMODE_API_KEY:-}"
[ "$PROFILE" = personal ] || ask ACME_EMAIL "E-mail for Let's Encrypt"
BOX_ALERT_TG_TOKEN="${BOX_ALERT_TG_TOKEN:-}"; BOX_ALERT_TG_CHAT="${BOX_ALERT_TG_CHAT:-}"

# ── 2. system: docker, user, firewall ──
if [ "$SKIP_SYSTEM" != 1 ]; then
  [ "$(id -u)" = 0 ] || { echo "run as root (sudo)"; exit 2; }
  if ! command -v docker >/dev/null; then
    apt-get update -q
    apt-get install -y -q ca-certificates curl git
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/$(. /etc/os-release && echo "$ID")/gpg -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$(. /etc/os-release && echo "$ID") $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
    apt-get update -q
    apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  id "$BOX_USER" >/dev/null 2>&1 || useradd -r -m -d "$BOX_DIR" -s /bin/bash -G docker "$BOX_USER"
  if command -v ufw >/dev/null; then
    ts=0; ip link show tailscale0 >/dev/null 2>&1 && ts=1
    while read -r rule; do
      # shellcheck disable=SC2086
      ufw $rule >/dev/null
    done < <(firewall_rules "$ROLES" "$ts")
    ufw --force enable >/dev/null
  fi
fi

# ── 3. the box directory, conf, env ──
mkdir -p "$BOX_DIR/repos" "$BOX_DIR/data/caddy" "$BOX_DIR/data/www" "$BOX_DIR/data/backup-targets"
if [ ! -f "$BOX_DIR/box.conf" ]; then
  cat > "$BOX_DIR/box.conf" <<EOF
# the box profile — which repos (name=url#release-branch) and which roles (role@repo)
PROFILE=$PROFILE
REPOS="$REPOS"
ROLES="$ROLES"
EOF
fi
if [ ! -f "$BOX_DIR/.env" ]; then
  cat > "$BOX_DIR/.env" <<EOF
# secrets + hostnames for docker compose. update.sh never writes this file.
BOX_DIR=$BOX_DIR
RELAY_DOMAIN=$RELAY_DOMAIN
POD_DOMAIN=$POD_DOMAIN
ACME_EMAIL=$ACME_EMAIL
# pod: ACP only (docs/decisions.md, 2026-08-27); set before first boot, never changed after (runbook B6)
CSS_CONFIG=@css:config/file-acp.json
# companion: the relay it dials (empty = this box's own relay); its owner CLAIMS it with the code in its log
COMPANION_RELAY_URL=$COMPANION_RELAY_URL
# personal: the assistant's Telegram bot + who may talk to it
TG_BOT_TOKEN=$TG_BOT_TOKEN
TG_ALLOWED_CHAT_IDS=$TG_ALLOWED_CHAT_IDS
# personal: this box is the person's PRIMARY contact address (1 = direct messages land here, not on the phone; the phone gets them
# by the carry). Asked at install; claimed at start only while no other device holds it, so a move in the app stays.
ONDERLING_PRIMARY_DEVICE=$ONDERLING_PRIMARY_DEVICE_FLAG
# backups (role backup): interval in seconds; targets in data/backup-targets/*.env
BACKUP_INTERVAL=86400
# feedback-project: hostnames, the bots' Privatemode key, the chatId→pseudonym secret, the pod the bots write to
ACTIVATE_HOST=$ACTIVATE_HOST
PORTAL_HOST=$PORTAL_HOST
PRIVATEMODE_API_KEY=$PRIVATEMODE_API_KEY
FP_PSEUDONYM_SECRET=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
CSS_URL=http://pod:3000
# one Telegram line on a failed update / rollback (optional)
BOX_ALERT_TG_TOKEN=$BOX_ALERT_TG_TOKEN
BOX_ALERT_TG_CHAT=$BOX_ALERT_TG_CHAT
# relay extras (optional): media edge + push — see deploy/relay/.env.example
R2_ENDPOINT=
R2_BUCKET=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
BLOB_GATE_UPLOADERS=
PUSH_PROVIDER=
EXPO_ACCESS_TOKEN=
EOF
  chmod 600 "$BOX_DIR/.env"
fi

# ── 4. repos at the release branch ──
# shellcheck disable=SC1090
. "$BOX_DIR/box.conf"
# The checkouts belong to the box user, so git runs AS the box user whenever this runs as root (update.sh runs as that
# user too): run as root over a checkout another user owns, git refuses it as "dubious ownership". A fresh clone is made
# as the box user from the start. Self-contained here: a piped install has no lib.sh until the first clone exists.
refresh_repo() {   # dir url branch user
  local d=$1 url=$2 br=$3 user=$4
  local as=()
  if [ "$(id -u)" = 0 ] && [ -n "$user" ] && id "$user" >/dev/null 2>&1; then
    as=(sudo -u "$user")
    mkdir -p "$(dirname "$d")" && chown "$user:$user" "$(dirname "$d")" 2>/dev/null || true
  fi
  if [ ! -d "$d/.git" ]; then "${as[@]}" git clone -q --branch "$br" "$url" "$d" || return 1; fi
  "${as[@]}" git -C "$d" fetch -q origin "$br" --tags || return 1
  "${as[@]}" git -C "$d" checkout -q -f "origin/$br"
}
for r in $REPOS; do
  name="${r%%=*}"; rest="${r#*=}"; url="${rest%%#*}"; br="${rest#*#}"
  refresh_repo "$BOX_DIR/repos/$name" "$url" "$br" "$BOX_USER" || { echo "install: could not refresh $name" >&2; exit 1; }
done
if [ "$SKIP_SYSTEM" != 1 ]; then
  chown -R "$BOX_USER:$BOX_USER" "$BOX_DIR"
  # the box directory is readable for everyone on the machine (state.json, box.log, repos are not secret);
  # useradd -m made it 700, which locked the admin user out of `cat state.json`. Secrets keep their own modes.
  chmod 755 "$BOX_DIR"; chmod 600 "$BOX_DIR/.env"
fi

# ── 5. the timer ──
RUNNER="$BOX_DIR/repos/basis/deploy/box"
if [ "$SKIP_SYSTEM" != 1 ]; then
  sed "s#@BOX_DIR@#$BOX_DIR#g; s#@BOX_USER@#$BOX_USER#g; s#@RUNNER@#$RUNNER#g" "$RUNNER/systemd/onderling-box.service" > /etc/systemd/system/onderling-box.service
  cp "$RUNNER/systemd/onderling-box.timer" /etc/systemd/system/onderling-box.timer
  systemctl daemon-reload
  systemctl enable --now onderling-box.timer
fi

# ── 5b. the companion's radio in the firewall (a personal box with COMPANION_NEARBY set) ──
# Applied here, as root and at install only: the updater runs as the box user and never touches the firewall. The
# rules come from lib.sh, from the box.conf just loaded: mDNS and the radio's data port, bound to the LAN interface.
# A box that turns the radio on later gets its two rules by hand (`lib.sh nearby_firewall_rules` prints them).
if [ "$SKIP_SYSTEM" != 1 ] && command -v ufw >/dev/null; then
  (
    # shellcheck source=lib.sh
    . "$RUNNER/lib.sh"
    while read -r rule; do
      # shellcheck disable=SC2086
      ufw $rule >/dev/null
    done < <(nearby_firewall_rules)
  )
fi

# ── 5c. the vault passphrase in .env, outside every backed-up volume ──
# A box made before kept it in the assistant's volume (vault.passphrase): moved into .env here, once (re-running install.sh
# is how an existing box takes it; update.sh never writes .env). A new box gets a fresh one. Two that differ stop here.
(
  # shellcheck source=lib.sh
  . "$RUNNER/lib.sh"
  vdir=""
  if [ "$SKIP_SYSTEM" != 1 ] && command -v "$DOCKER" >/dev/null; then
    vdir="$("$DOCKER" volume inspect -f '{{.Mountpoint}}' "${COMPOSE_PROJECT}_assistant-data" 2>/dev/null || true)"
  fi
  vault_passphrase_into_env "$vdir"
) || { echo "install: the vault passphrase needs a decision first (see box.log)" >&2; exit 1; }

# ── 6. first bring-up + health ──
echo "bringing the stack up (first build takes a few minutes)…"
if [ "$SKIP_SYSTEM" != 1 ]; then
  sudo -u "$BOX_USER" env BOX_DIR="$BOX_DIR" FORCE=1 bash "$RUNNER/update.sh"
else
  BOX_DIR="$BOX_DIR" FORCE=1 bash "$RUNNER/update.sh"
fi
echo
echo "box: $BOX_DIR  profile: $PROFILE"
[ -n "$RELAY_DOMAIN" ] && echo "relay: wss://$RELAY_DOMAIN   (media edge https://$RELAY_DOMAIN/blob-gate once R2_* is set)"
[ "$PROFILE" = personal ] && echo "personal: the assistant on Telegram (chats: ${TG_ALLOWED_CHAT_IDS:-open}), dialing $COMPANION_RELAY_URL"
[ -n "$POD_DOMAIN" ] && echo "pod:   https://$POD_DOMAIN/"
[ -n "$RELAY_DOMAIN" ] && echo "status page: https://$RELAY_DOMAIN/box/"
[ -n "$PORTAL_HOST" ] && echo "portal: https://$PORTAL_HOST/   activation: https://$ACTIVATE_HOST/   new project: sudo -u $BOX_USER docker compose --project-name onderling exec feedback-bots node scripts/project.js new <id> --template or-feedback --css-url http://pod:3000"
echo "state: $BOX_DIR/state.json   log: $BOX_DIR/box.log   freeze: touch $BOX_DIR/HOLD"
