/**
 * recoveryBootstrap — the recovery file carries each circle's MEMBER LIST, so a restored device gets a
 * working circle and not only its name.
 *
 * Measured 2026-09-10 (`recoveryRestoreParity.relay.test.js`): the phrase brought the identity back and
 * the file brought the circle list back, and the restored phone then sat in silence. Restore enrols
 * the new device, so it derives per-circle addresses nobody's roster names; its own roster is empty,
 * because the membership trail lived on the phone that is gone. To announce where it now is, it must
 * know whom to tell; to catch the roster up, it must know a member to ask. Circular both ways.
 *
 * Frits, 2026-09-13: *"why not back up the roster itself?"* So the export offers, per circle and on by
 * default, to carry that circle's roster — the same rows a sibling would serve as a seed (the trail
 * rows and the derived member rows). Import lands them through the seed's own ingest (id-preserved,
 * first-write-wins), then the standing enrol consume does the rest: announce the fresh address to
 * every member, pull every lane from them. The snapshot is as old as the file; what happened since
 * — members who joined or left, addresses that changed — arrives as signed statements and folds on
 * top, as soon as one member is online. No new trust admission anywhere: the file is sealed to the
 * owner's phrase, the roster in it is the owner's own device's data, and the statements that heal it
 * verify as they always did.
 *
 * Pure — web ≡ mobile, no I/O.
 */
import { encodeEnrollOffer } from './enrollOffer.js';

/** The recovery file's roster section: `{ [circleId]: { rows, members } }`, beside `agents`. */
export const ROSTERS_KEY = 'rosters';

/** The member facts worth carrying — what the seed serves, nothing more. */
export function projectMemberRow(m) {
  if (!m || typeof m.webid !== 'string' || !m.webid) return null;
  return {
    webid: m.webid,
    ...(typeof m.handle === 'string' && m.handle ? { handle: m.handle } : {}),
    ...(typeof m.displayName === 'string' && m.displayName ? { displayName: m.displayName } : {}),
    ...(typeof m.role === 'string' && m.role ? { role: m.role } : {}),
    ...(typeof m.pubKey === 'string' && m.pubKey ? { pubKey: m.pubKey } : {}),
    ...(typeof m.circleAddress === 'string' && m.circleAddress ? { circleAddress: m.circleAddress } : {}),
    ...(Array.isArray(m.circleAddresses) && m.circleAddresses.length ? { circleAddresses: m.circleAddresses } : {}),
    // the founder's FOUNDING FACTS (core foundingId.js): the nonce their commitment is made from and their first person
    // key. A founder restored alone says the creation again from them, so it still gives the circle's id.
    ...(typeof m.ceremonyNonce === 'string' && m.ceremonyNonce && m.foundingPersonKey && typeof m.foundingPersonKey === 'object'
      ? { founding: { nonce: m.ceremonyNonce, personKey: { version: m.foundingPersonKey.version, pubKey: m.foundingPersonKey.pubKey } } } : {}),
  };
}

/**
 * One circle's snapshot for the file.
 *
 * Beside the rows: the owner's OWN ANNOUNCEMENT for the circle, with its proof — the same artefact the
 * device sends when it announces, minted here by the device that still holds the key. A device never
 * records its own address into the shared person-row (the others learn it by announce), so the rows
 * as this device holds them name no address of its own; the restored device needs exactly that
 * address, because it is what signed everything the owner said before the wipe, and it lands there
 * through the announce's own receive door, proof re-verified, like any announcement.
 *
 * @param {object} a
 * @param {Array<object>} a.rows          the circle's membership-redemption trail rows (`listOpen`)
 * @param {Array<object>} a.members       roster rows (`listGroupMembers`)
 * @param {object|null} [a.ownAnnouncement]   `ownAnnouncementFor(...)` — this device's proven address
 * @param {Array<object>} [a.rules]       the circle's `group-rules` rows as this device holds them (its name)
 * @returns {{rows: object[], members: object[], rules?: object[], own?: object}|null}  null when there is nothing to carry
 */
export function rosterSnapshot({ rows, members, ownAnnouncement = null, rules = [] } = {}) {
  const r = (Array.isArray(rows) ? rows : []).filter((it) => it && typeof it === 'object');
  const m = (Array.isArray(members) ? members : []).map(projectMemberRow).filter(Boolean);
  // THE CIRCLE'S RULES ROWS as this device holds them (its name is their text): carried as stored, author and
  // statement untouched, so a circle whose only member is its maker comes back with its name (nobody else holds them)
  const ru = (Array.isArray(rules) ? rules : []).filter((it) => it && typeof it === 'object' && typeof it.id === 'string' && it.id
    // the read adapter renders a rules row as `type: 'post'` (as it does the redemption rows): known by its rules doc
    && (it.type === 'group-rules' || it.kind === 'group-rules' || (it.source?.rules && typeof it.source.rules === 'object')));
  if (r.length === 0 && m.length === 0 && ru.length === 0) return null;
  const own = (ownAnnouncement && typeof ownAnnouncement === 'object' && typeof ownAnnouncement.circleAddress === 'string')
    ? ownAnnouncement : null;
  return { rows: r, members: m, ...(ru.length ? { rules: ru } : {}), ...(own ? { own } : {}) };
}

