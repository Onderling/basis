/**
 * The labels a person is offered for their own offering, hobby, goal or ask, to accept, change or skip. They are the
 * content words of the text, where a word the table knows is replaced by its one label (so `fiets` and `bike` are both
 * `bicycle` and a Dutch ask meets an English offering); for an offering or a post the table's category comes with them.
 *
 * Pure and without a model: web, phone and box call this one function. The filler words are the list
 * `findOfferingMatches` has (`tokenize`), the table is `@onderling/agent-registry`'s: no list of its own here.
 */
import { tokenize } from '@onderling/kring-host/findOfferingMatches';
import { driverSide } from '@onderling/agent-registry';
import { normaliseTag, categoryFor } from '@onderling/agent-registry/src/offeringWords.js';

/**
 * @param {{text?: string, kind?: string}} [input]  the text, and the driver's kind (none for a post on a board)
 * @returns {{labels: string[], categoryId: string|null}}  labels in the order of the text, none twice; the category
 *   only for what is offered or asked (a hobby, an interest or a motivation gets labels only)
 */
export function proposeLabels({ text = '', kind } = {}) {
  const words = tokenize(typeof text === 'string' ? text : '');
  const labels = [...new Set(words.map((word) => normaliseTag(word)?.tag ?? word))];
  const onATopic = kind != null && driverSide(kind) === 'topic';
  return { labels, categoryId: onATopic || !labels.length ? null : categoryFor(words.join(' ')).categoryId };
}

/** The locale key of the line shown when a text has no label left: what skipping costs. */
export const NO_LABEL_COST_KEY = 'circle.labels.none_cost';

/**
 * THE CHIPS a form shows under the text, and what it saves. Every proposed label is a chip that is ON; a tap switches
 * it off (`toggleLabel`), another tap on again. Both shells paint this and save `labels` and `categoryId`; neither
 * decides anything.
 * @param {{text?: string, kind?: string, off?: string[]}} [input]  `off` = the labels the person switched off
 * @returns {{chips: Array<{label: string, on: boolean}>, labels: string[], categoryId: string|null, costKey: string|null}}
 *   `labels` are the ones still on; `costKey` is set when something was typed and no label is left
 */
export function labelChips({ text = '', kind, off = [] } = {}) {
  const proposal = proposeLabels({ text, kind });
  const dropped = new Set(Array.isArray(off) ? off : []);
  const chips = proposal.labels.map((label) => ({ label, on: !dropped.has(label) }));
  const labels = chips.filter((c) => c.on).map((c) => c.label);
  const typed = typeof text === 'string' && text.trim().length > 0;
  return { chips, labels, categoryId: proposal.categoryId, costKey: typed && labels.length === 0 ? NO_LABEL_COST_KEY : null };
}

/** The switched-off labels after a tap on one chip. */
export function toggleLabel(off = [], label) {
  const list = Array.isArray(off) ? off : [];
  return list.includes(label) ? list.filter((l) => l !== label) : [...list, label];
}

/**
 * What a POST carries of its labels: the labels left on as its required skills (the field a post already has and the
 * matcher already reads), and the category. Nothing at all when the text has no label, so such a post goes as before.
 * Both composers hand this to the post op.
 * @param {{text?: string, off?: string[]}} [input]
 * @returns {{requiredSkills?: string[], categoryId?: string}}
 */
export function postLabelArgs({ text = '', off = [] } = {}) {
  const { labels, categoryId } = labelChips({ text, off });
  if (!labels.length) return {};
  return { requiredSkills: labels, ...(categoryId ? { categoryId } : {}) };
}
