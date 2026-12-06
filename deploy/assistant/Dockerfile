# YOUR ALWAYS-ON DEVICE (apps/basis/bin/device-runner.mjs): the same agent the web and mobile shells
# boot, running headless — it joins the relay, holds your circles, and answers on Telegram too when a
# token is set. Same monorepo-in-Docker shape as the relay + companion images.
#
#   Build context = repo ROOT (the pnpm workspace):
#     docker build -f deploy/assistant/Dockerfile -t onderling-assistant .
# pinned by digest so a rollback rebuilds EXACTLY the previous release (deploy/box); re-vet + re-pin to update
FROM node:20-bookworm-slim@sha256:2cf067cfed83d5ea958367df9f966191a942351a2df77d6f0193e162b5febfc0

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@10.33.4 --activate

WORKDIR /app
COPY . .

# Focused install, then the second half of installing in this tree: relink-workspace materialises the
# @onderling/* links a per-package install leaves out (a transitive workspace dep of a workspace dep
# — e.g. app-manifest → item-types — is otherwise unresolvable at runtime). See CLAUDE.md.
# --frozen-lockfile, as CI installs (the lockfile-drift job keeps every lockfile exact): pnpm then writes no lockfile.
# Without it pnpm rewrote each project's lockfile through a temp file while a `file:` dependency copied that same
# folder, and the build failed now and then with ERR_PNPM_ENOENT on `pnpm-lock.yaml.<n>`.
RUN pnpm install --frozen-lockfile --filter "@onderling-app/basis..." \
 && node scripts/relink-workspace.mjs \
 && (pnpm store prune || true)

ENV NODE_ENV=production
RUN mkdir -p /data/assistant
VOLUME ["/data/assistant"]

# TG_BOT_TOKEN · TG_ALLOWED_CHAT_IDS · PRIVATEMODE_API_KEY come from the box's .env (roles/assistant.yml).
CMD ["node", "apps/basis/bin/device-runner.mjs", "--data-dir", "/data/assistant", "--walk-log", "/data/assistant/walks/"]
