// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * Me → Scan / `/scan-qr`: the route table names DECLARED targets (`SCAN_TARGETS`); each shell's per-id painter map
 * (`SCAN_PAINTERS`) — the one shell-side piece, composition — must name every one of them, so a new declared target
 * cannot be scanned into silence. Pairing asks only what the code does not say (the circle, picked from the person's own;
 * none asked with one) through the shared `opFormOrRun`; the shells paint its form.
 * Source text: the RN screen cannot render under vitest, and both maps are module-local by design.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCAN_TARGETS } from '../../src/v2/scanRoute.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const SHELLS = {
  web: read('../../web/v2/circleApp.js'),
  mobile: read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js'),
};
const mapOfAny = (src) => {
  const at = src.indexOf('const SCAN_PAINTERS = {');
  const end = src.indexOf('\n};\n', at) > -1 && src.indexOf('\n};\n', at) < (src.indexOf('\n  };\n', at) > -1 ? src.indexOf('\n  };\n', at) : Infinity)
    ? src.indexOf('\n};\n', at) : src.indexOf('\n  };\n', at);
  return at > -1 ? src.slice(at, end) : '';
};

describe('every declared scan target has a painter in each shell', () => {
  for (const [shell, src] of Object.entries(SHELLS)) {
    const map = mapOfAny(src);
    it(`${shell}: SCAN_PAINTERS names every declared target`, () => {
      expect(map, `${shell} has no SCAN_PAINTERS`).not.toBe('');
      for (const t of Object.values(SCAN_TARGETS)) {
        if (t.kind === 'not') continue;   // deliberately not routed: its words are said (scanSayKey) before any painter
        const key = /^[A-Za-z_$][\w$]*$/.test(t.id) ? `${t.id}:` : `'${t.id}':`;
        expect(map, `${shell}: no painter entry for ${t.id}`).toContain(key);
      }
    });
    it(`${shell}: pairing is painted — the shared form-or-run decides, the shell paints only the form`, () => {
      expect(map).not.toMatch(/pairCirclePeer:\s*null,/);
      expect(map).toMatch(/pairCirclePeer:[^\n]*/);
      expect(src).toMatch(/opFormOrRun\(/);
      expect(src).not.toMatch(/circle\.scan\.pair_held/);
    });
  }
  it('mobile: the op form opens from the shared decision, its pick one button per choice', () => {
    expect(SHELLS.mobile).toMatch(/<OpPageModal visible appOrigin=\{scanForm\.target\.app\}[^\n]*spec=\{scanForm\.form\} choices=\{scanForm\.choices\}/);
    const modal = read('../../../basis-mobile/src/screens/v2/OpPageModal.js');
    expect(modal).toMatch(/f\.pickerSource && choices\?\.\[f\.name\]\?\.length/);
    // a pick sends the form when it is the form's one question (a scan form's lone picker), through the shared rule
    expect(modal).toMatch(/onPress=\{\(\) => \(pickSends\(f\.name, c\.id\) \? submit\(\{ \[f\.name\]: c\.id \}\) : setValues/);
    expect(modal).toMatch(/const pickSends = \(name, id\) => pickSubmits\(spec, /);
  });
  it('mobile: ONE scanner mount, in the overlay painted beside every view', () => {
    const m = SHELLS.mobile;
    expect((m.match(/<QrScannerModal /g) ?? []).length).toBe(1);
    expect(m).toMatch(/const scanOverlays = \(\n\s*<>\n\s*<QrScannerModal visible=\{joinScanOpen\}[^\n]*onResult=\{onScan\}/);
    expect(m).toMatch(/\{page\}\n\s*\{scanOverlays\}/);
  });
  it("the scanner itself speaks the shared words: one 'unknown' key and one paste placeholder on both shells", () => {
    const scanner = read('../../../basis-mobile/src/rn/QrScannerModal.js');
    // the words for a code that opens nothing come from the router's one answer (scanSayKey: 'scan_qr.scan_unknown', …)
    expect(scanner).toMatch(/const say = scanSayKey\(r\);\n\s*if \(say\) \{ setHint\(t\(say\)\); return; \}/);
    expect(scanner).toMatch(/t\('circle\.scan\.paste_placeholder'\)/);
    expect(scanner).not.toMatch(/chat\.scan_unknown/);
    expect(SHELLS.web).toMatch(/t\('scan_qr\.scan_unknown'\)/);
  });
  it("web: scanQr's seam is the paste prompt, through the route table", () => {
    expect(SHELLS.web).toMatch(/openQrScanner: \(\) => \{[^\n]*takeScannedText\(v\)/);
    expect(SHELLS.web).toMatch(/const r = routeScan\(text, \{ for: purpose \}\);/);
  });
});
