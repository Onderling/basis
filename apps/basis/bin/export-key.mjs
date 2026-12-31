#!/usr/bin/env node
/**
 * export-key — the admin's key for the household's sealed export files, set and opened ON THE BOX.
 *
 * Never through a chat: a bot's chat passes through Telegram's servers and the bot's own thread memory. Run it in the
 * bot's container (`docker exec -it <container> node apps/basis/bin/export-key.mjs …`); the passphrase is typed,
 * not echoed, and never written down by this script.
 *
 *   export-key.mjs set    [--data-dir /data/assistant]                make the key from a passphrase (asked twice)
 *   export-key.mjs unlock [--data-dir …] [--from <export file name>]  open the key for the next /import (one hour)
 *   export-key.mjs lock   [--data-dir …]                              close it again now
 *
 * `set` keeps only the key's PUBLIC half plus its passphrase-sealed secret (`export-key.json`): the box can seal every
 * night, not open. `unlock --from` opens the key a FILE carries — the way back on a new box, from an old export.
 *
 * The admin's SCREEN does `set` and `unlock` too (the `assistant-export-key-*` ops, each after a yes in their private
 * chat; walked in `test-browser/screen-export-key-box.spec.js`), over the same core (`src/v2/exportKeyFile.js`). This
 * script stays for a box without a screen, and for `unlock --from` and `lock`.
 */
import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createExportKeyFile, MIN_PASSPHRASE } from '../src/v2/exportKeyFile.js';
import { isExportName } from '../src/v2/householdExportShelf.js';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'data-dir': { type: 'string', default: '/data/assistant' }, from: { type: 'string' } } });
const dataDir = path.resolve(values['data-dir']);
// the same set / unlock / lock the admin's screen uses (`exportKeyFile.js`), over this box's files
const exportKey = createExportKeyFile({
  files: {
    read: (name) => { try { return readFileSync(path.join(dataDir, name), 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return null; throw e; } },
    write: (name, text) => writeFileSync(path.join(dataDir, name), text, { mode: 0o600 }),
    remove: (name) => rmSync(path.join(dataDir, name), { force: true }),
  },
});

/** Ask with what is typed shown (a yes/no). */
function askPlain(question) {
  return new Promise((resolve) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); rl.question(question, (x) => { rl.close(); resolve(x); }); });
}

/** Ask without echoing what is typed. */
function ask(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

const cmd = positionals[0];
if (cmd === 'set') {
  if (exportKey.unreadable()) {
    console.log('export-key: the key file on this box cannot be read (made by a newer version, or damaged). A new key replaces it; files sealed with the old key still open with their own passphrase (unlock --from <file>).');
    if ((await askPlain('Replace it? Type yes: ')).trim().toLowerCase() !== 'yes') { console.log('export-key: nothing changed.'); process.exit(0); }
  } else if (exportKey.exists()) {
    console.log('export-key: a key is already set. Files sealed with it keep needing ITS passphrase (unlock --from <file>); a new key seals only the files from now on.');
    if ((await askPlain('Replace it? Type yes: ')).trim().toLowerCase() !== 'yes') { console.log('export-key: nothing changed.'); process.exit(0); }
  }
  const a = await ask(`Passphrase for the household export (at least ${MIN_PASSPHRASE} characters): `);
  if (a.length < MIN_PASSPHRASE) { console.error(`export-key: at least ${MIN_PASSPHRASE} characters; nothing changed.`); process.exit(1); }
  const b = await ask('The same again: ');
  if (a !== b) { console.error('export-key: the two do not match; nothing changed.'); process.exit(1); }
  await exportKey.set(a);   // an old key left unlocked does not stay
  console.log(`export-key: set. Each night's export is sealed from now on. Keep the passphrase OFF this box: without it no sealed file opens.`);
} else if (cmd === 'unlock') {
  let source = null;
  if (values.from) {
    // the shelf's own name check (nightly and pre-update files alike), never a pattern of this script's own
    if (!isExportName(values.from)) { console.error('export-key: --from takes a file name from /exports'); process.exit(2); }
    source = JSON.parse(readFileSync(path.join(dataDir, 'exports', values.from), 'utf8'));
  } else if (!exportKey.exists()) { console.error('export-key: no key set here; use --from <file> to open the key an export carries'); process.exit(2); }
  const pass = await ask('Passphrase: ');
  try {
    const r = await exportKey.unlock(pass, { source });
    if (!r.ok) { console.error(`export-key: ${r.reason === 'wrong-passphrase' ? 'that passphrase does not open this key' : r.reason === 'key-unreadable' ? 'the key file on this box cannot be read; set a new key, or unlock --from <file>' : r.reason}`); process.exit(1); }
    console.log('export-key: unlocked — it closes after the next /import, or by itself within the hour. `lock` closes it now.');
  } catch (e) {
    console.error(`export-key: ${e?.message ?? e}`);
    process.exit(1);
  }
} else if (cmd === 'lock') {
  exportKey.lock();
  console.log('export-key: locked.');
} else {
  console.error('usage: export-key.mjs set | unlock [--from <file>] | lock   [--data-dir <dir>]');
  process.exit(2);
}