/**
 * A COPY of the registry body for the file with the ticked circles' rosters beside it. The registry
 * the device keeps is untouched: the choice is the file's.
 * @param {object} a
 * @param {object} a.body                                  the registry body (`{agents: [...]}`)
 * @param {Object<string, {rows: object[], members: object[]}|null>} a.rosters   per circle id
 * @returns {object} a new body
 */
export function bodyWithRosters({ body, rosters } = {}) {
  const out = { ...body };
  delete out[ROSTERS_KEY];
  const kept = {};
  for (const [circleId, snap] of Object.entries(rosters ?? {})) {
    if (snap && Array.isArray(snap.rows) && Array.isArray(snap.members)) kept[circleId] = snap;
  }
  if (Object.keys(kept).length) out[ROSTERS_KEY] = kept;
  return out;
}

/**
 * EACH CIRCLE'S RECORD NAMES THE POINT IT RIDES, in the file being written. A membership is recorded with the relays
 * known at the join; a point added later (by hand, on a device that joined with none) is what the circle rides now,
 * and without it a restored device has nobody to reach. Only the selves (the default, each persona); a record that
 * names its relays keeps them. The device's own registry is not changed: the copy is the file's.
 * @param {object} a
 * @param {object} a.body                       the registry body
 * @param {(circleId: string) => string[]} a.riddenFor  the points the circle rides on this device now
 */
export function bodyWithRiddenRelays({ body, riddenFor } = {}) {
  const isSelf = (id) => id === 'default' || /^p-[0-9a-f]{12}$/.test(String(id ?? ''));
  const agents = (body?.agents ?? []).map((a) => {
    const cur = a?.properties?.circleMemberships;
    if (!isSelf(a?.agentId) || cur?.mode !== 'own' || !cur.value || typeof cur.value !== 'object') return a;
    const value = {};
    for (const [circleId, rec] of Object.entries(cur.value)) {
      const has = Array.isArray(rec?.relays) && rec.relays.length > 0;
      const ridden = has ? null : (riddenFor?.(circleId) ?? []).filter((u) => typeof u === 'string' && u);
      value[circleId] = ridden?.length ? { ...rec, relays: ridden } : rec;
    }
    return { ...a, properties: { ...a.properties, circleMemberships: { ...cur, value } } };
  });
  return body?.agents ? { ...body, agents } : body;
}

/** The roster section of an opened file, or `{}`. */
export function rostersOf(body) {
  const r = body?.[ROSTERS_KEY];
  return (r && typeof r === 'object' && !Array.isArray(r)) ? r : {};
}

/**
 * The circles a recovery file lists with ONLY this person in them: a snapshot whose members are all one of the person's
 * own refs (`selfRefs`, every self this device runs). A restored device can never have such a circle's hold answered by
 * anyone (restoreHold.js); the finish screen proposes exactly these, and the person's own tap lifts the hold there. A
 * circle the file does not carry, or carries without a member list, is not on it: the device cannot say it was alone.
 * @param {object} body  the opened file
 * @param {Iterable<string>} selfRefs
 * @returns {string[]}
 */
export function aloneCirclesOf(body, selfRefs) {
  const mine = new Set([...(selfRefs ?? [])].filter((r) => typeof r === 'string' && r));
  const out = [];
  for (const [id, snap] of Object.entries(rostersOf(body))) {
    const members = Array.isArray(snap?.members) ? snap.members.filter((m) => typeof m?.webid === 'string' && m.webid) : [];
    if (members.length && members.every((m) => mine.has(m.webid))) out.push(id);
  }
  return out;
}

/**
 * Of those circles, the ones where the file names this person ADMIN: a founder alone in their circle with no pod gets
 * its lane back from nobody, so on the person's alone answer the creation is said again (realAgent
 * `confirmAloneInCircles`); without it they came back a plain member of their own circle (the Samsung, 2026-12-08).
 * @param {object} body  the recovery file's body
 * @param {Iterable<string>} selfRefs  every ref this person goes by
 * @returns {string[]} circle ids
 */
/**
 * The circles this person FOUNDED, with the facts of each creation (`projectMemberRow`'s `founding`), from the file's
 * snapshots: `{ [circleId]: { founder, nonce, personKey } }` for a row of one of the person's own refs that carries them.
 * @param {object} body  the opened file
 * @param {Iterable<string>} selfRefs
 */
