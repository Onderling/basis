/**
 * THE CREATE MINTS THE ID (foundingFacts.js `mintAtCreate`, the agent's createGroupV2 seam): given no id it mints one for
 * the persona handed, binds that persona before anything is said, and gives the circle back to the default when the
 * create fails. An id given is taken as it is. What only the seam reads (`personaId`, `idPrefix`, `relayUrl`) never
 * reaches pinboard.
 */
import { describe, it, expect, vi } from 'vitest';
import { mintAtCreate } from '../../src/v2/foundingFacts.js';

const seams = ({ mintOk = true, bindOk = true } = {}) => ({
  mint: vi.fn(({ personaId, prefix }) => (mintOk ? { ok: true, circleId: `${prefix}minted-for-${personaId ?? 'default'}` } : { ok: false, reason: 'no-authority' })),
  bind: vi.fn(async () => (bindOk ? { ok: true } : { ok: false, reason: 'already-in-as' })),
});

describe('mintAtCreate', () => {
  it('no id: mints for the default self, binds nothing, and the args carry the id', async () => {
    const d = seams();
    const r = await mintAtCreate({ name: 'Thuis' }, d);
    expect(r.args).toEqual({ name: 'Thuis', groupId: 'minted-for-default' });
    expect(d.bind).not.toHaveBeenCalled();
  });

  it('no id, a persona: mints for it, binds it first (dialling the relay), and strips what only the seam reads', async () => {
    const d = seams();
    const r = await mintAtCreate({ name: 'Werk', personaId: 'p-1', idPrefix: 'pair-', relayUrl: 'ws://relay.test' }, d);
    expect(d.mint).toHaveBeenCalledWith({ personaId: 'p-1', prefix: 'pair-' });
    expect(d.bind).toHaveBeenCalledWith({ circleId: 'pair-minted-for-p-1', personaId: 'p-1', relayUrl: 'ws://relay.test' });
    expect(r.args).toEqual({ name: 'Werk', groupId: 'pair-minted-for-p-1' });
    await r.undo();
    expect(d.bind).toHaveBeenLastCalledWith({ circleId: 'pair-minted-for-p-1', personaId: null });
  });

  it('an id given is taken as it is: nothing minted, nothing bound for the default', async () => {
    const d = seams();
    const r = await mintAtCreate({ groupId: 'cc-help', name: 'Hulp', personaId: 'default' }, d);
    expect(r.args).toEqual({ groupId: 'cc-help', name: 'Hulp' });
    expect(d.mint).not.toHaveBeenCalled();
    expect(d.bind).not.toHaveBeenCalled();
  });

  it('an id given with a persona: nothing minted, the persona still bound before the create', async () => {
    const d = seams();
    const r = await mintAtCreate({ groupId: 'given-1', name: 'Werk', personaId: 'p-1' }, d);
    expect(d.mint).not.toHaveBeenCalled();
    expect(d.bind).toHaveBeenCalledWith({ circleId: 'given-1', personaId: 'p-1', relayUrl: null });
    expect(r.args).toEqual({ groupId: 'given-1', name: 'Werk' });
  });

  it('a mint or a bind that fails creates nothing, and says which', async () => {
    expect(await mintAtCreate({ name: 'x' }, seams({ mintOk: false }))).toEqual({ error: 'circle-id-not-minted: no-authority' });
    expect(await mintAtCreate({ name: 'x', personaId: 'p-1' }, seams({ bindOk: false }))).toEqual({ error: 'persona-not-bound: already-in-as' });
  });
});
