#!/usr/bin/env node
/**
 * integration-index.mjs — THE index of the monorepo's real-infrastructure INTEGRATION tests.
 *
 * These are the `*.css.test.js` suites: each needs a live external service — a Community Solid Server, i.e.
 * a REAL pod — and SELF-SKIPS when it is absent (gated on `CSS_URL` + client-credentials). So they never run
 * in the ordinary hermetic suites or in `npm run guards`, which is precisely why they need an index: a gated
 * test that nothing triggers is a test that silently rots (the exact failure mode this repo keeps hitting).
 *
 * This file is the single place that lists them. The runner (`run-integration.mjs` / `npm run
 * test:integration`) triggers them FROM HERE; the guard (`lint-integration-index.mjs`, auto-run by
 * `npm run guards`) FAILS if this list and the on-disk `*.css.test.js` set ever drift.
 *
 * Adding a `*.css.test.js`? Add a row here (the guard reminds you). You write only `file` + `proves`; the
 * workspace to run it in (`pkg`) is DERIVED from the path.
 */
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** The canonical list. `file` is repo-relative; `proves` is one honest line of what the live pod confirms.
 *  `needs.acp` marks a row that can only be judged on an **ACP**-configured server (CSS defaults to WAC);
 *  the runner boots a second CSS for those rather than letting them read red on the wrong model. */
export const INTEGRATION_TESTS = [
  { file: 'packages/pod-client/test/PodClient.css.test.js',            proves: 'PodClient read/write/list against a real CSS pod over Solid-OIDC auth.' },
  { file: 'packages/pod-client/test/SolidPodSource.css.test.js',       proves: 'SolidPodSource (a core.DataSource) read/write/list on a real pod.' },
  { file: 'packages/pod-client/test/sealedPodDataSource.css.test.js',  proves: 'The sealed DataSource: write seals (pod holds ciphertext), read opens plaintext; list + delete. The exact shape the circle cache medium rides.' },
  { file: 'packages/pod-client/test/sharing/sharing.css.test.js',      proves: 'ACP sharing round-trip on a real pod — a grant makes a resource readable to the grantee, and no more.' },
  { file: 'packages/pod-client/test/sharing/acpWriter.css.test.js',    proves: 'Writing ACP access-control resources against a real pod.', needs: { acp: true } },
  { file: 'packages/pod-client/test/sharing/setResourceAccess.css.test.js', proves: 'Setting per-resource access (grant/revoke) on a real pod.' },
  { file: 'packages/oidc-session/test/SolidVault.css.test.js',         proves: 'SolidVault Solid-OIDC (DPoP) client-credentials login + authenticated fetch against a real IdP.' },
  { file: 'packages/pod-onboarding/test/resourceUri.css.test.js',      proves: 'The canonical pod storage-layout URIs resolve against a real pod.' },
  { file: 'apps/basis/test/circlePodProducer.css.test.js',            proves: 'Per-circle producer on a real pod: sealed round-trip + roster growth + survives-restart re-hydration (p2/p3).' },
  { file: 'apps/basis/test/circleKeyFileRace.css.test.js',            proves: 'Two instances of the founder adding members to one circle key file on a real pod at the same moment: every member ends up holding the key (compare-and-swap on the ETag, recompute on a 412).' },
  { file: 'apps/basis/test/circleSealing.css.test.js',                proves: 'Circle group key persists on the pod + sealed content round-trips; leave rotates the key (forward secrecy).' },
  { file: 'apps/basis/test/circlePod2Pod.css.test.js',                proves: 'Cross-pod sealed circle delivery between two separate CSS accounts/pods — a member reads with their OWN auth, so this is also the only proof the circle ACL grant is REAL.', needs: { acp: true } },
  { file: 'apps/basis/test/circlePodGrantToPodWebId.css.test.js',     proves: 'A member named by a roster ref is granted on the pod WebID they joined with: refused before, reads after, refused again when the owner reloads and removes them.', needs: { acp: true } },
  { file: 'apps/basis/test/circleKeyContainerReadOnly.css.test.js',   proves: 'Only the owner writes a circle key file: a member reads it and writes content, but the pod refuses their write to the key container; the owner still rewrites it on a join and a leave.', needs: { acp: true } },
  { file: 'apps/basis-mobile/test/circleTypesPhone.mobile.css.test.js', proves: 'The circle types on the phone: a normal and a shared-pod circle made through the create wizard\'s steps; the member\'s phone gets the post, and the send took the type\'s branch (the fan-out, or the circle\'s pod).', needs: { acp: true } },
  { file: 'apps/basis-mobile/test/podSyncPhone.mobile.css.test.js', proves: 'Pod sync on the phone: Bram\'s phone, away while Anna\'s posted in their shared-pod circle, comes back to the front with no relay and reads the post from the pod (the app\'s own read-back entry, his own per-circle key).', needs: { acp: true } },
  { file: 'apps/basis-mobile/test/circleSealE2E.css.test.js',         proves: 'Mobile circle seal end-to-end against a real pod (the RN-side parity of the basis producer path).' },
  { file: 'apps/companion-node/test/companionAgentProxy.css.test.js', proves: 'The companion proxies a device\'s pod fetches to a real pod (holds no secret); out-of-scope is denied; revoke kills the grant.' },
  { file: 'apps/basis/test/registryRestoreOverPod.css.test.js',        proves: 'Journey 5 on a real pod: the registry (a membership + a circle put away) rides the sealed pod medium; a new phone with the phrase finds both; the pod holds neither the circle id nor the mark in clear.' },
  { file: 'apps/basis/test/v2/settingsPodMedium.css.test.js',          proves: 'The parameter register self-sealed settings on a real pod: an agent-scope value round-trips, ciphertext at rest (fp1), a second device (same owner-seed) opens it, a stranger is denied.' },
];

/** The workspace a test runs in — the `apps/<x>` or `packages/<x>` prefix of its path. */
export function pkgOf(file) {
  return file.split('/').slice(0, 2).join('/');
}

/** Every `*.css.test.js` on disk (repo-relative, sorted) — the truth the index must match. */
export function discoverCssTests(root = ROOT) {
  const out = [];
  const skip = new Set(['node_modules', '.git', '_archive']);
  (function walk(dir) {
    let names;
    try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (skip.has(name)) continue;
      const full = path.join(dir, name);
      let st; try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) walk(full);
      else if (name.endsWith('.css.test.js')) out.push(path.relative(root, full));
    }
  })(root);
  return out.sort();
}
