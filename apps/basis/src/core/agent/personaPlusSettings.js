/**
 * What a persona says about the person's own "+", written by their own ops only (both keys are the registry's, so the
 * person-facing property op refuses them): how far the "+" goes (`_plus.ceiling`) and what it sends to a company's
 * model without asking (`_send.unasked`). Each read resolves as any property: the persona's own word, else the general
 * persona's. Collaborators for the agents ops (`profiles.*`).
 */
import {
  PLUS_CEILING_KEY, isPlusCeiling, plusCeilingFor, SENT_UNASKED_KEY, sentUnaskedFor, withSentUnasked, setOwn, resolveProperty,
} from '@onderling/agent-registry';

/** The general persona, whose word every persona inherits. */
const GENERAL = 'default';

/** @param {{ lookup: (id: string) => Promise<object|null>, register: (entry: object) => Promise<any> }} registry */
export function personaPlusSettings(registry) {
  const profilesFor = async (id) => {
    const [self, dflt] = await Promise.all([registry.lookup(id), id === GENERAL ? null : registry.lookup(GENERAL)]);
    const byId = { ...(self ? { [id]: self } : {}), ...(dflt ? { [GENERAL]: dflt } : {}) };
    return (x) => byId[x] ?? null;
  };
  const write = async (id, key, valueFrom) => {
    const cur = await registry.lookup(id);
    if (!cur) return { ok: false, reason: 'no-such-profile' };
    await registry.register({ ...cur, properties: setOwn(cur.properties ?? {}, key, valueFrom()) });
    return { ok: true };
  };
  const general = { defaultProfileId: GENERAL };
  return {
    setPlusCeiling: async ({ profileId, ceiling }) => (isPlusCeiling(ceiling)
      ? write(profileId, PLUS_CEILING_KEY, () => ceiling) : { ok: false, reason: 'invalid-ceiling' }),
    plusCeilingOf: async ({ profileId }) => plusCeilingFor(await profilesFor(profileId), profileId, general),
    sentUnaskedOf: async ({ profileId }) => sentUnaskedFor(await profilesFor(profileId), profileId, general),
    /** `how`: written · without · ask (off the list). From the list in force, so a persona keeps what it inherited. */
    setSentUnasked: async ({ profileId, kind, how }) => {
      const list = resolveProperty(await profilesFor(profileId), profileId, SENT_UNASKED_KEY, general);
      const next = withSentUnasked(list, kind, how === 'ask' ? null : how);
      return next ? write(profileId, SENT_UNASKED_KEY, () => next) : { ok: false, reason: 'invalid-kind' };
    },
  };
}
