import { describe, it, expect, vi } from 'vitest';
import { materializeScreen } from '../../src/v2/userScreenBlocks.js';
import { emptyScreen, addCircleToScreen } from '../../src/v2/userScreens.js';
import { addBlock } from '../../src/v2/circleRecipe.js';

function fakeEventLog(events = []) {
  return { query: () => events };
}

const circles = [
  { id: 'g1', name: 'Selwerd' },
  { id: 'g2', name: 'Helpman' },
  { id: 'g3', name: 'Centrum' },
];

const events = [
  { id: 'e1', ts: 100, app: 'household', type: 'chat-message',
    actor: 'a', payload: { circleId: 'g1', text: 'oldest g1' } },
  { id: 'e2', ts: 200, app: 'household', type: 'chat-message',
    actor: 'a', payload: { circleId: 'g2', text: 'middle g2' } },
  { id: 'e3', ts: 300, app: 'household', type: 'chat-message',
    actor: 'a', payload: { circleId: 'g3', text: 'newest g3' } },
  { id: 'e4', ts: 400, app: 'household', type: 'chat-message',
    actor: 'a', payload: { circleId: 'g1', text: 'newer g1' } },
];

/* ─────────────────────────────────────────────────────────────────── */
/* Circle-agnostic blocks                                              */
/* ─────────────────────────────────────────────────────────────────── */

describe('materializeScreen · α.2.b — empty + agnostic blocks', () => {
  it('returns [] for missing/empty screen', async () => {
    expect(await materializeScreen({})).toEqual([]);
    expect(await materializeScreen({ screen: { blocks: [] } })).toEqual([]);
  });

  it('announcement/text/photo render unchanged from per-circle materializer', async () => {
    const screen = addBlock(addBlock(addBlock(
      emptyScreen('Stream'),
      'announcement', { text: 'Hi!' }),
      'text',          { text: 'meer' }),
      'photo',         { src: '/a.jpg', caption: 'feest' });
    const out = await materializeScreen({ screen, hostOps: { circles } });
    expect(out.map((b) => b.type)).toEqual(['announcement', 'text', 'photo']);
    expect(out.map((b) => b.status)).toEqual(['ok', 'ok', 'ok']);
    expect(out[0].content.text).toBe('Hi!');
    expect(out[2].content.src).toBe('/a.jpg');
  });
});

/* ─────────────────────────────────────────────────────────────────── */
/* noticeboard: the circles' open posts, never their conversation      */
/* ─────────────────────────────────────────────────────────────────── */

// The pinboard's open posts, as the shell's board call answers them (each post names its circle in its targets).
const post = (id, circleId, text, createdAt) => ({ id, type: 'request', text, addedBy: 'webid:ada', createdAt,
  source: { targets: [{ kind: 'group', groupId: circleId }] } });
const posts = [
  post('p1', 'g1', 'oldest g1', '2026-12-01T10:00:00.000Z'),
  post('p2', 'g2', 'middle g2', '2026-12-02T10:00:00.000Z'),
  post('p3', 'g3', 'newest g3', '2026-12-03T10:00:00.000Z'),
  post('p4', 'g1', 'newer g1',  '2026-12-04T10:00:00.000Z'),
];
function boardCall(items = posts) {
  return vi.fn(async (app, op) => (app === 'pinboard' && op === 'listOpenRequests' ? { items } : null));
}

