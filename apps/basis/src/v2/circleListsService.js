/**
 * A CIRCLE'S LISTS SERVICE OVER THE AGENT'S CIRCLE STORE: the one composition every shell uses, so it cannot drift.
 *
 * The lists, the share ops and the share screen read and write the store the circle's members sync
 * (`agent.circleStoreFor`), never a store of their own. A write from outside the lists' own ops (a share) first opens the
 * circle (`agent.ensureCircleSync`): a circle whose sync never ran (a share made during boot, before the reopen reached
 * it, or into a circle whose reopen failed) would otherwise keep the write on this device.
 *
 * `agentOf` is read lazily: a shell builds the service before its agent is up, and a store asked for then is refused
 * by the lists service ("no store"), which the share ops answer as 'no-stores'.
 */
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { openCircleForWrite } from './circleWriteOpen.js';

/**
 * @param {() => ({ circleStoreFor?: Function, circleStorePeek?: Function, ensureCircleSync?: Function }|null)} agentOf
 * @returns {ReturnType<typeof makeCircleLists>}
 */
export function circleListsOverAgent(agentOf) {
  const agent = () => (typeof agentOf === 'function' ? agentOf() : null);
  return makeCircleLists({
    storeFor: (circleId) => agent()?.circleStoreFor?.(circleId),
    // a read looks, it never builds: a store built before its medium exists would run over the wrong backing
    peekStoreFor: (circleId) => agent()?.circleStorePeek?.(circleId) ?? null,
    // a circle left or removed from is refused; any other is opened (its sync)
    openForWrite: (circleId) => openCircleForWrite({ circleId, callSkill: agent()?.callSkill, exitOf: agent()?.circleExitOf, ensureCircleSync: agent()?.ensureCircleSync }),
  });
}
