// @vitest-environment happy-dom
/**
 * A POD ADDRESS IS CHECKED ONCE, IN THE SHARED CREATE STATE. Typed with a space it went on as it was: the invite drops an
 * address with one, so the circle was made, showed as a shared-pod circle, and a member's post never arrived. Now what is
 * an address goes on encoded, the same text for the pod writer, the invite and the member; what is not is refused at the
 * field, and no circle is made. Across a real pod: basis-mobile/test/circleTypesPhone.mobile.css.test.js.
 */
import { describe, it, expect, vi } from 'vitest';
import { initialState, setStoragePolicy, finalSubmit, podAddressOf, podAddressOk, podAddressProblem, submitErrorText } from '../../../src/core/wizards/createGroupState.js';
import { isPodUrl } from '../../../src/v2/connectionPoints.js';
import { renderCreateGroupWizard } from '../../../src/web/wizards/createGroupWizard.js';

const shared = (groupPodUri) => ({ ...setStoragePolicy(initialState(), 'shared'), name: 'Soort', groupPodUri });
const t = (k) => `T:${k}`;

describe('the pod address a person typed', () => {
  it('goes to the create encoded, in the form the invite carries on', async () => {
    const callSkill = vi.fn(async (_app, _op, args) => ({ groupId: 'g', storage: { policy: args.storagePolicy, groupPodUri: args.groupPodUri } }));
    const { result } = await finalSubmit({ state: shared('  https://ann.pod/circles/soort shared/ '), callSkill });
    expect(result.storage.groupPodUri).toBe('https://ann.pod/circles/soort%20shared/');
    expect(isPodUrl(result.storage.groupPodUri), 'the invite would drop it').toBe(true);
    expect(podAddressOf(result.storage.groupPodUri), 'encoded twice').toBe(result.storage.groupPodUri);
  });

  for (const bad of ['ann.pod/circles', 'mijn pod', 'ftp://ann.pod/', 'http://ann.pod/circles/', 'https://ann.pod/profile/card#me', 'https://ann.pod/?map=1', 'https://ann:geheim@ann.pod/']) {
    it(`"${bad}" is refused in plain words, and no circle is made`, async () => {
      const callSkill = vi.fn();
      expect(podAddressOk(shared(bad))).toBe(false);
      expect(podAddressProblem(shared(bad), t)).toBe('T:circle.wizard.create.pod_uri_refused');
      const { result, state } = await finalSubmit({ state: shared(bad), callSkill });
      expect(result).toBeUndefined();
      expect(callSkill).not.toHaveBeenCalled();
      expect(submitErrorText(state, t)).toBe('T:circle.wizard.create.pod_uri_refused');
    });
  }

  it('an empty field says nothing yet, and a circle without a pod needs none', () => {
    expect(podAddressOk(shared(''))).toBe(false);
    expect(podAddressProblem(shared(''), t)).toBeNull();
    expect(podAddressOk({ ...initialState(), groupPodUri: 'mijn pod' })).toBe(true);
  });
});

describe('the web wizard\'s field', () => {
  it('says it under the field and holds the review until the address is one', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    renderCreateGroupWizard({ container: el, doc: document, callSkill: vi.fn(async () => ({})), onClose: vi.fn(), onDispatched: vi.fn(), getMyPeerAddr: () => 'k' });
    const typeIn = (n, v) => { n.value = v; n.dispatchEvent(new Event('input')); };
    typeIn(el.querySelector('input.cc-wizard-input'), 'Soort');
    el.querySelector('input[type=radio][value=household]').click();
    const fold = el.querySelector('[data-role="advanced"]');
    fold.open = true; fold.dispatchEvent(new Event('toggle'));
    for (let i = 0; i < 4; i += 1) el.querySelector('.cc-wizard-actions button:last-child').click();
    const radio = el.querySelector('input[type="radio"][value="shared"]');
    expect(radio, `no storage choice on this step: ${el.textContent.slice(0, 200)}`).toBeTruthy();
    radio.checked = true; radio.dispatchEvent(new Event('change'));
    const input = el.querySelector('input.cc-wizard-input-mono');
    const said = () => el.querySelector('[data-role="pod-address-refused"]');
    const review = () => el.querySelector('button[data-cc-validate]');
    const type = (v) => typeIn(input, v);
    expect(said().hidden).toBe(true);
    type('mijn pod');
    expect(said().hidden).toBe(false);
    expect(said().textContent).not.toBe('');
    expect(review().disabled).toBe(true);
    type('https://ann.pod/mijn map/');
    expect(said().hidden).toBe(true);
    expect(review().disabled).toBe(false);
  });
});
