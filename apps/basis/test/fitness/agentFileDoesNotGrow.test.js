/**
 * THE AGENT'S COMPOSING FILE DOES NOT GROW. `realAgent.js` wires the agent together, and for months every new rule
 * landed inline in it: it more than doubled, and one commit in six touched it. New logic goes in a module of its own
 * that this file calls.
 *
 * The limit only goes down. An extraction lowers it in the same change (the second test asks for that); raising it is
 * never the fix.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LINES = readFileSync(path.resolve(HERE, '../../src/core/agent/realAgent.js'), 'utf8').trimEnd().split('\n').length;

const LIMIT = 12607;
/** How far under the limit the file may be before the limit has to follow it down. */
const SLACK = 100;

describe('realAgent.js does not grow', () => {
  it('is no longer than the limit', () => {
    expect(LINES, `realAgent.js is ${LINES} lines, the limit is ${LIMIT}: put the new logic in a module and call it from there. Do not raise the limit`).toBeLessThanOrEqual(LIMIT);
  });

  it('the limit follows the file down', () => {
    expect(LIMIT - LINES, `realAgent.js is ${LINES} lines now: lower LIMIT to ${LINES}, so what was taken out stays out`).toBeLessThanOrEqual(SLACK);
  });
});
