import { describe, it, expect } from 'vitest';
import { contentInLogs, redMessage } from './lint-log-no-content.mjs';

const whats = (src) => contentInLogs(src).map((h) => h.what);

describe('lint-log-no-content', () => {
  it('finds an opened message handed to a log, whole or wrapped, over more than one line', () => {
    expect(contentInLogs("const a = 1;\nlogger.info?.('[peer] received from', from,\n  rawPayload);")).toEqual([{ line: 2, what: 'rawPayload' }]);
    expect(whats('console.log(`got ${JSON.stringify(env.payload)}`)')).toEqual(['payload']);
    expect(whats("log.warn('x', { from, ...payload })")).toEqual(['payload']);
    expect(whats("this.logger.warn('dropped', payload.body)")).toEqual(['body']);
    expect(whats("console.info('x ' + String(m.text).slice(0, 20))")).toEqual(['text']);
  });
  it('a kind, a count, a flag and an error are fine, and so is a line that says why', () => {
    expect(whats("logger.info('got', payload.subtype, parts.length, !!payload)")).toEqual([]);
    expect(whats("console.warn('failed', err?.message ?? err)")).toEqual([]);
    expect(whats("console.log(notice.text);   // log-content-ok: the app's own notice")).toEqual([]);
    expect(whats("console.log(notice.text);   // log-content-ok:")).toEqual(['text']);
  });
  it('the red message names each call as file:line and says what to do instead', () => {
    const msg = redMessage([{ file: 'apps/basis/src/x.js', line: 7, what: 'payload' }]);
    expect(msg).toContain('apps/basis/src/x.js:7');
    expect(msg).toMatch(/Log the kind/);
  });
});