export function foundingsOf(body, selfRefs) {
  const mine = new Set([...(selfRefs ?? [])].filter((r) => typeof r === 'string' && r));
  const out = {};
  for (const [circleId, snap] of Object.entries(rostersOf(body))) {
    const row = (Array.isArray(snap?.members) ? snap.members : []).find((m) => mine.has(m?.webid) && m?.founding);
    const f = row?.founding;
    if (typeof f?.nonce === 'string' && f.nonce && Number.isInteger(f.personKey?.version) && typeof f.personKey?.pubKey === 'string') {
      out[circleId] = { founder: row.webid, nonce: f.nonce, personKey: { version: f.personKey.version, pubKey: f.personKey.pubKey } };
    }
  }
  return out;
}

export function aloneAsAdminOf(body, selfRefs) {
  const mine = new Set([...(selfRefs ?? [])].filter((r) => typeof r === 'string' && r));
  const rosters = rostersOf(body);
  return aloneCirclesOf(body, selfRefs).filter((id) => (rosters[id]?.members ?? []).some((m) => mine.has(m?.webid) && m?.role === 'admin'));
}

/**
 * THE POINTS A RESTORE TAKES UP: every connection point the person's own membership records name, each as its circle's.
 * A circle record names the point it rides (`bodyWithRiddenRelays` writes it into the file and the pod's copy alike); a
 * restore that only took up the points of circles with other members left a circle the person is alone in, and the
 * pod's restore every circle, on no point at all ("No connection point: this message waits", emulator walk 2026-12-25).
 * @param {object} [memberships]  `{ [circleId]: record }` — the self's records, each `relays` the points it rides
 * @param {object} [o]
 * @param {string[]} [o.skip]     circles taken care of otherwise (an offer's circle entry takes its relays up itself)
 * @returns {Array<{url: string, circleId: string}>}
 */
export function restorePointsOf(memberships = {}, { skip = [] } = {}) {
  const out = [];
  const seen = new Set();
  for (const [circleId, rec] of Object.entries(memberships ?? {})) {
    if (!circleId || skip.includes(circleId)) continue;
    for (const url of (Array.isArray(rec?.relays) ? rec.relays : [])) {
      if (typeof url !== 'string' || !url || seen.has(`${circleId}\n${url}`)) continue;
      seen.add(`${circleId}\n${url}`);
      out.push({ url, circleId });
    }
  }
  return out;
}

/**
 * The enrol offer a restored device consumes: one circle per snapshot, naming EVERY other member —
 * an admin first — by their own address (the address a person is greeted at; a restored device speaks
 * to members as the person, out of circle scope). Null when no snapshot names anyone but the owner
 * and no own record names a point (`points`: those, taken up at the consume).
 *
 * @param {object} a
 * @param {object} a.body            the opened file
 * @param {string} a.selfPubKey      the owner — never a target
 * @param {object} [a.memberships]   the owner's `{ [circleId]: record }` map, for handles and relays
 * @returns {{offer: string, circles: number}|null}
 */
export function bootstrapOfferFromRosters({ body, selfPubKey, memberships = {}, persona = null } = {}) {
  const circles = [];
  const relays = [];
  for (const [id, snap] of Object.entries(rostersOf(body))) {
    // only the circles of the SELF this bootstrap is for (its memberships): the file carries every self's rosters, and
    // announcing this device in a circle of a persona it does not run would put the wrong self on that roster
    if (!memberships || !Object.hasOwn(memberships, id)) continue;
    const rows = (Array.isArray(snap?.members) ? snap.members : [])
      .filter((m) => m && typeof m.webid === 'string' && m.webid && m.webid !== selfPubKey);
    const ordered = [...rows.filter((m) => m.role === 'admin'), ...rows.filter((m) => m.role !== 'admin')];
    const addresses = [...new Set(ordered.map((m) => m.webid))];
    if (addresses.length === 0) continue;
    const rec = memberships?.[id] ?? null;
    // `persona`: the self this bootstrap is for, when not the default — the consume binds the circle to it first
    circles.push({ id, handle: rec?.handle ?? null, address: addresses[0], others: addresses.slice(1), member: true, ...(persona ? { persona } : {}) });
    for (const url of (Array.isArray(rec?.relays) ? rec.relays : [])) if (url && !relays.includes(url)) relays.push(url);
  }
  // the circles no member entry takes care of (the person alone in it, or no roster carried): their points, taken up all
  // the same. The general self's only: a persona's circles ride the persona's own sockets, never the shell's relay.
  const points = persona ? [] : restorePointsOf(memberships, { skip: circles.map((c) => c.id) });
  if (circles.length === 0 && points.length === 0) return null;
  return { offer: encodeEnrollOffer({ relays, circles, points }), circles: circles.length, entries: circles, relays, points };
}
