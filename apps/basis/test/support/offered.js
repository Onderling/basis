/**
 * A stand-in interpreter's pick, as the real one hands it on: with the ids it OFFERED for the line (here: exactly what
 * it picks). The turn engine runs a model's pick only when it was offered (modelPickFence.js); a stand-in that says
 * nothing of what it offered is held to the door's catalogue, which a routing test's small catalogue does not model.
 * Unlisted, as on the real result, so a test comparing the pick sees the same object as before.
 */
export function offering(cmd) {
  if (!cmd || typeof cmd !== 'object' || !cmd.opId) return cmd;
  const ids = [cmd.opId, ...(Array.isArray(cmd.more) ? cmd.more.map((m) => m?.opId) : [])].filter(Boolean).map(String);
  return Object.defineProperty({ ...cmd }, 'offered', { value: ids });
}
