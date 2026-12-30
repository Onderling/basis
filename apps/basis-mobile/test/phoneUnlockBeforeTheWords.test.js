/**
 * The phone asks its own screen lock before it shows the recovery phrase (decision 2026-12-13, the first device drops
 * the root). expo-local-authentication is the shell's native module, passed in like expo-secure-store; here a fake of
 * its API stands in for the OS prompt: the PIN, pattern or password (device credential), or a fingerprint.
 *
 * Booted the way the phone boots (`bootAgentBundle` with the keystore and the module), and asked through the waist.
 */
import { describe, it, expect } from 'vitest';
import { bootAgentBundle } from '../src/core/agentBundle.js';

const BOOT_TIMEOUT = 60000;

function fakeSecureStore(store = new Map()) {
  return {
    store,
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when-unlocked-this-device-only',
    async getItemAsync(k) { return this.store.get(k) ?? null; },
    async setItemAsync(k, v) { this.store.set(k, v); },
    async deleteItemAsync(k) { this.store.delete(k); },
  };
}
function fakeAsyncStorage(store = new Map()) {
  return {
    store,
    getItem: async (k) => (store.has(k) ? store.get(k) : null),
    setItem: async (k, v) => { store.set(k, v); },
    removeItem: async (k) => { store.delete(k); },
    getAllKeys: async () => [...store.keys()],
  };
}
/** expo-local-authentication's API: the level the phone has enrolled, and the OS prompt's answer. */
function fakeLocalAuth({ level, answer }) {
  return {
    SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
    asked: [],
    async getEnrolledLevelAsync() { return level; },
    async authenticateAsync(o) { this.asked.push(o); return answer; },
  };
}
const boot = (localAuth) => bootAgentBundle({ asyncStorage: fakeAsyncStorage(), secureStore: fakeSecureStore(), localAuth });
const words = (m) => String(m ?? '').trim().split(/\s+/).filter(Boolean);

describe('the phone asks its own lock before the words', () => {
  it('a phone with a PIN: the OS prompt is asked, the device credential allowed, and passing it shows the words',
    { timeout: BOOT_TIMEOUT }, async () => {
      const la = fakeLocalAuth({ level: 1, answer: { success: true } });
      const b = await boot(la);
      const r = await b.callSkill('household', 'revealOwnerPhrase', {});
      expect(words(r.mnemonic)).toHaveLength(24);
      expect(r.noLock ?? false).toBe(false);
      expect(la.asked).toHaveLength(1);
      expect(la.asked[0].disableDeviceFallback ?? false, 'the PIN, not biometrics only').toBe(false);
      expect(typeof la.asked[0].promptMessage === 'string' && la.asked[0].promptMessage.length > 0).toBe(true);
    });

  it('the prompt cancelled or failed: refused with a reason, no words; a code typed into the op changes nothing',
    { timeout: BOOT_TIMEOUT }, async () => {
      for (const answer of [{ success: false, error: 'user_cancel' }, { success: false, error: 'lockout' }]) {
        const b = await boot(fakeLocalAuth({ level: 1, answer }));
        const r = await b.callSkill('household', 'revealOwnerPhrase', { lockCode: '1234' });
        expect(r).toMatchObject({ ok: false, error: 'lock-not-passed' });
        expect(r.mnemonic).toBeUndefined();
      }
    });

  it('a phone with no screen lock: the words, and the answer says there is no lock; no prompt',
    { timeout: BOOT_TIMEOUT }, async () => {
      for (const la of [fakeLocalAuth({ level: 0, answer: { success: true } }), fakeLocalAuth({ level: null, answer: { success: false, error: 'passcode_not_set' } })]) {
        const b = await boot(la);
        const r = await b.callSkill('household', 'revealOwnerPhrase', {});
        expect(words(r.mnemonic)).toHaveLength(24);
        expect(r.noLock).toBe(true);
      }
    });

  it('a phone build without the module (Expo Go, a test): as before, no lock to ask', { timeout: BOOT_TIMEOUT }, async () => {
    const r = await (await boot(undefined)).callSkill('household', 'revealOwnerPhrase', {});
    expect(words(r.mnemonic)).toHaveLength(24);
    expect(r.noLock).toBe(true);
  });
});
