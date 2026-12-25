/**
 * atoms — the SDK ATOM CATALOGUE (cluster B · Layer 1, the "general verbs" arc).
 *
 * THESIS (`PLAN-capability-arc.md` Layer 1): almost every app operation is a noun-specific
 * spelling of a small set of GENERAL verbs — `addTask`/`addItem`/`createBoard` are all
 * *create a typed thing*; `markComplete` is one lifecycle verb; `grab`/`claim` = self-assign.
 * A manifest op already declares `verb` + `appliesTo.type`, so the atom is LATENT in the
 * manifest; this module makes the vocabulary AUTHORITATIVE so:
 *   1. a capability becomes a clean **(verb × noun)** pair (the B gate keys off this, not 128 opIds);
 *   2. a new noun gets the standard verbs "for free" by declaring which atoms apply;
 *   3. the LLM learns a tiny verb vocabulary + the noun set (maps NL → `(verb, noun)`).
 *
 * This is a SUPERSET of `validate.js`'s legacy `VERBS` (the item-store method mirror). VERBS
 * stays as-is (back-compat); the atom catalogue is the richer, forward source of truth: each
 * atom carries a category, whether it targets one item vs a collection, human semantics, and
 * accepted ALIASES (the real spellings apps already ship — `add`≡`create`, `remove`≡`delete`,
 * `reassign`≡`assign`, `edit`/`patch`≡`update`, `read`≡`get`, `grab`≡`claim`, `done`≡`complete`).
 *
 * NOT every verb reduces to an atom — the ~20% DOMAIN TAIL (folio `sync`/`watch`, pinboard
 * `report`/`mute`, household `register`, `help`, …) is genuinely orthogonal. A manifest declares
 * those in `manifest.domainVerbs`; the `{atoms:true}` validator mode (see `validate.js`) then
 * requires every `op.verb` to be an atom (or alias) OR a declared domain verb — the fitness
 * function against verb drift (a new noun-specific verb sneaking in silently).
 */

/**
 * @typedef {'crud'|'lifecycle'|'graph'} AtomCategory
 * @typedef {Object} Atom
 * @property {string}        verb      canonical verb (the real spelling apps ship)
 * @property {AtomCategory}  category  crud (create/read a thing) · lifecycle (state transition) · graph (containment/sharing)
 * @property {'item'|'collection'} targets  one item, or a collection of a noun type
 * @property {string[]}      aliases   accepted synonym spellings that mean the same atom
 * @property {string}        semantics one-line meaning (doubles as the LLM/authoring hint)
 */

/** @type {ReadonlyArray<Atom>} */
export const ATOMS = Object.freeze([
  // ── CRUD ────────────────────────────────────────────────────────────────
  { verb: 'add',       category: 'crud',      targets: 'item',       aliases: ['create'],        semantics: 'Create a new item of a noun type.' },
  { verb: 'list',      category: 'crud',      targets: 'collection', aliases: [],                semantics: 'Read a collection of items of a noun type (with optional filter).' },
  { verb: 'get',       category: 'crud',      targets: 'item',       aliases: ['read'],          semantics: 'Read a single item by id.' },
  { verb: 'update',    category: 'crud',      targets: 'item',       aliases: ['edit', 'patch'], semantics: 'Mutate fields of an existing item.' },
  { verb: 'remove',    category: 'crud',      targets: 'item',       aliases: ['delete'],        semantics: 'Delete an item.' },
  // ── LIFECYCLE (state transitions on an item) ────────────────────────────
  { verb: 'complete',  category: 'lifecycle', targets: 'item',       aliases: ['done'],          semantics: 'Mark an item done.' },
  { verb: 'claim',     category: 'lifecycle', targets: 'item',       aliases: ['grab'],          semantics: 'Self-assign an open item.' },
  { verb: 'confirm',   category: 'lifecycle', targets: 'item',       aliases: [],                semantics: 'Confirm a pending claim so the claimant may act (the authority ratifies a claim request).' },
  { verb: 'reassign',  category: 'lifecycle', targets: 'item',       aliases: ['assign'],        semantics: 'Assign or transfer an item to a member.' },
  { verb: 'submit',    category: 'lifecycle', targets: 'item',       aliases: [],                semantics: 'Submit an item for review (workflow transition).' },
  { verb: 'approve',   category: 'lifecycle', targets: 'item',       aliases: [],                semantics: 'Approve a submitted item.' },
  { verb: 'reject',    category: 'lifecycle', targets: 'item',       aliases: [],                semantics: 'Reject a submitted item.' },
  { verb: 'revoke',    category: 'lifecycle', targets: 'item',       aliases: [],                semantics: 'Undo an assignment or grant.' },
  { verb: 'archive',   category: 'lifecycle', targets: 'item',       aliases: [],                semantics: 'Reversibly retire an item.' },
  { verb: 'unarchive', category: 'lifecycle', targets: 'item',       aliases: [],                semantics: 'Restore an archived item.' },
  // ── GRAPH (containment cross-audience sharing) ──────────────────────
  { verb: 'share',     category: 'graph',     targets: 'item',       aliases: [],                semantics: 'Expose an item into another audience (cross-circle ref, posture floor, no transitive grant).' },
  { verb: 'move',      category: 'graph',     targets: 'item',       aliases: [],                semantics: 'Reparent an item within a container graph.' },
]);

