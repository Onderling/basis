// The circle bot's model route, read from the environment once. Moved out of CircleLauncherScreen.js so the
// launcher and CircleDetailScreen.js read the same values.


// B (circle bot) — host LLM route for NL→command in the circle. Mirrors web's VITE_CIRCLE_LLM_BASEURL.
// Unset → no provider → the LLM branch
// stays inert (slash commands + plain circle chat still work).
const CIRCLE_LLM_BASEURL = process.env.EXPO_PUBLIC_CIRCLE_LLM_BASEURL || null;
const CIRCLE_LLM_MODEL   = process.env.EXPO_PUBLIC_CIRCLE_LLM_MODEL || undefined;
// Per-call LLM timeout (web parity: VITE_CIRCLE_LLM_TIMEOUT_MS). The provider's 12s default is fine for a
// fast enclave but aborts a CPU-only local model (qwen2.5:7b warms up + answers in 60–120s) → the bot
// silently drops to "basic mode". Default generous (120s); override via env.
const CIRCLE_LLM_TIMEOUT_MS = Number(process.env.EXPO_PUBLIC_CIRCLE_LLM_TIMEOUT_MS ?? 120000) || 120000;
// F-retrieve tier-2 embeddings (web parity) — base defaults to the LLM base (the
// enclave serves /v1/chat/completions + /v1/embeddings), so semantic RAG rides the
// same trust boundary; null base → semantic inert (tier-1 lexical).
const CIRCLE_EMBED_BASEURL = process.env.EXPO_PUBLIC_CIRCLE_EMBED_BASEURL || CIRCLE_LLM_BASEURL;
const CIRCLE_EMBED_MODEL   = process.env.EXPO_PUBLIC_CIRCLE_EMBED_MODEL || undefined;
const CIRCLE_BOT_NAME    = process.env.EXPO_PUBLIC_CIRCLE_BOT_NAME || 'assistant';
// Default circle posture (off|local|cloud|user); 'user' = each member's personal default decides.
const CIRCLE_LLM_POLICY  = process.env.EXPO_PUBLIC_CIRCLE_LLM_POLICY || 'user';
// Scope the LLM's tool list to these app origins (comma-list, e.g. "household,tasks"). Unset → the bot
// offers ALL circle apps' ops (~105 tools) — a big, slow prompt. Narrowing to the relevant apps cuts the
// tool count dramatically (household alone ≈ 16), so the per-turn prompt is far smaller + faster.
const CIRCLE_LLM_APPS = (process.env.EXPO_PUBLIC_CIRCLE_LLM_APPS || '').split(',').map((s) => s.trim()).filter(Boolean);

export { CIRCLE_LLM_BASEURL, CIRCLE_LLM_MODEL, CIRCLE_LLM_TIMEOUT_MS, CIRCLE_EMBED_BASEURL, CIRCLE_EMBED_MODEL, CIRCLE_BOT_NAME, CIRCLE_LLM_POLICY, CIRCLE_LLM_APPS };
