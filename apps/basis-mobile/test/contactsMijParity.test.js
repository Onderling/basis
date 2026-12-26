/**
 * Contacts and Me on the phone (web twin: apps/basis/test/v2/contactsMijSweep.dom.test.js): "Persoon toevoegen" opens
 * Me's Scan; the row line is the shared one (trust as its word); Me without a handle says "Nog geen naam"; the agents
 * rows are plain lines; "this device" gets the phone's own name. RN cannot render under Vitest, so this reads the source.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (f) => readFileSync(resolve(__dirname, `../src/screens/v2/${f}`), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const contacts = read('ContactsScreen.js');
const launcher = read('CircleLauncherScreen.js');
const view = read('CircleScreenView.js');
const profile = read('CircleProfileScreen.js');

describe('Contacts and Me on the phone', () => {
  it('ONE add button: pasted or scanned, routed as the Contacts add field, handed to the host\'s painters', () => {
    expect(contacts).not.toMatch(/contacts-add-person/);
    // the window the manifest declares; its field is the router's Contacts add field (shared addFieldVerdict)
    expect(contacts).toMatch(/addWindowFor\(basisManifest, 'contacts'\)/);
    expect(contacts).toMatch(/<AddWindow decl=\{addWindow\}/);
    expect(contacts).toMatch(/forKind=\{addWindow\?\.field\?\.for \?\? 'contacts-add'\}/);
    expect(read('AddWindow.js')).toMatch(/addFieldVerdict\(text, f\.for\)/);
    expect(contacts).not.toMatch(/globalThis\.prompt|contacts-add-input/);
    expect(launcher).toMatch(/onRouted=\{onScan\}/);
  });
  it('the row line is the shared one', () => {
    // the row (name, the contactRowMeta line, unread) comes from the shared contactRowView
    expect(contacts).toMatch(/contactRowView\(c, \{ unread \}, t\)/);
    expect(contacts).not.toMatch(/function rosterMeta/);
  });
  it('Me: "Nog geen naam"; agents rows plain; this device by the phone\'s name', () => {
    expect(view).toMatch(/block\.content\?\.name \|\| t\('circle\.profile\.no_name_yet'\)/);
    expect(view).toMatch(/style=\{styles\.agentRow\} testID=\{`mij-agent-/);
    expect(launcher).toMatch(/deviceName: \(\) => Constants\.deviceName \?\? null/);
    expect(profile).toMatch(/deviceName: \(\(\) => \{ try \{ return sources\.deviceName\?\.\(\)/);
  });
});
