/**
 * `expo-sharing` stub for vitest-node, the same trap as the file-system stub beside it: the real entry reaches native
 * code, so a module that merely imports it would fail to collect. Tests inject their own `sharing`.
 */
export async function isAvailableAsync() { return false; }
export async function shareAsync() { throw new Error('expo-sharing stub: inject a sharing double'); }
