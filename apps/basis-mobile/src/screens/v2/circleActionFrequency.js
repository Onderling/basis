// The one action-frequency store of the app, shared by the launcher and CircleDetailScreen.js.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createActionFrequencyStore, actionFrequencyIo } from '@onderling-app/basis';
import { onShellContentSeal } from '../../../../basis/src/v2/localStoreSeal.js';   // every local store seals at rest — one shared call, web ≡ mobile

// D1 (§5A) — per-circle action-frequency counter behind the quickActions
// row.  Module singleton (shared across circle opens), hydrated once from
// AsyncStorage and persisting its snapshot on every bump.  In-memory reads
// work before hydration completes (just yield the default feature order).
// The snapshot is SEALED at rest (which ops the person uses: ledger L1083); it is read once the content key exists and
// merged in without a write (the store no longer re-persists what it just read).
const actionFrequencyStorage = actionFrequencyIo(AsyncStorage);
const actionFrequency = createActionFrequencyStore({}, { onChange: (snap) => { actionFrequencyStorage.save(snap); } });
onShellContentSeal(() => { actionFrequencyStorage.load().then((snap) => actionFrequency.merge(snap)).catch(() => {}); });

export { actionFrequency };