/** Canonical verb → Atom. */
const BY_CANONICAL = new Map(ATOMS.map((a) => [a.verb, a]));

/** Every accepted spelling (canonical + alias) → its Atom. */
const BY_ANY = (() => {
  const m = new Map();
  for (const a of ATOMS) {
    m.set(a.verb, a);
    for (const alias of a.aliases) m.set(alias, a);
  }
  return m;
})();

/** Canonical atom verbs only (no aliases). */
export const ATOM_VERBS = Object.freeze(ATOMS.map((a) => a.verb));

/**
 * CANONICAL_ATOMS — the single authoritative verb set of the **verb × noun
 * algebra** (uniforme-representatie). This is the named anchor the enforcement
 * fitness (`test/verbAlgebra.test.js`) and `docs/conventions/manifest-standard.md`
 * point at: a `manifest.nouns[noun].atoms` entry that is not one of these
 * (in its CANONICAL spelling — aliases are declared via their canonical form)
 * is a rogue verb and fails the guard.
 *
 * It is the AUTHORITATIVE SUPERSET: every atom any app manifest declares today
 * is a subset of this list (add/list/get/update/remove/complete/claim/confirm/
 * reassign/submit/approve/reject/revoke/archive/unarchive/share/move). Adding a
 * new canonical verb to the algebra = adding one `Atom` to `ATOMS` above (with
 * its category/aliases/semantics), which flows here automatically.
 *
 * Alias to `ATOM_VERBS` so there is ONE source (CLAUDE.md invariant #3) — this
 * name exists to make the CONVENTION greppable under the `CANONICAL_ATOMS`
 * label.
 *
 * ⚠ `claim` here is the ATOM (lifecycle verb: self-assign an open item — a CAS
 * on the item's assignee, in-place). It is DISTINCT from the `claim` **noun**
 * (`@onderling/item-types` `claim` item-type — a standalone binding to an
 * offer/request/job). Verb `claim` ≠ noun `claim`. See atoms.js `claim` above,
 * `packages/item-types/src/types/claim.js`, and the manifest-standard "verb ×
 * noun algebra" section.
 *
 * @type {ReadonlyArray<string>}
 */
export const CANONICAL_ATOMS = ATOM_VERBS;

/** Every accepted spelling — canonical verbs AND aliases. */
export const ATOM_VERBS_WITH_ALIASES = Object.freeze([...BY_ANY.keys()]);

/**
 * True iff `verb` is a known SDK atom — a canonical verb OR an accepted alias.
 * (Contrast `isCanonicalVerb` in validate.js, which is the legacy item-store mirror.)
 * @param {string} verb
 */
export function isAtom(verb) { return BY_ANY.has(verb); }

/**
 * The canonical atom verb for any accepted spelling, or `null` if it isn't an atom.
 * e.g. `canonicalAtom('create') → 'add'`, `canonicalAtom('grab') → 'claim'`.
 * @param {string} verb
 * @returns {string|null}
 */
export function canonicalAtom(verb) { return BY_ANY.get(verb)?.verb ?? null; }

/**
 * Classify a verb into its atom, or `null` for a domain/unknown verb.
 * @param {string} verb
 * @returns {(Atom & { canonical: string, viaAlias: boolean }) | null}
 */
export function classifyVerb(verb) {
  const atom = BY_ANY.get(verb);
  if (!atom) return null;
  return { ...atom, canonical: atom.verb, viaAlias: verb !== atom.verb };
}

/** The Atom for a canonical verb (no alias resolution), or `undefined`. */
export function atomFor(canonicalVerb) { return BY_CANONICAL.get(canonicalVerb); }

