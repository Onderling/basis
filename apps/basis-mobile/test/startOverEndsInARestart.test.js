// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A START-OVER ON THE PHONE ENDS IN A RESTART. The phone went on in the same run: what an earlier start had built (the
 * lists store, the pods, their vault: circlePods.js) stood there with the OLD key, so after the restore lists were
 * written with a key the device no longer has. The web loads afresh. The phone cannot restart itself, so once this run
 * has cleared the phone it starts nothing any more and asks for the restart: after a start-over that is done, and also
 * after one that failed past the clear and was cancelled.
 * App.js cannot render under vitest; its wiring is pinned as source text.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

vi.mock('react-native', () => ({ Alert: { alert() {} } }));
const APP = readFileSync(fileURLToPath(new URL('../App.js', import.meta.url)), 'utf8');
const between = (a, b) => { const i = APP.indexOf(a); expect(i, a).toBeGreaterThan(-1); const j = APP.indexOf(b, i); expect(j, b).toBeGreaterThan(i); return APP.slice(i, j); };
const storage = (fails = false) => ({ getAllKeys: async () => ['a'], multiRemove: async () => { if (fails) throw new Error('disk'); } });
const SecureStore = { deleteItemAsync: async () => {}, getItemAsync: async () => null, setItemAsync: async () => {} };

describe('a start-over on the phone', () => {
  let phone;
  beforeEach(async () => { vi.resetModules(); phone = await import('../src/core/startOverPhone.js'); });

  it('this run knows that it cleared the phone', async () => {
    expect(phone.phoneClearedInThisRun()).toBe(false);
    await phone.wipePhone({ AsyncStorage: storage(), SecureStore });
    expect(phone.phoneClearedInThisRun()).toBe(true);
  });

  it('…also when the clear stopped half way', async () => {
    await expect(phone.wipePhone({ AsyncStorage: storage(true), SecureStore })).rejects.toThrow('disk');
    expect(phone.phoneClearedInThisRun()).toBe(true);
  });

  it('a done start-over goes to the restart screen, not to a boot', () => {
    const done = between('const submitStartOver = useCallback', '}, [startOverMark]);');
    expect(done).toMatch(/setFirstRun\('restart'\)/);
    expect(done).not.toMatch(/setFirstRun\('dismissed'\)/);
    expect(between("if (firstRun === 'restart') {", "if (firstRun === 'startover') {")).toMatch(/<RestartRequiredScreen visible \/>/);
  });

  it('no boot runs in a run that cleared the phone, whichever way it got there', () => {
    const boot = between("if (firstRun !== 'dismissed') return;", "dlog.boot('booting agent bundle (App)')");
    expect(boot).toMatch(/if \(phoneClearedInThisRun\(\)\) \{ setFirstRun\('restart'\); return; \}/);
  });
});
