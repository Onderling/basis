/**
 * circleMyData — the S5 "My data" screen. @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';
import { renderCircleMyData } from '../web/v2/circleMyData.js';
import { settingsGroupFor } from '../src/v2/settingsHome.js';
import { basisManifest as settingsManifest } from '../manifest.js';
import nlCircle from '../src/locales/circle.nl.json' with { type: 'json' };
import enCircle from '../src/locales/circle.en.json' with { type: 'json' };
// the Weergave group's sections live on its own screen (under the gear), not the old My data page
// what Weergave held before the regroup now spans Weergave, Meldingen and Assistent: the tests below paint all three
const WEERGAVE = ['appearance', 'notifications', 'assistant'].flatMap((g) => settingsGroupFor(settingsManifest, g).sections.map((x) => x.id));
const CONNECTION = settingsGroupFor(settingsManifest, 'connection').sections.map((x) => x.id);
// the device acts (Apparaten), the way back (Herstel) and where the data lives (Mijn gegevens' pod)
const DEVICES_KEYS = ['devices', 'recovery', 'my-data'].flatMap((g) => settingsGroupFor(settingsManifest, g).sections.map((x) => x.id));

const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);


describe('renderCircleMyData', () => {
  it('shows the pod-local status when not signed in; the relay is on the Verbinding screen, not here', () => {
    const props = { t, podStatus: { signedIn: false }, dataLocation: { relayOperator: 'Onderling', relayUrl: 'wss://relay.example' } };
    const kvsOf = (el) => [...el.querySelectorAll('.cc-mydata__kv')].map((r) => r.querySelector('.cc-mydata__v').textContent);
    const old = kvsOf(renderCircleMyData(document.createElement('div'), { ...props, only: DEVICES_KEYS }));
    expect(old).toContain('circle.mydata.pod_local');
    expect(old.some((v) => v.includes('wss://relay.example'))).toBe(false);
    const connection = kvsOf(renderCircleMyData(document.createElement('div'), { ...props, only: CONNECTION }));
    expect(connection.some((v) => v.includes('Onderling') && v.includes('wss://relay.example'))).toBe(true);
  });

  it('a sign-in that came back failed says so, with its reason; a plain local-only state does not', () => {
    const failed = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS, t, podStatus: { signedIn: false, signInError: 'Client registration failed.' }, onSignIn: () => {} });
    const line = failed.querySelector('.cc-mydata__signin-failed');
    expect(line?.textContent).toBe('circle.mydata.pod_sign_in_failed (Client registration failed.)');
    expect(failed.querySelector('.cc-mydata__signin'), 'the sign-in button stays, to try again').toBeTruthy();
    const plain = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS, t, podStatus: { signedIn: false }, onSignIn: () => {} });
    expect(plain.querySelector('.cc-mydata__signin-failed')).toBeNull();
  });

  it('a webid without a live session: the sign-in has EXPIRED, "Sign in again", the sign-out stays, and the history line says so too', () => {
    const el = renderCircleMyData(document.createElement('div'), {
      only: ['storage', 'history-mirror'], t, podStatus: { signedIn: false, webid: 'https://me.pod/profile' },
      onSignIn: () => {}, onSignOut: () => {},
      historyMirror: { enabled: true, status: null }, onToggleHistoryMirror: () => {},
    });
    const kvs = [...el.querySelectorAll('.cc-mydata__v')].map((v) => v.textContent);
    expect(kvs).toContain('circle.mydata.pod_expired');
    expect(kvs).not.toContain('circle.mydata.pod_local');
    expect(el.querySelector('.cc-mydata__signin')?.textContent).toBe('circle.mydata.pod_sign_in_again');
    expect(el.querySelector('.cc-mydata__signout')).toBeTruthy();
    expect(el.querySelector('[data-role="history-status"]')?.textContent).toBe('circle.mydata.pod_expired');
  });

  it('shows a sign-in button when local-only + wires it to onSignIn', () => {
    const onSignIn = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS, t, podStatus: { signedIn: false }, onSignIn });
    const btn = el.querySelector('.cc-mydata__signin');
    expect(btn).toBeTruthy();
    expect(btn.textContent).toBe('circle.mydata.pod_sign_in');
    btn.click();
    expect(onSignIn).toHaveBeenCalled();
  });

  it('no sign-in button once signed in', () => {
    const el = renderCircleMyData(document.createElement('div'), {
      t, podStatus: { signedIn: true, webid: 'https://me.pod/profile' }, onSignIn: () => {},
    });
    expect(el.querySelector('.cc-mydata__signin')).toBeNull();
  });

  it('shows pod root + signed-in status when on a pod', () => {
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, podStatus: { signedIn: true, webid: 'https://me.pod/profile' },
      dataLocation: { podRoot: 'https://me.pod/' },
    });
    const text = el.textContent;
    expect(text).toContain('circle.mydata.pod_signed_in');
    expect(text).toContain('https://me.pod/');
  });

  it('lists privacy sections + usage metrics', () => {
    const el = renderCircleMyData(document.createElement('div'), {
      t, only: ['privacy', 'usage'],   // Mijn gegevens, under the gear
      privacy: [{ title: 'Encryption', body: 'Messages are sealed before they leave the device.' }],
      metrics: { posts: 4, claims: 1 },
    });
    expect(el.querySelector('.cc-mydata__privacy-title').textContent).toBe('Encryption');
    expect(el.querySelector('.cc-mydata__privacy-body').textContent).toContain('sealed');
    const usage = [...el.querySelectorAll('.cc-mydata__kv')].map((r) => r.textContent).join('|');
    expect(usage).toContain('posts');
    expect(usage).toContain('4');
  });

  it('renders the key-management actions only when their callbacks are wired', () => {
    const bare = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS, t, podStatus: { signedIn: true } });
    expect(bare.querySelector('.cc-mydata__action')).toBeNull();

    const onViewMnemonic = vi.fn(); const onRestore = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, podStatus: { signedIn: true }, onViewMnemonic, onRestore,
    });
    el.querySelector('.cc-mydata__mnemonic').click();
    el.querySelector('.cc-mydata__restore').click();
    expect(el.querySelector('.cc-mydata__backup'), 'the export-only backup is gone').toBeNull();
    expect(onViewMnemonic).toHaveBeenCalled();
    expect(onRestore).toHaveBeenCalled();
  });

  it('the pod: signed in, "Pod loskoppelen" disconnects it (web ≡ phone, 2026-11-20); signed out, no such button', () => {
    const onSignOut = vi.fn();
    const on = renderCircleMyData(document.createElement('div'), { only: ['storage'], t, podStatus: { signedIn: true, webid: 'w' }, onSignOut });
    const out = on.querySelector('.cc-mydata__signout');
    expect(out?.textContent).toBe('circle.mydata.pod_signout');
    out.click();
    expect(onSignOut).toHaveBeenCalled();
    expect(renderCircleMyData(document.createElement('div'), { only: ['storage'], t, podStatus: { signedIn: false }, onSignOut }).querySelector('.cc-mydata__signout')).toBeNull();
  });

  it('link a bot: the pasted /koppel link goes to the host (it opens the identity-link sheet); no bot link says so', () => {
    const onLinkBot = vi.fn((text) => text.includes('#koppel-bot='));
    const el = renderCircleMyData(document.createElement('div'), { only: ['bot-link'], t, onLinkBot });
    const open = el.querySelector('.cc-mydata__link-bot');
    expect(open.textContent).toBe('circle.identityLink.open');
    open.click();
    const input = el.querySelector('.cc-mydata__link-bot-input');
    input.value = 'hallo';
    el.querySelector('.cc-mydata__link-bot-go').click();
    expect(el.querySelector('.cc-mydata__link-bot-note').textContent).toBe('circle.identityLink.not_a_link');
    input.value = 'https://app.example/#koppel-bot=abc';
    el.querySelector('.cc-mydata__link-bot-go').click();
    expect(onLinkBot).toHaveBeenLastCalledWith('https://app.example/#koppel-bot=abc');
    expect(el.querySelector('.cc-mydata__link-bot-note').textContent).toBe('');
    expect(renderCircleMyData(document.createElement('div'), { only: ['bot-link'], t }).querySelector('.cc-mydata__link-bot')).toBeNull();
  });

  it('add-a-device: the enroll action renders when wired and fires its callback', () => {
    const onEnroll = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, podStatus: { signedIn: true }, onEnroll,
    });
    el.querySelector('.cc-mydata__enroll').click();
    expect(onEnroll).toHaveBeenCalled();
  });

  it('devices: live rows get a revoke door, tombstones render struck without one', () => {
    const onRevokeDevice = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, podStatus: { signedIn: true }, onRevokeDevice,
      devices: [
        { deviceId: 'dev-1', label: 'telefoon', revoked: false },
        { deviceId: 'dev-2', label: 'verloren', revoked: true },
      ],
    });
    const rows = el.querySelectorAll('.cc-mydata__device');
    expect(rows.length).toBe(2);
    const buttons = el.querySelectorAll('.cc-mydata__device-revoke');
    expect(buttons.length).toBe(1);                      // only the live row
    buttons[0].click();
    expect(onRevokeDevice).toHaveBeenCalledWith('dev-1');
  });

  it('devices: a device without the recovery seal says how to get it (its own data reaches no other device until then)', () => {
    const base = { t, podStatus: { signedIn: true }, onRevokeDevice: vi.fn(), devices: [{ deviceId: 'dev-1', label: 'telefoon', revoked: false }] };
    const without = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS, ...base, devicesNeedPhrase: true });
    expect(without.querySelector('[data-role="devices-needs-phrase"]')?.textContent).toBe('circle.mydata.devices_needs_phrase');
    const withSeal = renderCircleMyData(document.createElement('div'), base);
    expect(withSeal.querySelector('[data-role="devices-needs-phrase"]')).toBe(null);
  });

  it('the history-mirror row: state line reflects off/on/error; the toggle fires the flip', () => {
    const onToggleHistoryMirror = vi.fn();
    const off = renderCircleMyData(document.createElement('div'), {
      t, only: ['history-mirror'], historyMirror: { enabled: false, status: null }, onToggleHistoryMirror,
    });
    expect(off.querySelector('[data-role="history-status"]').textContent).toBe('circle.mydata.history_off');
    const btn = off.querySelector('.cc-mydata__history-toggle');
    expect(btn.textContent).toBe('circle.mydata.history_enable');
    btn.click();
    expect(onToggleHistoryMirror).toHaveBeenCalled();

    const on = renderCircleMyData(document.createElement('div'), {
      t, only: ['history-mirror'], historyMirror: { enabled: true, status: { mirrored: 12, pending: 2, lastError: null } }, onToggleHistoryMirror,
    });
    expect(on.querySelector('[data-role="history-status"]').textContent).toContain('circle.mydata.history_on');
    expect(on.querySelector('[data-role="history-status"]').textContent).toContain('14');   // mirrored + pending
    expect(on.querySelector('.cc-mydata__history-toggle').textContent).toBe('circle.mydata.history_disable');

    const err = renderCircleMyData(document.createElement('div'), {
      t, only: ['history-mirror'], historyMirror: { enabled: true, status: { mirrored: 3, lastError: 'pod weg' } }, onToggleHistoryMirror,
    });
    expect(err.querySelector('[data-role="history-status"]').textContent).toContain('circle.mydata.history_error');

    // absent prop → no section (unchanged surface for hosts that don't pass it)
    const none = renderCircleMyData(document.createElement('div'), { t, only: ['history-mirror'] });
    expect(none.querySelector('[data-role="history-status"]')).toBe(null);
  });

  it('the archive download says at the button that the file cannot be restored in the app yet', () => {
    const onExportHistory = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), {
      t, only: ['history-mirror'], historyMirror: { enabled: false, status: null }, onToggleHistoryMirror: () => {}, onExportHistory,
    });
    const btn = el.querySelector('.cc-mydata__history-export');
    expect(btn.textContent).toBe('circle.mydata.history_export');
    const note = el.querySelector('[data-role="history-export-note"]');
    expect(note, 'nothing in the app reads the file back (archiveSource is test-only): the button must not pass for a backup').toBeTruthy();
    expect(note.textContent).toBe('circle.mydata.history_export_note');
    expect(btn.nextElementSibling, 'the note sits right under the button').toBe(note);
    expect(nlCircle.mydata.history_export_note.text).toBe('Dit bestand kun je nog niet terugzetten in de app.');
    expect(enCircle.mydata.history_export_note.text).toBe('You cannot restore this file in the app yet.');
    const none = renderCircleMyData(document.createElement('div'), {
      t, only: ['history-mirror'], historyMirror: { enabled: false, status: null }, onToggleHistoryMirror: () => {},
    });
    expect(none.querySelector('[data-role="history-export-note"]'), 'no button, no note').toBe(null);
  });

  it('the pod section has a plain switch for the member lists on the pod (off as given; a tick flips it)', () => {
    const onToggle = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), {
      t, only: ['history-mirror'], historyMirror: { enabled: true, status: null }, onToggleHistoryMirror: () => {},
      podMemberLists: { on: false, onToggle },
    });
    const box = el.querySelector('.cc-mydata__pod-member-lists input[type="checkbox"]');
    expect(box, 'the switch is in My data, not only in developer mode').toBeTruthy();
    expect(box.checked).toBe(false);
    expect(el.querySelector('.cc-mydata__pod-member-lists').textContent).toBe('circle.mydata.pod_member_lists');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(onToggle).toHaveBeenCalledWith(true);
    const on = renderCircleMyData(document.createElement('div'), {
      t, only: ['history-mirror'], historyMirror: { enabled: true, status: null }, onToggleHistoryMirror: () => {},
      podMemberLists: { on: true, onToggle },
    });
    expect(on.querySelector('.cc-mydata__pod-member-lists input').checked).toBe(true);
  });

  it('renders the push-notification toggle reflecting subscription state', () => {
    const onToggleNotifications = vi.fn();
    const off = renderCircleMyData(document.createElement('div'), {
      only: WEERGAVE,
      t, notifications: { supported: true, subscribed: false }, onToggleNotifications,
    });
    const enable = off.querySelector('.cc-mydata__notif-toggle');
    expect(enable.textContent).toBe('circle.mydata.notif_enable');
    enable.click();
    expect(onToggleNotifications).toHaveBeenCalled();

    const on = renderCircleMyData(document.createElement('div'), {
      only: WEERGAVE,
      t, notifications: { supported: true, subscribed: true }, onToggleNotifications,
    });
    expect(on.querySelector('.cc-mydata__notif-toggle').textContent).toBe('circle.mydata.notif_disable');

    // unsupported: status shown, no toggle button
    const no = renderCircleMyData(document.createElement('div'), {
      only: WEERGAVE,
      t, notifications: { supported: false }, onToggleNotifications,
    });
    expect(no.querySelector('.cc-mydata__notif-toggle')).toBeNull();
    expect(no.textContent).toContain('circle.mydata.notif_unsupported');
  });

  it('omits the notifications section when no toggle handler is wired', () => {
    const el = renderCircleMyData(document.createElement('div'), { only: WEERGAVE, t, notifications: { supported: true } });
    expect(el.querySelector('.cc-mydata__notif-status')).toBeNull();
  });

  it('S6.C — renders the surface-preference selector with the active option marked + a tap sets it', () => {
    const onSetSurfacePref = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), {
      only: WEERGAVE,
      t, surfacePref: 'screen', onSetSurfacePref,
    });
    const prefs = [...el.querySelectorAll('.cc-mydata__pref')].map((b) => b.dataset.pref);
    expect(prefs).toEqual(['inline', 'screen', 'chat']);
    expect(el.querySelector('.cc-mydata__pref.is-active').dataset.pref).toBe('screen');
    el.querySelector('[data-pref="chat"]').click();
    expect(onSetSurfacePref).toHaveBeenCalledWith('chat');
  });

  it('S6.D — under "chat", shows whether AI is enriching the conversation', () => {
    const onChat = renderCircleMyData(document.createElement('div'), {
      only: WEERGAVE,
      t, surfacePref: 'chat', onSetSurfacePref: () => {}, chatAi: { enriched: true, reason: 'on' },
    });
    expect(onChat.querySelector('.cc-mydata__chat-ai').textContent).toContain('circle.mydata.chat_ai_on');

    const offCircle = renderCircleMyData(document.createElement('div'), {
      only: WEERGAVE,
      t, surfacePref: 'chat', onSetSurfacePref: () => {}, chatAi: { enriched: false, reason: 'circle-off' },
    });
    expect(offCircle.querySelector('.cc-mydata__chat-ai').textContent).toContain('circle.mydata.chat_ai_circle_off');

    // not shown when chat isn't the selected projection
    const onInline = renderCircleMyData(document.createElement('div'), {
      only: WEERGAVE,
      t, surfacePref: 'inline', onSetSurfacePref: () => {}, chatAi: { enriched: true, reason: 'on' },
    });
    expect(onInline.querySelector('.cc-mydata__chat-ai')).toBeNull();
  });

  it('omits the surface-preference selector when no setter is wired', () => {
    const el = renderCircleMyData(document.createElement('div'), { only: WEERGAVE, t, surfacePref: 'inline' });
    expect(el.querySelector('.cc-mydata__pref')).toBeNull();
  });

  it('fires onBack', () => {
    const onBack = vi.fn();
    const el = renderCircleMyData(document.createElement('div'), { t, onBack });
    el.querySelector('.cc-mydata__back').click();
    expect(onBack).toHaveBeenCalled();
  });

  it('my agents: a row per owned node; giving access asks the node, picks who, ticks what, and says how it ended', async () => {
    const opened = []; const granted = [];
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, companions: [{ node: 'N'.repeat(43), short: 'NNNNNNNN…' }],
      onOpenCompanionGrant: async (node) => { opened.push(node); return { ok: true, targets: [{ key: 'B'.repeat(43), label: 'Huishoudbot' }], choices: [{ id: 'agenda-files', label: 'agenda-bestanden plaatsen' }] }; },
      onGrantCompanion: async (args) => { granted.push(args); return 'gegeven'; },
    });
    expect(el.querySelector('.cc-mydata__companion-name').textContent).toContain('NNNNNNNN');
    el.querySelector('.cc-mydata__companion-give').click();
    await new Promise((r) => { setTimeout(r, 0); });
    expect(opened).toEqual(['N'.repeat(43)]);
    expect([...el.querySelectorAll('.cc-mydata__companion-to option')].map((o) => o.textContent)).toEqual(['Huishoudbot']);
    // nothing ticked: nothing granted
    el.querySelector('.cc-mydata__companion-confirm').click();
    await new Promise((r) => { setTimeout(r, 0); });
    expect(granted).toEqual([]);
    el.querySelector('.cc-mydata__companion-family').checked = true;
    el.querySelector('.cc-mydata__companion-confirm').click();
    await new Promise((r) => { setTimeout(r, 0); });
    expect(granted).toEqual([{ node: 'N'.repeat(43), to: 'B'.repeat(43), families: ['agenda-files'] }]);
    expect(el.querySelector('.cc-mydata__companion-note').textContent).toBe('gegeven');
  });

  it('my agents: a node that cannot be asked says why; no one to grant to says how to add the bot', async () => {
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, companions: [{ node: 'N'.repeat(43), short: 'a' }, { node: 'M'.repeat(43), short: 'b' }],
      onOpenCompanionGrant: async (node) => (node.startsWith('N') ? { ok: false, message: 'antwoordt niet' } : { ok: true, targets: [], choices: [] }),
      onGrantCompanion: async () => '',
    });
    const [a, b] = el.querySelectorAll('.cc-mydata__companion-give');
    a.click(); b.click();
    await new Promise((r) => { setTimeout(r, 0); });
    const notes = [...el.querySelectorAll('.cc-mydata__companion-note')].map((n) => n.textContent);
    expect(notes).toEqual(['antwoordt niet', 'circle.companionGrant.to_none']);
    expect(renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS, t }).querySelector('.cc-mydata__companion')).toBeNull();
  });

  it('my agents: one line per agent the node granted — what it may, and "intrekken", which revokes and reads again', async () => {
    let held = [{ to: 'B'.repeat(43), label: 'Huishoudbot', may: 'mag: agenda-bestanden plaatsen' }];
    const revoked = [];
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, companions: [{ node: 'N'.repeat(43), short: 'NNNNNNNN…' }],
      onOpenCompanionGrant: async () => ({ ok: true, targets: [], choices: [] }),
      onGrantCompanion: async () => '',
      onLoadCompanionGrants: async () => ({ ok: true, rows: held }),
      onRevokeCompanionGrant: async (a) => { revoked.push(a); held = []; return 'ingetrokken'; },
    });
    await new Promise((r) => { setTimeout(r, 0); });
    const line = el.querySelector('.cc-mydata__companion-holder');
    expect(line.textContent).toContain('Huishoudbot');
    expect(line.textContent).toContain('mag: agenda-bestanden plaatsen');
    line.querySelector('.cc-mydata__companion-revoke').click();
    await new Promise((r) => { setTimeout(r, 0); });
    expect(revoked).toEqual([{ node: 'N'.repeat(43), to: 'B'.repeat(43) }]);
    expect(el.querySelector('.cc-mydata__companion-holder')).toBeNull();
    expect(el.querySelector('.cc-mydata__companion-holders').textContent).toContain('ingetrokken');
  });

  it('my agents: while revokes are on their way, the section says so', () => {
    const el = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, companions: [{ node: 'N'.repeat(43), short: 'a' }], companionsPending: 'onderweg bij 1',
      onOpenCompanionGrant: async () => ({ ok: true, targets: [], choices: [] }), onGrantCompanion: async () => '',
    });
    expect(el.querySelector('.cc-mydata__companion-pending').textContent).toBe('onderweg bij 1');
    const none = renderCircleMyData(document.createElement('div'), { only: DEVICES_KEYS,
      t, companions: [{ node: 'N'.repeat(43), short: 'a' }], onOpenCompanionGrant: async () => ({}), onGrantCompanion: async () => '',
    });
    expect(none.querySelector('.cc-mydata__companion-pending')).toBeNull();
  });
});
