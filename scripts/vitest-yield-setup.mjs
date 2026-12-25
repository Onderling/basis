// Setup file for the guards' own self-tests (vitest.config.mjs at the root). Before each test, give the event loop
// one full turn.
//
// Why: vitest's test worker reports each test to the main process over an RPC whose reply timer is a fixed 60 s
// (birpc's DEFAULT_TIMEOUT; vitest 3 passes none and has no option for it). The worker can only read the reply when
// its event loop turns, and vitest's runner goes from one synchronous test to the next without a turn. So the
// synchronous work of a whole FILE (an execSync of a guard here, a git call there) counted against that 60 s. On a
// loaded machine a file passed it and the run died with `Timeout calling "onTaskUpdate"` and no failing test.
// setImmediate resolves in the check phase, after the poll phase that reads the reply, so with this the 60 s
// bounds one synchronous test, not a file. A single test that blocks past 60 s still fails the run, as it should:
// such a test spawns its child async (health.test.mjs does).
import { beforeEach } from 'vitest';

beforeEach(() => new Promise((resolve) => setImmediate(resolve)));
