/**
 * THE CARD FOR EVERY OP: what an act would do, written by the app, answered only by a tap.
 *
 * Who writes it: this one function, from the op's own words (its person description `what`, never the model hint) and
 * the values it would run with, one row per argument under the parameter's person phrase. The model's reply text never
 * reaches it: only `{appOrigin, opId, args}` does, and the args land in their labelled rows as data. A value the
 * person did not type (not in their line) is marked as worded by the assistant. An argument longer than a card shows
 * (`assistant.cardArgMax`) makes no card: it is never cut, and the caller opens the act's form instead. An op whose
 * description or a parameter's phrase is missing gets no card (fail closed).
 *
 * Who answers it: the shell's button, settled by a call to the door (`createActCards().settle`), never an op and never
 * a line of text. The yes runs exactly the commands the card showed: the door keeps them when it offers the card, and
 * a card handed back with other commands, an unknown card, one replaced by a newer card for the same act, or one older
 * than ten minutes (`assistant.stepUpTtlMs`, the held request's time) runs nothing.
 *
 * Pure: both shells paint what it returns (`plusCardRows`, `vandaagPlus.js`), the door keeps the pending cards.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { opWeight } from '@onderling/app-manifest';
import { opDescription } from '../v2/opDescriptions.js';
import { currentLang } from '../localisation.js';
import { allManifests } from '../v2/manifestSources.js';
import { STEP_UP_TTL_MS } from '../v2/stepUp.js';

/** The longest argument a card shows whole, in characters; a longer one opens the act's form instead. */
export const ACT_CARD_ARG_MAX = param({ key: 'assistant.cardArgMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1000 });

/** The levels whose card carries a fixed line saying what the act reaches (3 others see it, 4 who reaches you, 5 a circle's rules). */
const LEVEL_LINE = Object.freeze({ 3: 'circle.vandaag.plus_card_level_3', 4: 'circle.vandaag.plus_card_level_4', 5: 'circle.vandaag.plus_card_level_5' });

/** Arguments a card never shows: where it runs is the card's buttons, not a row. */
const PLACE_ARGS = new Set(['circleId', 'groupId']);

const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const shown = (v) => (Array.isArray(v) ? v.map(String).join(', ') : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));
const sentencePart = (s) => { const v = String(s ?? '').trim().replace(/[.!]+$/u, ''); return v ? v.charAt(0).toLocaleLowerCase() + v.slice(1) : v; };

/**
 * The card's words for one command.
 * @param {{appOrigin?: string, opId?: string, args?: object}} command
 * @param {{lang?: string, line?: string, manifests?: object[], cap?: number}} [o]  the language (the app's); the person's line (what they typed:
 *   a value in it is theirs, any other was worded by the assistant)
 * @returns {null|{tooLong: string}|{act: string, actPart: string, rows: Array<{name: string, label: string, value: string, worded: boolean}>, level: number|null, levelKey: string|null}}
 *   null: no card for this op (its words are missing); `tooLong`: the argument that is over the cap
 */
export function actCard(command, { lang = currentLang(), line = '', manifests = allManifests(), cap = ACT_CARD_ARG_MAX } = {}) {
  const app = command?.appOrigin ?? '';
  const opId = command?.opId ?? '';
  const d = opId ? opDescription(app, opId, lang) : null;
  if (!d?.what) return null;
  const args = command?.args && typeof command.args === 'object' ? command.args : {};
  const typed = fold(line);
  const rows = [];
  for (const [name, v] of Object.entries(args)) {
    if (PLACE_ARGS.has(name) || name.startsWith('_') || v === undefined || v === null || v === '') continue;
    const label = d.params?.[name];
    if (!label) return null;
    const value = shown(v);
    if (value.length > cap) return { tooLong: name };
    rows.push({ name, label, value, worded: typeof v === 'string' && !typed.includes(fold(v)) });
  }
  const manifest = (manifests ?? []).find((m) => m?.app === app);
  const op = (manifest?.operations ?? []).find((o) => o?.id === opId);
  const level = op ? opWeight(manifest, op) : null;
  return { act: d.what, actPart: sentencePart(d.what), rows, level, levelKey: LEVEL_LINE[level] ?? null };
}

/** The commands a card runs, as one canonical string: keys sorted at every depth, so equal commands compare equal. */
export function commandsShown(commands) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  return JSON.stringify(canon((commands ?? []).map((c) => ({ appOrigin: c?.appOrigin ?? null, opId: c?.opId ?? null, args: c?.args ?? {} }))));
}

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newId = () => { const b = new Uint8Array(6); globalThis.crypto.getRandomValues(b); return [...b].map((x) => ID_ALPHABET[x % ID_ALPHABET.length]).join(''); };

/**
 * The cards a door has offered and not yet seen answered: one per act per thread. Held in memory, so a restart drops
 * them (the safe side: the person asks again).
 * @param {{now?: () => number, ttl?: number, makeId?: () => string}} [o]
 */
export function createActCards({ now = () => Date.now(), ttl = STEP_UP_TTL_MS, makeId = newId } = {}) {
  const byId = new Map();     // cardId → { key, shown, until }
  const byAct = new Map();    // `${thread}\u0000${act}` → cardId: a newer card for the same act replaces the older
  const actOf = (commands) => `${commands?.[0]?.appOrigin ?? ''}.${commands?.[0]?.opId ?? ''}`;
  const forget = (cardId) => { const held = byId.get(cardId); if (!held) return; byId.delete(cardId); if (byAct.get(held.key) === cardId) byAct.delete(held.key); };
  return {
    /**
     * Keep a card as offered: it gets its id, and replaces a card for the same act in that thread.
     * @param {string} thread @param {object} card @param {object[]} commands  what its yes would run
     * @returns {object} the card with `cardId`
     */
    offer(thread, card, commands) {
      const key = `${thread ?? ''}\u0000${actOf(commands)}`;
      const older = byAct.get(key);
      if (older) forget(older);
      const cardId = makeId();
      byId.set(cardId, { key, shown: commandsShown(commands), until: now() + ttl });
      byAct.set(key, cardId);
      return { ...card, cardId };
    },
    /**
     * The yes: may this card run these commands? A card is answered once: it is gone after this, whatever the answer.
     * @returns {{ok: true}|{ok: false, why: 'unknown'|'expired'|'changed'}}
     */
    settle(card, commands) {
      const held = card?.cardId ? byId.get(card.cardId) : null;
      if (!held) return { ok: false, why: 'unknown' };
      forget(card.cardId);
      if (now() > held.until) return { ok: false, why: 'expired' };
      if (held.shown !== commandsShown(commands)) return { ok: false, why: 'changed' };
      return { ok: true };
    },
    /** The no: the card is gone. */
    drop(card) { if (card?.cardId) forget(card.cardId); },
    /** How many cards wait (for a test). */
    get size() { return byId.size; },
  };
}