/**
 * The atoms that only READ. Every other atom changes something — creates, mutates, deletes, moves an
 * item through its lifecycle, or shares it — so an op using one of them is a WRITING op.
 * @type {ReadonlyArray<string>}
 */
export const READ_ATOMS = Object.freeze(['list', 'get']);

/**
 * True iff `verb` is an atom (canonical or alias) that writes: every atom except the read ones.
 * A domain verb (not an atom) is neither here — the atom catalogue cannot say what it does; the
 * manifest classifies it in its `domainVerbs` map (see `verbKind`).
 * @param {string} verb
 */
export function isWritingVerb(verb) {
  const canonical = canonicalAtom(verb);
  return canonical !== null && !READ_ATOMS.includes(canonical);
}

/**
 * How a manifest classifies each of its domain verbs: `domainVerbs` is a map `{ verb: 'read' | 'write' }`.
 * @type {ReadonlyArray<'read'|'write'>}
 */
export const DOMAIN_VERB_KINDS = Object.freeze(['read', 'write']);

/**
 * Who writes a noun's items, when a manifest says so (`nouns[noun].writtenBy`). `people` — PEOPLE write them, never the
 * model: the noun's generic WRITE atoms carry no chat surface (no model tool), and an item is changed or removed only by
 * the one who made it or an admin. (A household's notes: what people want everyone to know, in their own words.)
 */
export const NOUN_WRITERS = Object.freeze(['people']);

/** Is this noun's content written by people only (`nouns[noun].writtenBy: 'people'`)? */
export function isPeopleWritten(manifest, noun) {
  return manifest?.nouns?.[noun]?.writtenBy === 'people';
}

/**
 * Does an op's verb read or write, in this manifest?
 *   • an atom — the catalogue says (`READ_ATOMS` read, every other atom writes);
 *   • a domain verb — the manifest's `domainVerbs` map says;
 *   • no verb at all — `'write'`: nothing says it only reads;
 *   • `null` — a domain verb the manifest has not classified. Callers treat that as an error, never as a
 *     read: the default is the safe one, so a new verb cannot slip past as a silent read.
 * @param {object} manifest
 * @param {string} [verb]
 * @returns {'read'|'write'|null}
 */
export function verbKind(manifest, verb) {
  if (typeof verb !== 'string' || verb === '') return 'write';
  if (isAtom(verb)) return isWritingVerb(verb) ? 'write' : 'read';
  const map = manifest?.domainVerbs;
  if (!map || typeof map !== 'object' || Array.isArray(map) || !Object.hasOwn(map, verb)) return null;
  return DOMAIN_VERB_KINDS.includes(map[verb]) ? map[verb] : null;
}

/**
 * Where a writing op writes — the value set of an op's `writes: { scope }` declaration.
 *   • `device` — only on this device (local settings, caches, this device's own registrations);
 *   • `person` — the person's own data, which follows them across their devices (profile and persona
 *                properties, the contacts book, personal settings);
 *   • `circle` — the circle's shared store or log, which syncs to the circle's other members.
 * Not the same axis as a setting's or a param's `scope` (who a SETTING applies to).
 * @type {ReadonlyArray<'device'|'person'|'circle'>}
 */
export const WRITE_SCOPES = Object.freeze(['device', 'person', 'circle']);

/**
 * WHAT a writing op writes — the second word of `writes: { scope, what }` (ledger L977):
 *   • `content`    — things people make and use: notes, tasks, posts, appointments, answers;
 *   • `preference` — how something looks or behaves for the one using it; harms nobody, undone in a tap;
 *   • `control`    — who can reach what and where things go: members, roles, rules, invites, exposure, routes;
 *   • `keys`       — devices, keys, identity, recovery, deleting for good.
 * In doubt, the heavier one. An op that writes several things declares the heaviest.
 * @type {ReadonlyArray<'content'|'preference'|'control'|'keys'>}
 */
export const WRITE_WHATS = Object.freeze(['content', 'preference', 'control', 'keys']);

/**
 * What a READ hands out, when that matters: `keys` (the answer is itself a key or a credential, e.g. an offer that
 * adds a device) or `none`. Declared as `reveals` on the op row; a read in `group: 'device'` must say which.
 * @type {ReadonlyArray<'keys'|'none'>}
 */
export const REVEALS = Object.freeze(['keys', 'none']);