describe('materializeScreen · noticeboard (multi-circle)', () => {
  it('ALL_CIRCLES: merges every circle\'s open posts, newest-first, each tagged with its circle', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'noticeboard', { limit: 10 });
    const out = await materializeScreen({ screen, hostOps: { circles, callSkill: boardCall() } });
    expect(out[0].status).toBe('ok');
    expect(out[0].content.items.map((r) => r.id)).toEqual(['p4', 'p3', 'p2', 'p1']);
    expect(out[0].content.items[0]).toMatchObject({ circleId: 'g1', circleName: 'Selwerd', actor: 'webid:ada', event: { payload: { text: 'newer g1' } } });
  });

  it('the circles\' conversation is not the noticeboard: chat lines, the "+" turns, command replies and silent entries stay off it', async () => {
    // walked 2026-12-31: the page's Noticeboard listed every log entry of the circles; what had no text painted as an empty row
    const log = [
      ...events,
      { id: 'turn', ts: 500, app: 'basis', type: 'assistant-turn', actor: 'bot', payload: { kind: 'assistant-turn', threadId: 'own:me', who: 'assistant', text: '✓ Posted: blokje kaas' } },
      { id: 'reply', ts: 600, app: 'basis', type: 'chat-message', actor: 'bot', payload: { circleId: 'g1', text: 'I don\'t have a set answer for that.' } },
      { id: 'silent', ts: 700, app: 'system', type: 'membership', circleId: 'g1', silent: true, payload: {} },
    ];
    const screen = addBlock(emptyScreen('Stream'), 'noticeboard', { limit: 50 });
    const out = await materializeScreen({ screen, hostOps: { circles, eventLog: fakeEventLog(log), callSkill: boardCall([posts[0]]) } });
    expect(out[0].content.items.map((r) => r.id)).toEqual(['p1']);
  });

  it('respects limit', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'noticeboard', { limit: 2 });
    const out = await materializeScreen({ screen, hostOps: { circles, callSkill: boardCall() } });
    expect(out[0].content.items.map((r) => r.id)).toEqual(['p4', 'p3']);
  });

  it('circleFilter narrows to the picked circles', async () => {
    let screen = addBlock(emptyScreen('Selwerd'), 'noticeboard', { limit: 10 });
    screen = addCircleToScreen(screen, 'g1');
    const out = await materializeScreen({ screen, hostOps: { circles, callSkill: boardCall() } });
    expect(out[0].content.items.map((r) => r.id)).toEqual(['p4', 'p1']);
  });

  it('a post that names no circle of the page is not shown', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'noticeboard', { limit: 10 });
    const stray = [{ id: 'nowhere', type: 'request', text: 'no circle', createdAt: '2026-12-05T10:00:00.000Z' }, post('other', 'g9', 'not mine', '2026-12-05T10:00:00.000Z')];
    const out = await materializeScreen({ screen, hostOps: { circles, callSkill: boardCall([...posts, ...stray]) } });
    expect(out[0].content.items.map((r) => r.id)).toEqual(['p4', 'p3', 'p2', 'p1']);
  });

  it('Q5: muted circles drop entirely from the merge', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'noticeboard', { limit: 10 });
    const out = await materializeScreen({ screen, hostOps: { circles, callSkill: boardCall() }, mutedCircleIds: new Set(['g1']) });
    expect(out[0].content.items.map((r) => r.id)).toEqual(['p3', 'p2']);
  });

  it('all-muted: noticeboard renders empty and reads nothing', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'noticeboard', { limit: 10 });
    const callSkill = boardCall();
    const out = await materializeScreen({ screen, hostOps: { circles, callSkill }, mutedCircleIds: ['g1', 'g2', 'g3'] });
    expect(out[0].status).toBe('empty');
    expect(out[0].content.items).toEqual([]);
    expect(callSkill).not.toHaveBeenCalled();
  });

  it('no board call wired, or the board does not answer → empty (graceful), never the log', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'noticeboard');
    expect((await materializeScreen({ screen, hostOps: { circles, eventLog: fakeEventLog(events) } }))[0].status).toBe('empty');
    const failing = vi.fn(async () => { throw new Error('down'); });
    expect((await materializeScreen({ screen, hostOps: { circles, eventLog: fakeEventLog(events), callSkill: failing } }))[0].status).toBe('empty');
  });
});

/* ─────────────────────────────────────────────────────────────────── */
/* agenda                                                             */
/* ─────────────────────────────────────────────────────────────────── */

describe('materializeScreen · α.2.b — agenda', () => {
  it('calls calendar.listEvents with horizonDays, slices to limit', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'calendar', { limit: 2, horizonDays: 7 });
    const callSkill = vi.fn(async () => ({ items: [
      { id: 'a', label: 'one' },
      { id: 'b', label: 'two' },
      { id: 'c', label: 'three' },
    ] }));
    const out = await materializeScreen({
      screen,
      hostOps: { circles, callSkill },
    });
    expect(callSkill).toHaveBeenCalledWith('calendar', 'listEvents', { days: 7 });
    expect(out[0].content.items.map((i) => i.id)).toEqual(['a', 'b']);
  });

  it('all-muted: no circle\'s events are fetched — only my own agenda (muting a circle never hides me)', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'calendar');
    const callSkill = vi.fn(async () => ({ items: [] }));
    const out = await materializeScreen({
      screen,
      hostOps: { circles, callSkill },
      mutedCircleIds: ['g1', 'g2', 'g3'],
    });
    expect(out[0].status).toBe('empty');
    expect(callSkill.mock.calls.filter(([, , a]) => a?.circleId)).toEqual([]);
    // the only events read are my own (and my pair circles', which muting a circle does not touch — here there are
    // none); the membership read that finds those pair circles is not an events fetch
    expect(callSkill.mock.calls.map(([app, op]) => `${app}:${op}`).filter((c) => c !== 'pinboard:listMyCircles')).toEqual(['calendar:listEvents']);
  });
});

