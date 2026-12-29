// A CIRCLE TILE IN THE CIRCLE'S OWN WORDS (walk 2026-12-29): the preview of a task names a task, as the tab does ("Tasks"),
// never "Chore", and the circle's own answer carries no "bot:" in front; the member count is singular for one member.
import { describe, it, expect, beforeAll } from 'vitest';
import { initLocalisation, t } from '../../src/localisation.js';
import { buildTilePreviews } from '../../src/v2/circleTilePreviews.js';
import { circleRowView } from '../../src/v2/listRows.js';

beforeAll(async () => { await initLocalisation({ lng: 'en' }); });

const line = (actor, text) => ({ id: `m-${text}`, ts: 1000, type: 'chat-message', actor, payload: { circleId: 'c1', text, actor } });

describe('the tile preview', () => {
  it("the circle's own answer to a claimed task names a task, with no bot: in front", () => {
    const text = t('circle.reply.chore_claimed', { title: 'Water the plants', when: '' });
    expect(text).toBe("Task 'Water the plants' is taken.");
    const p = buildTilePreviews({ events: [line('bot', text)], circles: [{ id: 'c1' }], t });
    expect(p.c1.subtitle).toBe("Task 'Water the plants' is taken.");
  });

  it("the person's own line says You, never me", () => {
    const p = buildTilePreviews({ events: [line('me', 'hallo')], circles: [{ id: 'c1' }], t });
    expect(p.c1.subtitle).toBe('You: hallo');
  });

  it('in Dutch the answer names a taak, as the tab says Taken', async () => {
    expect(t('circle.reply.chore_claimed', { title: 'Planten', when: '' }, 'nl')).toBe("Taak 'Planten' is opgepakt.");
    expect(t('circle.tabs.tasks', {}, 'nl')).toBe('Taken');
  });
});

describe('the member count', () => {
  it('one member is singular, more are plural, in en and nl', () => {
    expect(circleRowView({ id: 'c1', name: 'W', memberCount: 1 }, {}, t).line).toBe('1 member');
    expect(circleRowView({ id: 'c1', name: 'W', memberCount: 3 }, {}, t).line).toBe('3 members');
    expect(t('circle.members', { count: 1 }, 'nl')).toBe('1 lid');
    expect(t('circle.members', { count: 3 }, 'nl')).toBe('3 leden');
  });
});
