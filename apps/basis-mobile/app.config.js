/**
 * The dynamic Expo config over app.json: the one thing it adds is the version the build was made from
 * (`extra.appVersion`, from the tree's exact clean tag; see appVersion.cjs). Everything else is app.json's.
 */
const { resolveAppVersion } = require('./appVersion.cjs');
const { assertSeededCardAllowed } = require('./e2eCardGuard.cjs');
const { assertReleaseRelayIsTls } = require('./releaseRelayGuard.cjs');

module.exports = ({ config }) => {
  // the e2e maker's test card is refused in any build not marked e2e: a person's feedback never goes to a test identity
  assertSeededCardAllowed(process.env);
  // a build signed with the release key refuses plain text: its relay must be wss:// (releaseRelayGuard.cjs)
  assertReleaseRelayIsTls(process.env);
  // only a version that IS one: Expo's merge turns `appVersion: null` (a dirty tree) into `{}`, which every reader then
  // printed as "[object Object]"; without the key they say "dev"
  const appVersion = resolveAppVersion();
  return {
    ...config,
    extra: { ...(config.extra ?? {}), ...(typeof appVersion === 'string' && appVersion ? { appVersion } : {}) },
  };
};