/* ─────────────────────────────────────────────────────────────────── */
/* rules                                                              */
/* ─────────────────────────────────────────────────────────────────── */

describe('materializeScreen · α.2.b — rules', () => {
  it('single-circle filter: pulls that circle\'s rules, no multiCircle flag', async () => {
    let screen = addBlock(emptyScreen('Selwerd'), 'rules');
    screen = addCircleToScreen(screen, 'g1');
    const callSkill = vi.fn(async () => ({
      rules: { source: { rules: { purpose: 'Circle zijn' } } },
    }));
    const out = await materializeScreen({
      screen,
      hostOps: { circles, callSkill },
    });
    expect(callSkill).toHaveBeenCalledWith('pinboard', 'getGroupRules', { groupId: 'g1' });
    expect(out[0].status).toBe('ok');
    expect(out[0].content.doc.purpose).toBe('Circle zijn');
    expect(out[0].content.multiCircle).toBe(false);
    expect(out[0].content.shownCircleId).toBe('g1');
  });

  it('multi-circle (ALL with > 1 circle): pulls FIRST circle, multiCircle=true', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'rules');
    const callSkill = vi.fn(async () => ({
      rules: { source: { rules: { purpose: 'Zomaar' } } },
    }));
    const out = await materializeScreen({
      screen,
      hostOps: { circles, callSkill },
    });
    expect(out[0].content.multiCircle).toBe(true);
    // First circle in the list is g1.
    expect(callSkill.mock.calls[0][2]).toEqual({ groupId: 'g1' });
  });

  it('empty rules doc: status empty', async () => {
    let screen = addBlock(emptyScreen('Selwerd'), 'rules');
    screen = addCircleToScreen(screen, 'g1');
    const callSkill = vi.fn(async () => ({ rules: null }));
    const out = await materializeScreen({
      screen,
      hostOps: { circles, callSkill },
    });
    expect(out[0].status).toBe('empty');
  });

  it('no circles / no callSkill: empty', async () => {
    const screen = addBlock(emptyScreen('Stream'), 'rules');
    const out = await materializeScreen({ screen, hostOps: { circles: [] } });
    expect(out[0].status).toBe('empty');
  });
});

/* ─────────────────────────────────────────────────────────────────── */
/* Error tolerance                                                    */
/* ─────────────────────────────────────────────────────────────────── */

