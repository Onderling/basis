/**
 * WHICH APPS' CAPABILITIES A CIRCLE BINDS: the one scope the circle's capability gate refuses by, and so the one the
 * person's own rows ("What you take part in") and the join and recipe consent offer. An app is on when its surfaces are
 * on in the circle's settings (`policy.features`, read through `isAppSurfaceEnabled`; an app without a feature, the
 * circle's own core, is always on). `policy.apps` narrows what the circle's assistant picks from, not what a member may
 * do, so it is not read here.
 */
import { isAppSurfaceEnabled } from './appFeature.js';
import { isFeatureEnabled } from './circlePolicy.js';

/** Whether this circle's gate binds this app's capabilities. */
export function circleAppOn(app, policy) {
  return isAppSurfaceEnabled(app, policy ?? {}, isFeatureEnabled);
}

/** The apps of these manifest sources that the circle binds, in the sources' order. */
export function circleCapabilityApps(sources, policy) {
  const apps = [];
  for (const s of Array.isArray(sources) ? sources : []) {
    const app = s?.manifest?.app;
    if (app && !apps.includes(app) && circleAppOn(app, policy)) apps.push(app);
  }
  return apps;
}
