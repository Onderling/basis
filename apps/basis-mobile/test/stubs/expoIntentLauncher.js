/**
 * `expo-intent-launcher` stub for vitest-node, the same trap as the file-system stub beside it: the real entry reaches
 * native code, so a module that merely imports it would fail to collect. Tests inject their own `intent`.
 */
export async function startActivityAsync() { throw new Error('expo-intent-launcher stub: inject an intent double'); }