describe('materializeScreen · α.4 — tasks block (multi-circle)', () => {
  it('ALL_CIRCLES: queries each circle and merges; assignee filter applies', async () => {
    const calls = [];
    const callSkill = vi.fn(async (app, op, args) => {
      calls.push([app, op, args]);
      if (args.circleId === 'g1') return { items: [
        { id: 't-g1-mine', text: 'g1 mine', assignee: 'webid:me', addedAt: 100 },
        { id: 't-g1-bob',  text: 'g1 bob',  assignee: 'webid:bob', addedAt: 200 },
      ] };
      if (args.circleId === 'g2') return { items: [
        { id: 't-g2-mine', text: 'g2 mine', assignee: 'webid:me', addedAt: 300 },
      ] };
      if (args.circleId === 'g3') return { items: [] };
      return { items: [] };
    });
    const screen = addBlock(emptyScreen('Mijn dingen'), 'tasks');
    const out = await materializeScreen({
      screen,
      hostOps: { callSkill, circles, myWebid: 'webid:me' },
    });
    // Only my tasks across g1+g2, newest first.
    expect(out[0].content.items.map((t) => t.id))
      .toEqual(['t-g2-mine', 't-g1-mine']);
    // Each task carries its circleId + circleName.
    expect(out[0].content.items[0].circleName).toBe('Helpman');
    expect(out[0].content.items[1].circleName).toBe('Selwerd');
    // Called once per circle.
    expect(calls.map((c) => c[2].circleId)).toEqual(['g1', 'g2', 'g3']);
  });

  it('Q5: muted circles drop entirely from the merge', async () => {
    const callSkill = vi.fn(async (app, op, args) => {
      if (args.circleId === 'g2') return { items: [
        { id: 't-g2', text: 'g2 mine', assignee: 'webid:me' },
      ] };
      return { items: [
        { id: `t-${args.circleId}-mine`, text: 'x', assignee: 'webid:me' },
      ] };
    });
    const screen = addBlock(emptyScreen('Stream'), 'tasks');
    const out = await materializeScreen({
      screen,
      hostOps: { callSkill, circles, myWebid: 'webid:me' },
      mutedCircleIds: ['g2'],
    });
    // g2 dropped → only g1 + g3 contribute.
    expect(out[0].content.items.map((t) => t.id).sort())
      .toEqual(['t-g1-mine', 't-g3-mine'].sort());
  });

  it('scope:"all" returns every open task across active circles', async () => {
    const callSkill = vi.fn(async (app, op, args) => ({ items: [
      { id: `${args.circleId}-a`, assignee: 'webid:me' },
      { id: `${args.circleId}-b` },  // unassigned
    ] }));
    let screen = addBlock(emptyScreen('Stream'), 'tasks', { scope: 'all' });
    const out = await materializeScreen({
      screen,
      hostOps: { callSkill, circles: [{ id: 'g1', name: 'G1' }], myWebid: 'webid:me' },
    });
    expect(out[0].content.items).toHaveLength(2);
  });

  it('all-muted: tasks renders empty without fetching', async () => {
    const callSkill = vi.fn(async () => ({ items: [] }));
    const screen = addBlock(emptyScreen('Stream'), 'tasks');
    const out = await materializeScreen({
      screen,
      hostOps: { callSkill, circles, myWebid: 'webid:me' },
      mutedCircleIds: ['g1', 'g2', 'g3'],
    });
    expect(out[0].status).toBe('empty');
    expect(callSkill).not.toHaveBeenCalled();
  });
});

describe('materializeScreen · α.2.b — error tolerance', () => {
  it('a per-type throw lands as status:"error" on that block; others succeed', async () => {
    const screen = addBlock(
      addBlock(emptyScreen('Stream'), 'calendar'),
      'text', { text: 'survives' });
    const callSkill = vi.fn(async () => { throw new Error('calendar down'); });
    const out = await materializeScreen({
      screen,
      hostOps: { circles, callSkill },
    });
    expect(out[0].status).toBe('error');
    expect(out[0].error).toMatch(/calendar down/);
    expect(out[1].status).toBe('ok');
  });
});

describe('Today\'s circles with news: one projection, never silently empty', () => {
  const screen = { id: 's', blocks: [{ id: 'n', type: 'circlesUnread', config: { limit: 5 } }], circleFilter: null };
  const circles = [{ id: 'c1', name: 'Werk Test' }, { id: 'help', name: 'Help' }];
  it('empty: it names the circle it looked at (the help circle is not one the person sees as a circle)', async () => {
    const { HELP_CIRCLE_ID } = await import('../../src/v2/helpCircle.js');
    const cs = [circles[0], { id: HELP_CIRCLE_ID, name: 'Help' }];
    const [b] = await materializeScreen({ screen, hostOps: { eventLog: { query: () => [] }, circles: cs } });
    expect(b.status).toBe('empty');
    expect(b.content.quiet).toEqual(['Werk Test']);
  });
  it('a post that landed is news, with its kind on the row', async () => {
    const { landingEntryFor } = await import('../../src/v2/itemLanding.js');
    const landed = landingEntryFor({ circleId: 'c1', item: { id: 'p1', type: 'request', source: { from: 'addr-b' } } });
    const [b] = await materializeScreen({ screen, hostOps: { eventLog: { query: () => [landed] }, circles: [circles[0]], myRefs: ['me'] } });
    expect(b.status).toBe('ok');
    expect(b.content.items[0]).toMatchObject({ circleId: 'c1', unread: 1, kinds: ['ask'] });
  });
});
