/**
 * basis v2 — circle admin panel (web DOM renderer, group ops #8).
 *
 * The per-circle admin surface off the `⋯` menu: the member roster (with role,
 * how that role was come by, a control that changes it, + a remove action) and a post-announcement
 * box. Pure render — the host (`circleApp.js` showAdmin) loads `listGroupMembers` and dispatches the
 * admin-gated pinboard ops (`removeMember`, `setMemberRole`, `postAnnouncement`); a non-admin's
 * dispatch is refused server-side, surfaced as a notice.
 *
 * Reports are NOT here: moderation reports live on the ONE §8 surface — the
 * governance "Decisions" panel's Reports section (file · dismiss · act→remove),
 * which supersedes the old read-only `listReports` view this panel used to carry.
 */

// The rows here are RAW `listGroupMembers` rows (the host does not normalise them), so the admin
// provenance is read off the row through the same shared compute the members tab paints — one
// answer to "how is this person an admin", never a second one per surface.
import { memberAdminStatus } from '@onderling/kring-host/circleMembers';
// …and whether THIS viewer may change that role, which way, and what taking it would do. One shared
// decision (web ≡ mobile); the panel paints it and works nothing out for itself.
import { roleControlFor, removeControlFor, announceControlFor } from '../../src/v2/circleRoleControl.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { sectionsOf } from '../../src/v2/screenSections.js';
import { paintFace } from './faceView.js';
import { blockedRowWords } from '../../src/v2/blockedWords.js';
import { rosterRowShown } from '../../src/v2/circleViewAs.js';
import { outboundRowWords } from '../../src/v2/circleShare.js';

