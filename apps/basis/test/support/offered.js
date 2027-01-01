/**
 * A stand-in interpreter's pick, as the real one hands it on: stamped with the ops it OFFERED for the line (here:
 * exactly what it picks, by bare id). The turn engine hands that set on with the pick, and the waist refuses a model's
 * call without one (modelPickFence.js); a routing test whose dispatch is a spy needs it only to see the same context.
 * Unlisted, as on the real result, so a test comparing the pick sees the same object as before.
 */
export function offering(cmd) {
  if (!cmd || typeof cmd !== 'object' || !cmd.opId) return cmd;
  const ids = [cmd.opId, ...(Array.isArray(cmd.more) ? cmd.more.map((m) => m?.opId) : [])].filter(Boolean).map(String);
  return Object.defineProperty({ ...cmd }, 'offered', { value: ids });
}