/**
 * WHAT A READ RANGES OVER — `reads: { scope }` on a read's op row, the read's twin of `writes.scope`:
 *   • `circle`  — one circle's things, the circle the call names (`circleArg`), else the one open on the device;
 *   • `circles` — several circles at once, whatever circle the call names (my tasks across circles, the list of my
 *                 circles, which circles an appointment could go to);
 *   • `person`  — the person's own things, no circle's;
 *   • `device`  — this device and the software on it.
 * A connection held to some circles may call a `circle` read for one of them and a `person`/`device` read; a
 * `circles` read only with every circle ticked. A read that declares none counts as `circles`.
 * @type {ReadonlyArray<'circle'|'circles'|'person'|'device'>}
 */
export const READ_SCOPES = Object.freeze(['circle', 'circles', 'person', 'device']);

/**
 * WHO A SIGNED STATEMENT IS ACCEPTED FROM, by every device that receives it: `acceptedFrom` on an op row that appends
 * to a circle's lane (`appends`), a list of one or more of:
 *   • `member`  — any member of the circle, about anything the lane carries;
 *   • `self`    — a member, about their own row only (their leaving, their name, their own keys), or a joiner about
 *                 the row they ask for, on the redemption they name;
 *   • `admin`   — an admin of the circle;
 *   • `founder` — whoever made the circle;
 *   • `maker`   — the member who made the thing it changes (an item type may open its rows to every member).
 * It says where the authority is CHECKED: on the receiving device, because an op's own check stops only a
 * well-behaved app. A statement that names anything but `member` acts on others in some case; each has a journey in
 * which a member who lacks the authority signs it and an honest device does not take it (the basis app's
 * `test/support/hostileOps.js`, held by its fitness test).
 * @type {ReadonlyArray<'member'|'self'|'admin'|'founder'|'maker'>}
 */
export const ACCEPTED_FROM = Object.freeze(['member', 'self', 'admin', 'founder', 'maker']);

/**
 * How heavy an op is: a number from 1 to 6 that FOLLOWS from what the row declares, never declared itself.
 *   1 reads · 2 writes my own content or preference (person/device) · 3 writes a circle's content or preference ·
 *   4 writes my own control · 5 writes a circle's control · 6 writes keys, or any op that `reveals: 'keys'` (its
 *   answer is itself a key or a credential: a device offer, an invite token).
 * `null`: a writing op without a valid `writes.scope` + `writes.what`, or a verb nobody classified — no level, so a
 * door that reads the level does not offer it. (Called a weight in code: the household bot's door map already uses
 * "level" for its trust words, `authenticated`/`trusted`/`by-role`.)
 * @param {object} manifest  the op's manifest (for its `domainVerbs`)
 * @param {object} op        the op row
 * @returns {1|2|3|4|5|6|null}
 */
export function opWeight(manifest, op) {
  if (!op || typeof op !== 'object') return null;
  // whatever it writes, an op whose answer is itself a key or a credential (a device offer, an invite token) is a 6
  if (op.reveals === 'keys' && opWeightOfDeclared(manifest, op) !== null) return 6;
  return opWeightOfDeclared(manifest, op);
}

/** The weight from the verb and `writes` alone (`opWeight` lifts it to 6 for `reveals: 'keys'`). */
function opWeightOfDeclared(manifest, op) {
  if (op.writes === undefined) {
    const kind = verbKind(manifest, op.verb);
    if (kind !== 'read' || op.appends !== undefined) return null;
    return 1;
  }
  const { scope, what } = op.writes ?? {};
  if (!WRITE_SCOPES.includes(scope) || !WRITE_WHATS.includes(what)) return null;
  if (what === 'keys') return 6;
  const circle = scope === 'circle';
  if (what === 'control') return circle ? 5 : 4;
  return circle ? 3 : 2;
}

/**
 * The names an op's parameters give the circle it is about: `groupId` (the older name, most ops) and `circleId`. One
 * reading of them, so a caller that wants an op's circle (the person's own-act record, a peer clean-up) does not spell
 * the pair out again; `circleId` first when both are given.
 * @type {ReadonlyArray<'circleId'|'groupId'>}
 */
export const CIRCLE_ARG_NAMES = Object.freeze(['circleId', 'groupId']);

/**
 * The circle an op's args name, or null.
 * @param {object|null} args
 * @returns {string|null}
 */
export function circleArg(args) {
  if (!args || typeof args !== 'object') return null;
  for (const k of CIRCLE_ARG_NAMES) if (typeof args[k] === 'string' && args[k]) return args[k];
  return null;
}