export function renderCircleAdminPanel(container, {
  members = [],
  resolvePicture = null,   // opens a member's sealed picture for this circle; absent → the initial
  muted = [],          // the blocked list's rows (`buildBlockedList`): {key, label, at}
  lang = 'nl',
  outboundShares = [],
  outboundCanonical = false,
  busy = false,
  notice = null,
  outboxLine = null,       // changes handed to the main device: `{key, params}` from the shared `ownSpineOutboxLine`
  viewerWebid = null,
  revealPolicy = 'pairwise',   // the circle's reveal ladder — a member's real name shows only when it lets the admin see it
  t,
  onRemove,
  onLeave,
  onSetRole,
  onAnnounce,
  onUnmute,
  onStopShare,
  onBack,
} = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'circleAdminPanel.js');
  container.innerHTML = '';
  container.className = 'cc-admin';

  const header = document.createElement('div');
  header.className = 'cc-admin__header';
  if (typeof onBack === 'function') {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'cc-admin__back';
    back.textContent = tr('circle.admin.back');
    back.addEventListener('click', () => onBack());
    header.appendChild(back);
  }
  const title = document.createElement('h2');
  title.className = 'cc-admin__title';
  title.textContent = tr('circle.admin.title');
  header.appendChild(title);
  container.appendChild(header);

  if (notice) {
    const n = document.createElement('div');
    n.className = 'cc-admin__notice';
    n.textContent = notice;
    container.appendChild(n);
  }
  if (outboxLine?.key) {
    const o = document.createElement('div');
    o.className = 'cc-admin__notice';
    o.dataset.outbox = 'true';
    o.textContent = tr(outboxLine.key, outboxLine.params);
    container.appendChild(o);
  }

  // THE SECTIONS ARE DECLARED (`screenSections.js`): each block opens its section by id (title from the declaration),
  // and they are placed in the declared order below — a section the declaration names and this panel does not paint
  // is a red `lint-screen-sections`, not a gap someone finds later.
  const painted = {};
  const declared = new Map(sectionsOf('adminPanel').map((d) => [d.id, d]));
  const openSection = (id) => {
    const sec = document.createElement('section');
    sec.className = 'cc-admin__section';
    sec.dataset.section = id;
    const h = document.createElement('h3');
    h.className = 'cc-admin__section-title';
    h.textContent = tr(declared.get(id)?.titleKey ?? id);
    sec.appendChild(h);
    return sec;
  };

  // ── members ───────────────────────────────────────────────────────────────
  const memSection = openSection('admin-members');

  if (!members.length) {
    const empty = document.createElement('p');
    empty.className = 'cc-admin__empty';
    empty.textContent = tr('circle.admin.no_members');
    memSection.appendChild(empty);
  } else {
    const list = document.createElement('ul');
    list.className = 'cc-admin__member-list';
    for (const m of members) {
      const li = document.createElement('li');
      li.className = 'cc-admin__member';
      li.dataset.webid = m.webid ?? '';
      // The member's face, from what they released on this circle's lane — the same slot Contacten and the
      // thread header use. RAW `listGroupMembers` rows carry it as `said.personaProperties.profilePicture`.
      const avatar = document.createElement('span');
      avatar.className = 'cc-contacts__icon cc-admin__member-face';
      paintFace(avatar, m, { resolvePicture });
      li.appendChild(avatar);
      const name = document.createElement('span');
      name.className = 'cc-admin__member-name';
      name.textContent = rosterRowShown(m, { viewerId: viewerWebid, policy: revealPolicy, t: tr });   // the ladder: never the raw name, never the key
      li.appendChild(name);
      if (m.role && m.role !== 'member') {
        const role = document.createElement('span');
        role.className = 'cc-admin__member-role';
        role.textContent = tr(`circle.admin.role.${m.role}`);
        li.appendChild(role);
        // …and HOW they came by it: they made the circle, an admin appointed them, or nobody did —
        // the circle was left without an admin and the projection handed it over. Computed once in
        // shared code (`memberAdminStatus` over the roster row's `adminVia`); absent where the
        // projection cannot say, and then the badge stands alone rather than borrowing a reason.
        const via = memberAdminStatus(m);
        if (via) {
          const viaEl = document.createElement('span');
          viaEl.className = `cc-admin__member-via cc-admin__member-via--${via.via}`;
          viaEl.dataset.adminVia = via.via;
          viaEl.textContent = tr(via.labelKey);
          li.appendChild(viaEl);
        }
      }
      // The role control sits NEXT TO the role it changes: make this member an admin, or step an
      // admin back down (your own row included — that is how someone stops running a circle).
      // Present only where the shared decision offers it, which is to an admin and nobody else.
      const control = roleControlFor({ members, member: m, myRef: viewerWebid });
      if (control) {
        const setRole = document.createElement('button');
        setRole.type = 'button';
        setRole.className = 'cc-admin__member-role-set';
        setRole.dataset.role = control.role;
        setRole.dataset.consequence = control.consequence;
        setRole.textContent = tr(control.labelKey);
        // a change that cannot stand (the last admin, alone) is greyed with the reason, never painted as available
        if (control.disabled) { setRole.disabled = true; if (control.reasonKey) setRole.title = tr(control.reasonKey); }
        setRole.addEventListener('click', () => { if (!control.disabled && typeof onSetRole === 'function') onSetRole(m, control); });
        li.appendChild(setRole);
      }
      // What the row's action IS for this viewer (one shared decision): an admin removes; a member's own row is LEAVING;
      // someone else's row is greyed for a member, with the reason — the skill would refuse it anyway.
      const rc = removeControlFor({ members, member: m, myRef: viewerWebid });
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = rc.kind === 'leave' ? 'cc-admin__member-leave' : 'cc-admin__member-remove';
      rm.textContent = tr(rc.labelKey);
      if (rc.disabled) { rm.disabled = true; if (rc.reasonKey) rm.title = tr(rc.reasonKey); }
      rm.addEventListener('click', () => {
        if (rc.disabled) return;
        if (rc.kind === 'leave') { if (typeof onLeave === 'function') onLeave(); }
        else if (typeof onRemove === 'function') onRemove(m);
      });
      li.appendChild(rm);
      list.appendChild(li);
    }
    memSection.appendChild(list);
  }
  painted['admin-members'] = memSection;

  // ── announcement ────────────────────────────────────────────────────────
  const annSection = openSection('admin-announce');
  const form = document.createElement('form');
  form.className = 'cc-admin__announce';
  const area = document.createElement('textarea');
  area.className = 'cc-admin__announce-input';
  area.rows = 2;
  area.placeholder = tr('circle.admin.announce_placeholder');
  form.appendChild(area);
  const post = document.createElement('button');
  post.type = 'submit';
  post.className = 'cc-admin__announce-post';
  post.textContent = tr('circle.admin.announce_post');
  // Posting the circle's announcement is the admin's (the skill refuses a member): greyed for anyone else, with why.
  const ann = announceControlFor({ members, myRef: viewerWebid });
  if (ann.disabled) {
    post.disabled = true; area.disabled = true;
    if (ann.reasonKey) { post.title = tr(ann.reasonKey); area.placeholder = tr(ann.reasonKey); }
  }
  form.appendChild(post);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (ann.disabled) return;
    const text = area.value.trim();
    if (!text) return;
    area.value = '';
    if (typeof onAnnounce === 'function') onAnnounce(text);
  });
  annSection.appendChild(form);
  painted['admin-announce'] = annSection;

  // (reports moved to the §8 governance "Decisions" Reports section — see the header note)

  // ── muted peers ───────────────────────────────────────────────────────────
  const mutSection = openSection('admin-muted');
  if (!muted.length) {
    const empty = document.createElement('p');
    empty.className = 'cc-admin__empty';
    empty.textContent = tr('circle.admin.no_muted');
    mutSection.appendChild(empty);
  } else {
    const list = document.createElement('ul');
    list.className = 'cc-admin__muted-list';
    for (const raw of muted) {
      const row = typeof raw === 'string' ? { key: raw, label: null, at: null } : raw;   // a bare key still unblocks
      const key = row.key;
      const li = document.createElement('li');
      li.className = 'cc-admin__muted';
      li.dataset.key = key;
      const name = document.createElement('span');
      name.className = 'cc-admin__muted-key';
      name.textContent = blockedRowWords(row, { t: tr, lang });   // the name the person saw and the day — never the key
      li.appendChild(name);
      const un = document.createElement('button');
      un.type = 'button';
      un.className = 'cc-admin__unmute';
      un.textContent = tr('circle.admin.unmute');
      un.addEventListener('click', () => { if (typeof onUnmute === 'function') onUnmute(key); });
      li.appendChild(un);
      list.appendChild(li);
    }
    mutSection.appendChild(list);
  }
  painted['admin-muted'] = mutSection;

  // ── outbound shares (objective L — per-share "Stop sharing") ───────────────
  // Lists what THIS circle has shared OUT (source item → target circle). A "Stop sharing" button appears ONLY
  // when the circle's posture is `canonical` (a revocable in-place grant); for copy/trusted/registered the
  // share is a SEPARATE object (not revocable in place), so the row shows the `not_revocable` note instead.
  const shareSection = openSection('admin-outbound-shares');
  if (!outboundShares.length) {
    const empty = document.createElement('p');
    empty.className = 'cc-admin__empty';
    empty.textContent = tr('circle.share.outbound_empty');
    shareSection.appendChild(empty);
  } else {
    const list = document.createElement('ul');
    list.className = 'cc-admin__share-list';
    for (const s of outboundShares) {
      const li = document.createElement('li');
      li.className = 'cc-admin__share';
      li.dataset.itemId = s.itemId ?? '';
      li.dataset.circle = s.toCircleId ?? '';
      const label = document.createElement('span');
      label.className = 'cc-admin__share-row';
      const rowWords = outboundRowWords(s);
      label.textContent = tr(rowWords.key, rowWords.params);
      li.appendChild(label);
      if (outboundCanonical) {
        const stop = document.createElement('button');
        stop.type = 'button';
        stop.className = 'cc-admin__share-stop';
        stop.textContent = tr('circle.share.stop');
        stop.addEventListener('click', () => { if (typeof onStopShare === 'function') onStopShare(s); });
        li.appendChild(stop);
      } else {
        const note = document.createElement('span');
        note.className = 'cc-admin__share-note';
        note.textContent = tr('circle.share.not_revocable');
        li.appendChild(note);
      }
      list.appendChild(li);
    }
    shareSection.appendChild(list);
  }
  painted['admin-outbound-shares'] = shareSection;

  for (const d of sectionsOf('adminPanel')) if (painted[d.id]) container.appendChild(painted[d.id]);

  if (busy) {
    const b = document.createElement('div');
    b.className = 'cc-admin__busy';
    b.textContent = tr('circle.admin.saving');
    container.appendChild(b);
  }
  return container;
}
