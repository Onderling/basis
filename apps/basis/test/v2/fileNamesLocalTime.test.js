/**
 * A file a person saves is named by THEIR clock, not UTC: a recovery file made at 09:28 in Amsterdam was named
 * 08-28, which reads as a different file in the folder. Run under a fixed non-UTC zone so the check discriminates
 * on a UTC machine too.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { recoveryFilename } from '../../src/core/wizards/recoveryFileState.js';
import { localFileStamp } from '../../src/v2/localFileStamp.js';

let was;
beforeAll(() => { was = process.env.TZ; process.env.TZ = 'Europe/Amsterdam'; });
afterAll(() => { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; });

describe('saved files are named in local time', () => {
  it('the recovery file carries the local hour', () => {
    const at = new Date(Date.UTC(2026, 10, 28, 8, 28, 5));   // 09:28:05 in Amsterdam (winter time, UTC+1)
    expect(recoveryFilename(at)).toBe('onderling-recovery-2026-11-28T09-28-05.json');
  });
  it('the stamp is local, sortable and free of characters a folder refuses', () => {
    expect(localFileStamp(new Date(Date.UTC(2026, 6, 1, 22, 5, 9)))).toBe('2026-07-02T00-05-09');   // summer time, UTC+2
  });
});
