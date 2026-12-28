/**
 * basis — the `set-relay` op's page surface (openPagePanel's docked side-panel, simple-form): the panel auto-builds a
 * form from `op.params` (url · clear), dispatches via `callSkill`, and closes on success. The settings' relay row edits
 * inline on both shells since 2026-11-20 (the web opened this panel, the phone edited inline: levelled to inline).
 * Mirrors `test/backToChat.test.js` (the openPagePanel back-to-chat consumer).
 *
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi } from 'vitest';

import { openPagePanel }      from '../src/web/pagePanel.js';
import { renderCircleMyData } from '../web/v2/circleMyData.js';
import { basisManifest } from '../manifest.js';

const NAV_BTN = '.basis-nav-back-button';
const setRelayOp = basisManifest.operations.find((o) => o.id === 'set-relay');
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('set-relay — surfaces.page contract (#180)', () => {
  it('declares a page surface + the url/clear params the panel form needs', () => {
    expect(setRelayOp).toBeTruthy();
    expect(setRelayOp.surfaces.page).toMatchObject({ kind: 'side-panel' });
    const names = setRelayOp.params.map((p) => p.name);
    expect(names).toContain('url');
    expect(names).toContain('clear');
  });
});

describe('the relay control in Verbinding — edited inline, as on the phone (levelled 2026-11-20)', () => {
  it('paints the field and Save, and Save hands the typed address to the host (the set-relay implementation)', async () => {
    const onSaveRelay = vi.fn(async () => ({ ok: true, effective: 'ws://new:8787' }));
    const container = document.createElement('div');
    renderCircleMyData(container, { t: (k) => k, onSaveRelay, relayUrl: '', relayEnvUrl: 'ws://env:8787', only: ['relay'] });
    expect(container.querySelector('.cc-mydata__relay-open'), 'no side-panel entry').toBeNull();
    const input = container.querySelector('.cc-mydata__relay-input');
    input.value = 'ws://new:8787';
    container.querySelector('.cc-mydata__relay-save').click();
    await tick();
    expect(onSaveRelay).toHaveBeenCalledWith('ws://new:8787', '');
  });

  it('a tester code typed beside the address goes with it, hidden, and is cleared once saved; a kept one is said, never shown', async () => {
    const onSaveRelay = vi.fn(async () => ({ ok: true, effective: 'wss://relay.test' }));
    const kept = new Set();
    const container = document.createElement('div');
    renderCircleMyData(container, { t: (k) => k, onSaveRelay, relayUrl: 'wss://relay.test', relayEnvUrl: '', only: ['relay'],
      relayCodeKept: (url) => kept.has(url) });
    const code = container.querySelector('.cc-mydata__relay-code');
    expect(code.type).toBe('password');
    expect(container.querySelector('.cc-mydata__relay-code-kept').textContent).toBe('');
    code.value = 'alpha-testers-2026';
    kept.add('wss://relay.test');
    container.querySelector('.cc-mydata__relay-save').click();
    await tick();
    expect(onSaveRelay).toHaveBeenCalledWith('wss://relay.test', 'alpha-testers-2026');
    expect(code.value).toBe('');
    expect(container.querySelector('.cc-mydata__relay-code-kept').textContent).toBe('circle.mydata.relay_code_kept');
    expect(container.textContent).not.toContain('alpha-testers-2026');
  });

  it('a failed save empties the hidden code box as well', async () => {
    const onSaveRelay = vi.fn(async () => { throw new Error('no network'); });
    const container = document.createElement('div');
    renderCircleMyData(container, { t: (k) => k, onSaveRelay, relayUrl: 'wss://relay.test', relayEnvUrl: '', only: ['relay'] });
    const code = container.querySelector('.cc-mydata__relay-code');
    code.value = 'alpha-testers-2026';
    container.querySelector('.cc-mydata__relay-save').click();
    await tick();
    expect(code.value).toBe('');
  });
});

describe('openPagePanel — set-relay live (simple-form)', () => {
  it('opens the panel, builds the form from op.params, and shows back-to-chat', () => {
    const panel = document.createElement('aside');
    panel.hidden = true;
    openPagePanel({
      container: panel, doc: document, op: setRelayOp, appOrigin: 'basis',
      callSkill: vi.fn(), onClose: vi.fn(),
      backTo: { returnTo: 'circle-1', label: '← back', onNavigate: vi.fn() },
    });
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector('[name="url"]')).not.toBeNull();
    expect(panel.querySelector('[name="clear"]')).not.toBeNull();
    expect(panel.querySelector(NAV_BTN)).not.toBeNull();
  });

  it('dispatches via callSkill on submit and closes on success', async () => {
    const panel = document.createElement('aside');
    panel.hidden = true;
    const callSkill = vi.fn().mockResolvedValue({ ok: true, effective: 'ws://relay.test:8787' });
    const onDispatched = vi.fn();
    openPagePanel({
      container: panel, doc: document, op: setRelayOp, appOrigin: 'basis',
      callSkill, onDispatched, onClose: vi.fn(),
    });

    const urlInput = panel.querySelector('[name="url"]');
    urlInput.value = 'ws://relay.test:8787';
    // Submit the form (repo happy-dom pattern: dispatch the submit event).
    panel.querySelector('form').dispatchEvent(new Event('submit'));
    await tick();

    expect(callSkill).toHaveBeenCalledWith(
      'basis', 'set-relay',
      expect.objectContaining({ url: 'ws://relay.test:8787' }),
    );
    expect(onDispatched).toHaveBeenCalledTimes(1);
    // teardown: panel emptied + hidden again.
    expect(panel.hidden).toBe(true);
    expect(panel.innerHTML).toBe('');
  });

  it('keeps the panel open and surfaces the error when callSkill returns {ok:false}', async () => {
    const panel = document.createElement('aside');
    panel.hidden = true;
    const callSkill = vi.fn().mockResolvedValue({ ok: false, error: 'bad relay url' });
    openPagePanel({
      container: panel, doc: document, op: setRelayOp, appOrigin: 'basis',
      callSkill, onClose: vi.fn(),
    });
    panel.querySelector('[name="url"]').value = 'ws://relay.test:8787';
    panel.querySelector('form').dispatchEvent(new Event('submit'));
    await tick();

    expect(panel.hidden).toBe(false);
    expect(panel.querySelector('.cc-page-status-error')?.textContent).toBe('bad relay url');
  });
});
