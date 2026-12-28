/**
 * group-redeem request + response coverage.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  makeHandleGroupRedeemRequest,
  makeHandleGroupRedeemResponse,
  makeSendGroupRedeemRequest,
  relayMayCome,
  REDEEM_REPLY_BOUND_MS,
  REDEEM_WAIT_MS,
} from '../../src/core/handlers/groupRedeem.js';

describe('makeSendGroupRedeemRequest — a redeem with no route that carries its own address', () => {
  it('is tried again within the wait, never after it, and the joiner is told no-own-route (not "admin offline")', async () => {
    const sendPeer = vi.fn(async () => ({ held: false, delivered: false, reason: 'no-eligible-route' }));
    const send = makeSendGroupRedeemRequest({
      sendPeer, pendingMap: new Map(), timeoutMs: 60, retryMs: 10,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    const err = await send({ adminPeerAddr: 'admin', groupId: 'c', code: 'ABC' }).catch((e) => e);
    expect(err?.reason).toBe('no-own-route');
    const tries = sendPeer.mock.calls.length;
    expect(tries, 'tried again within the wait').toBeGreaterThan(1);
    await new Promise((r) => setTimeout(r, 50));
    expect(sendPeer.mock.calls.length, 'and not once after it').toBe(tries);
  });

  it('a route that exists but cannot carry this self (the send path\'s scopedOut) ends as no-own-route', async () => {
    const send = makeSendGroupRedeemRequest({
      sendPeer: async () => { throw Object.assign(new Error('Peer transport not connected (mode=both).'), { scopedOut: true }); },
      pendingMap: new Map(), timeoutMs: 30, retryMs: 10,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    expect((await send({ adminPeerAddr: 'admin', groupId: 'c', code: 'ABC' }).catch((e) => e))?.reason).toBe('no-own-route');
  });

  // THE JOINER WITH NO CONNECTION POINT is told at once: no relay is up or coming up and the invite names none, so no
  // route that carries this self's address can appear within the wait (a LAN carries only the device's own key)
  it('with no connection point and no relay in the invite, it says no-own-route at once and tries no more', async () => {
    const sendPeer = vi.fn(async () => ({ held: false, delivered: false, reason: 'no-eligible-route' }));
    const send = makeSendGroupRedeemRequest({
      sendPeer, pendingMap: new Map(), timeoutMs: 5_000, retryMs: 10, relayPending: () => false,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    const t0 = Date.now();
    const err = await send({ adminPeerAddr: 'admin', groupId: 'c', code: 'ABC' }).catch((e) => e);
    expect(err?.reason).toBe('no-own-route');
    expect(Date.now() - t0, 'not after the wait').toBeLessThan(1_000);
    await new Promise((r) => setTimeout(r, 50));
    expect(sendPeer.mock.calls.length, 'one try, none after').toBe(1);
  });

  it('a relay still coming up, or one the invite names, keeps the wait (a route may come)', async () => {
    for (const [relayPending, relayUrl] of [[() => true, undefined], [() => false, 'wss://relay.test']]) {
      const sendPeer = vi.fn(async () => ({ held: false, delivered: false, reason: 'no-eligible-route' }));
      const send = makeSendGroupRedeemRequest({
        sendPeer, pendingMap: new Map(), timeoutMs: 60, retryMs: 10, relayPending,
        logger: { info: () => {}, warn: () => {}, error: () => {} },
      });
      const err = await send({ adminPeerAddr: 'admin', groupId: 'c', code: 'ABC', relayUrl }).catch((e) => e);
      expect(err?.reason).toBe('no-own-route');
      expect(sendPeer.mock.calls.length, `tried again (${relayUrl ?? 'connecting'})`).toBeGreaterThan(1);
    }
  });

  it('relayMayCome: no only with no relay set and no relay-kind route', async () => {
    const ex = (kinds) => async () => ({ candidates: kinds.map((kind) => ({ kind })) });
    expect(await relayMayCome({ relay: { status: 'idle' }, peer: { explainRoute: ex(['mdns', 'nkn']) } })('admin')).toBe(false);
    expect(await relayMayCome({ relay: { status: 'connecting' }, peer: { explainRoute: ex([]) } })('admin')).toBe(true);
    expect(await relayMayCome({ relay: { status: 'error' }, peer: { explainRoute: ex([]) } })('admin')).toBe(true);
    expect(await relayMayCome({ relay: { status: 'idle' }, peer: { explainRoute: ex(['relay']) } })('admin'), "a circle's own point").toBe(true);
    expect(await relayMayCome({ relay: { status: 'idle' } })('admin'), 'cannot tell: waits').toBe(true);
  });

  it('no route of any kind ("not connected": the admin is not reachable) is tried again, and ends as no admin online', async () => {
    const sendPeer = vi.fn(async () => { throw new Error('Peer transport not connected (mode=both).'); });
    const send = makeSendGroupRedeemRequest({
      sendPeer, pendingMap: new Map(), timeoutMs: 40, retryMs: 10,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    const err = await send({ adminPeerAddr: 'admin', groupId: 'c', code: 'ABC' }).catch((e) => e);
    expect(err?.reason).toBeUndefined();
    expect(String(err?.message)).toMatch(/did not respond/);
    expect(sendPeer.mock.calls.length).toBeGreaterThan(1);
  });
});

function reqDeps(overrides = {}) {
  return {
    callSkill: vi.fn(async () => ({ codeId: 'c-1', validUntil: 9999999999 })),
    sendPeer:  vi.fn(async () => {}),
    propagateCircleAddresses: vi.fn(async () => ({})),
    publishEvent: vi.fn(),
    logger:    { info: () => {}, warn: () => {}, error: () => {} },
    ...overrides,
  };
}

const validRequest = (overrides = {}) => ({
  requestId: 'r-1', groupId: 'g-1', code: 'JOIN-XYZ',
  ...overrides,
});

describe('who a request over NKN is from: the key that signed it, never the address', () => {
  const REQUEST = { requestId: 'r1', groupId: 'c', code: 'ABC' };
  const host = () => {
    const seen = { asked: [], sent: [], named: [] };
    const handle = makeHandleGroupRedeemRequest({
      // a circle with a shared pod: the one kind the admin admits a request over NKN into (the pod reaches them afterwards)
      callSkill: async (_app, op, args) => {
        if (op === 'getCircleStoragePolicy') return { policy: 'shared', groupPodUri: 'https://pod.test/c/' };
        if (op === 'verifyMembershipCodeForPeer') seen.asked.push(args);
        return { ok: true, codeId: 'k' };
      },
      sendPeer: async (addr) => { seen.sent.push(addr); return { delivered: true }; },
      identityOf: (addr) => `linked-${addr}`,
      onAdmitted: (a) => { seen.named.push(a.newMemberWebid); },
      propagateCircleAddresses: async (a) => { seen.named.push(a.newMemberWebid); },
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    return { seen, handle };
  };

  it('the joiner is the signer in every step, and only the answer goes to the address', async () => {
    const { seen, handle } = host();
    await handle('nkn-address', REQUEST, { signer: 'member-key', via: 'nkn' });
    expect(seen.asked[0]).toMatchObject({ requesterWebid: 'member-key', requesterKey: 'member-key' });
    expect(seen.named).toEqual(['member-key', 'member-key']);
    expect(seen.sent).toEqual(['nkn-address']);
  });

  it('without a proven key it is not looked at', async () => {
    const { seen, handle } = host();
    await handle('nkn-address', REQUEST, { via: 'nkn' });
    expect(seen).toEqual({ asked: [], sent: [], named: [] });
  });

  it('over a relay the address stays the name', async () => {
    const { seen, handle } = host();
    await handle('member-key', REQUEST, { signer: 'member-key', via: 'relay' });
    expect(seen.asked[0]).toMatchObject({ requesterWebid: 'member-key', requesterKey: 'linked-member-key' });
    expect(seen.named).toEqual(['member-key', 'member-key']);
  });
});

describe('a persona asks over NKN only for a circle that can reach it afterwards: one with a pod', () => {
  it.each([
    ['a pod', { podBacked: true }, 'nkn-admin'],
    ['no pod', {}, undefined],
    ['a pod, with members on a relay too', { podBacked: true, relayUrl: 'wss://relay.test' }, 'nkn-admin'],
  ])('%s', async (_what, invite, at) => {
    const pendingMap = new Map(); const opts = [];
    const send = makeSendGroupRedeemRequest({
      circleSelfFor: () => ({ sendAs: 'persona-key' }), pendingMap, timeoutMs: 1000,
      sendPeer: async (_addr, payload, o) => { opts.push(o); queueMicrotask(() => pendingMap.get(payload.requestId)?.resolve({ ok: true })); return { delivered: true }; },
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    await send({ adminPeerAddr: 'admin', groupId: 'c', code: 'ABC', nknAddr: 'nkn-admin', ...invite });
    expect(opts[0].nknAddr).toBe(at);
  });
});

describe('makeHandleGroupRedeemRequest', () => {
  it('throws when deps missing', () => {
    expect(() => makeHandleGroupRedeemRequest({})).toThrow(/callSkill required/);
    expect(() => makeHandleGroupRedeemRequest({ callSkill: vi.fn() })).toThrow(/sendPeer required/);
  });

  it('an answer that never settles is bounded: the admit still follows, and a line names it', async () => {
    const warns = [];
    const onAdmitted = vi.fn(async () => {});
    const d = reqDeps({
      sendPeer: vi.fn(() => new Promise(() => {})),   // the joiner's address leads nowhere: the send never settles
      onAdmitted,
      replyBoundMs: 20,
      logger: { info: () => {}, warn: (...a) => warns.push(a.join(' ')), error: () => {} },
    });
    const handle = makeHandleGroupRedeemRequest(d);
    await handle('peer-A', validRequest());
    expect(onAdmitted).toHaveBeenCalledWith({ circleId: 'g-1', newMemberWebid: 'peer-A' });
    expect(warns.some((w) => /\[group-redeem\] the answer to peer-A/.test(w)), `a line names the stuck answer — got ${JSON.stringify(warns)}`).toBe(true);
  });

  it('the answer speaks as the circle\'s self (a persona\'s key, the one its invite names); the default self names none', async () => {
    const asPersona = reqDeps({ sendAsFor: (gid) => (gid === 'g-1' ? 'persona-chat-key' : null) });
    await makeHandleGroupRedeemRequest(asPersona)('peer-A', validRequest());
    const [to, body, opts] = asPersona.sendPeer.mock.calls[0];
    expect([to, body.subtype, opts]).toEqual(['peer-A', 'group-redeem-response', { sendAs: 'persona-chat-key' }]);
    const asDefault = reqDeps({ sendAsFor: () => null });
    await makeHandleGroupRedeemRequest(asDefault)('peer-A', validRequest());
    expect(asDefault.sendPeer.mock.calls[0]).toHaveLength(2);
  });

  it('an answer the send reports as not delivered gets a line', async () => {
    const warns = [];
    const d = reqDeps({
      sendPeer: vi.fn(async () => ({ held: true, delivered: false, reason: 'unknown-address' })),
      logger: { info: () => {}, warn: (...a) => warns.push(a.join(' ')), error: () => {} },
    });
    await makeHandleGroupRedeemRequest(d)('peer-A', validRequest());
    expect(warns.some((w) => /\[group-redeem\] the answer to peer-A.*unknown-address/.test(w)), JSON.stringify(warns)).toBe(true);
  });

  it('the admin\'s bound on its answer is under the joiner\'s wait (one fact, two layers: pinned together)', () => {
    expect(REDEEM_REPLY_BOUND_MS).toBeLessThan(REDEEM_WAIT_MS);
  });

  it('drops requests missing required fields', async () => {
    const d = reqDeps();
    const handle = makeHandleGroupRedeemRequest(d);
    await handle('peer-A', { requestId: 'r' });
    expect(d.callSkill).not.toHaveBeenCalled();
  });

  it('verifies code + sends OK response + hands over circle addresses on success', async () => {
    const d = reqDeps();
    const handle = makeHandleGroupRedeemRequest(d);
    await handle('peer-A', validRequest({ shareCard: true, peerDisplay: 'Anne' }));
    expect(d.callSkill).toHaveBeenCalledWith('pinboard', 'verifyMembershipCodeForPeer',
      expect.objectContaining({
        groupId: 'g-1', code: 'JOIN-XYZ',
        requesterWebid: 'peer-A',
        shareCard: true, peerDisplay: 'Anne',
      }));
    expect(d.sendPeer).toHaveBeenCalledWith('peer-A', expect.objectContaining({
      subtype: 'group-redeem-response', ok: true,
    }));
    // Microtask flush so the fire-and-forget hand-over settles.
    await new Promise((r) => setTimeout(r, 0));
    expect(d.propagateCircleAddresses).toHaveBeenCalledWith({ circleId: 'g-1', newMemberWebid: 'peer-A' });
  });

  it('registers its ONE person-key reply BEFORE sending it: the answer for a proven request, the refusal otherwise, nothing for garbage', async () => {
    const order = [];
    const inviteExchange = {
      answerProvenRequest: vi.fn((a) => order.push(`answer:${a}`)),
      refuseParsedRequest: vi.fn((a) => order.push(`refusal:${a}`)),
    };
    const sendPeer = vi.fn(async () => { order.push('send'); });
    await makeHandleGroupRedeemRequest(reqDeps({ inviteExchange, sendPeer }))('peer-A', validRequest());
    expect(order).toEqual(['answer:peer-A', 'send']);

    order.length = 0;
    await makeHandleGroupRedeemRequest(reqDeps({ inviteExchange, sendPeer, callSkill: vi.fn(async () => ({ error: 'invalid code' })) }))('peer-B', validRequest());
    expect(order).toEqual(['refusal:peer-B', 'send']);

    order.length = 0;
    await makeHandleGroupRedeemRequest(reqDeps({ inviteExchange, sendPeer }))('peer-C', { requestId: 'r' });
    expect(order, 'a malformed request is turned away and earns no reply').toEqual([]);
  });

  it('a refusal the circle knows goes back as its code', async () => {
    const d = reqDeps({ callSkill: vi.fn(async () => ({ error: 'invalid-or-expired-code' })) });
    const handle = makeHandleGroupRedeemRequest(d);
    await handle('peer-A', validRequest());
    expect(d.sendPeer).toHaveBeenCalledWith('peer-A', expect.objectContaining({
      subtype: 'group-redeem-response', error: 'invalid-or-expired-code',
    }));
    expect(d.propagateCircleAddresses).not.toHaveBeenCalled();
  });

  it('ANY other refusal, or a thrown error, goes back as the one catch-all code: never its text on the wire', async () => {
    for (const callSkill of [vi.fn(async () => ({ error: 'invalid code' })), vi.fn(async () => { throw new Error('db down at /var/x'); })]) {
      const d = reqDeps({ callSkill });
      await makeHandleGroupRedeemRequest(d)('peer-A', validRequest());
      const sent = d.sendPeer.mock.calls[0][1];
      expect(sent).toMatchObject({ subtype: 'group-redeem-response', error: 'join-refused' });
      expect(JSON.stringify(sent)).not.toMatch(/db down|invalid code/);
    }
  });
});

describe('makeHandleGroupRedeemResponse', () => {
  it('throws when pendingMap missing', () => {
    expect(() => makeHandleGroupRedeemResponse({})).toThrow(/pendingMap required/);
  });

  it('resolves the pending entry by requestId + deletes it', () => {
    const resolve = vi.fn();
    const pendingMap = new Map([['r-1', { resolve }]]);
    const handle = makeHandleGroupRedeemResponse({ pendingMap });
    handle('peer-A', { requestId: 'r-1', ok: true, codeId: 'c' });
    expect(resolve).toHaveBeenCalledWith({ requestId: 'r-1', ok: true, codeId: 'c', repliedBy: 'peer-A' });   // the reply's verified sender rides along
    expect(pendingMap.has('r-1')).toBe(false);
  });

  it('clears the entry timer when present', () => {
    const resolve = vi.fn();
    const clearTimer = vi.spyOn(globalThis, 'clearTimeout');
    const timer = setTimeout(() => {}, 99999);
    const pendingMap = new Map([['r-1', { resolve, timer }]]);
    const handle = makeHandleGroupRedeemResponse({ pendingMap });
    handle('peer-A', { requestId: 'r-1', ok: true });
    expect(clearTimer).toHaveBeenCalledWith(timer);
    clearTimer.mockRestore();
    clearTimeout(timer);
  });

  it('warns + drops responses with no pending entry', () => {
    const warn = vi.fn();
    const pendingMap = new Map();
    const handle = makeHandleGroupRedeemResponse({ pendingMap, logger: { warn } });
    handle('peer-A', { requestId: 'mystery' });
    expect(warn).toHaveBeenCalled();
  });
});

describe('makeSendGroupRedeemRequest — Phase 4 (#271)', () => {
  it('throws when deps missing', () => {
    expect(() => makeSendGroupRedeemRequest({})).toThrow(/sendPeer required/);
    expect(() => makeSendGroupRedeemRequest({ sendPeer: vi.fn() })).toThrow(/pendingMap required/);
  });

  it('rejects when peer transport is not connected', async () => {
    const pendingMap = new Map();
    const send = makeSendGroupRedeemRequest({
      sendPeer:        vi.fn(),
      isPeerConnected: () => false,
      pendingMap,
    });
    await expect(send({ adminPeerAddr: 'app.x', groupId: 'g', code: 'C' }))
      .rejects.toThrow(/Peer transport not connected/);
  });

  it('sends the envelope + resolves when the handler completes the entry', async () => {
    const sendPeer = vi.fn(async () => {});
    const pendingMap = new Map();
    const handleResponse = makeHandleGroupRedeemResponse({ pendingMap });
    const send = makeSendGroupRedeemRequest({
      sendPeer,
      isPeerConnected: () => true,
      pendingMap,
    });

    const pending = send({
      adminPeerAddr: 'app.alice', groupId: 'g-1', code: 'JOIN-XYZ',
      shareCard: true, peerDisplay: 'Bob',
    });

    // Verify envelope structure.
    await new Promise((r) => setTimeout(r, 0)); // let sendPeer settle
    expect(sendPeer).toHaveBeenCalledWith('app.alice', expect.objectContaining({
      subtype:    'group-redeem-request',
      groupId:    'g-1',
      code:       'JOIN-XYZ',
      shareCard:  true,
      peerDisplay: 'Bob',
    }), { guarantee: 'now', scope: { requireAliasCapable: true } });

    // Simulate inbound response.
    const [[entry]] = [[...pendingMap.entries()]];
    const requestId = entry[0];
    handleResponse('app.alice', { requestId, ok: true, codeId: 'c-1', validUntil: 9999 });

    const r = await pending;
    expect(r).toEqual({ requestId, ok: true, codeId: 'c-1', validUntil: 9999, repliedBy: 'app.alice' });
    expect(pendingMap.size).toBe(0);
  });

  it('rejects with timeout when no response arrives', async () => {
    vi.useFakeTimers();
    const sendPeer = vi.fn(async () => {});
    const pendingMap = new Map();
    const send = makeSendGroupRedeemRequest({
      sendPeer, isPeerConnected: () => true, pendingMap,
      timeoutMs: 1000,
    });
    const pending = send({ adminPeerAddr: 'app.x', groupId: 'g', code: 'C' });
    // Need to wait for await sendPeer + the next microtask.
    await Promise.resolve(); await Promise.resolve();
    vi.advanceTimersByTime(1100);
    await expect(pending).rejects.toThrow(/did not respond within/);
    expect(pendingMap.size).toBe(0);
    vi.useRealTimers();
  });

  it('rejects + cleans up when sendPeer throws', async () => {
    const pendingMap = new Map();
    const send = makeSendGroupRedeemRequest({
      sendPeer:        vi.fn(async () => { throw new Error('NKN down'); }),
      isPeerConnected: () => true,
      pendingMap,
    });
    await expect(send({ adminPeerAddr: 'app.x', groupId: 'g', code: 'C' }))
      .rejects.toThrow(/^Failed to reach admin: NKN down$/);
    expect(pendingMap.size).toBe(0);
  });
});

describe('W10 — the admin\'s display rides back on the redeem reply (2026-08-29)', () => {
  it('carries confirmedByDisplay when the admin has a handle in this circle', async () => {
    const d = reqDeps({ ownDisplayFor: vi.fn(async () => 'nieuwe-buur') });
    const handle = makeHandleGroupRedeemRequest(d);
    await handle('peer-A', validRequest({ peerDisplay: 'handletest' }));
    expect(d.sendPeer).toHaveBeenCalledWith('peer-A', expect.objectContaining({
      subtype: 'group-redeem-response', ok: true, confirmedByDisplay: 'nieuwe-buur',
    }));
  });

  it('omits the field when there is none — a missing name is a missing field, never a failed join', async () => {
    const d = reqDeps({ ownDisplayFor: vi.fn(async () => null) });
    const handle = makeHandleGroupRedeemRequest(d);
    await handle('peer-A', validRequest());
    const [, reply] = d.sendPeer.mock.calls[0];
    expect(reply.ok).toBe(true);
    expect('confirmedByDisplay' in reply).toBe(false);
  });

  it('by default reads its OWN roster row by per-circle address (the same row the members list shows)', async () => {
    const callSkill = vi.fn(async (app, op) => {
      if (op === 'verifyMembershipCodeForPeer') return { codeId: 'c-1', validUntil: 9999999999 };
      if (op === 'listGroupMembers') return { members: [
        { webid: 'me', handle: 'nieuwe-buur', circleAddress: 'addr-me' },
        { webid: 'peer-A', handle: null, circleAddress: 'addr-A' },
      ] };
      return {};
    });
    const d = reqDeps({ callSkill, circleAddressFor: () => 'addr-me' });
    const handle = makeHandleGroupRedeemRequest(d);
    await handle('peer-A', validRequest());
    const [, reply] = d.sendPeer.mock.calls[0];
    expect(reply.confirmedByDisplay).toBe('nieuwe-buur');
  });
});
