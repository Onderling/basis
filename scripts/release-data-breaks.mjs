/**
 * release-data-breaks — does this release stop reading data a box already holds, and does its pull request say how the
 * box is kept from taking it by itself?
 *
 * A break is DECLARED, never guessed: a file `<the thing that breaks>.data-break.json` beside that thing
 * (`{what, since, wayBack}`). It is open while `live` does not have it, so the release that carries it closes it.
 *
 * The box's updater (`deploy/box/update.sh`) looks every minute and refuses a release when an ANNOTATED tag on it has
 * RESET in its FIRST line, or when the release adds a declaration the box does not have (the same `BREAK_FILE`, pinned
 * by deploy/box/test/update.test.mjs), so a look between the merge and the tag refuses it too. The box is still put on
 * HOLD before the merge and the tag still goes on: both are lines the pull request into `live` must carry.
 */
export const BREAK_FILE = /\.data-break\.json$/;

/** The declarations `head` has and `live` has not (both: lists of paths). */
export function openBreaks(head, live) {
  const there = new Set(live);
  return head.filter((p) => BREAK_FILE.test(p) && !there.has(p));
}

const HOLD_LINE = /^[ \t]*Box: HOLD before the merge\b/m;
const TAG_LINE = /^[ \t]*Tag: v\d\S*[ \t].*\bRESET\b/m;

/** Which of the two lines a pull request's text lacks. */
export function missingLines(body) {
  const text = String(body ?? '').replace(/\r/g, '');
  return [...(HOLD_LINE.test(text) ? [] : ['hold']), ...(TAG_LINE.test(text) ? [] : ['tag'])];
}

export const HOW_TO = [
  'The pull request into live must carry these two lines (the second with the release\'s own version and words):',
  '    Box: HOLD before the merge',
  '    Tag: v0.0.0 RESET: what is not read any more',
  'and the release is made in this order:',
  '  1. on every box: touch HOLD in its box folder (a tag alone is too late: the box looks every minute)',
  '  2. merge the pull request',
  '  3. git tag -a v0.0.0 -m "v0.0.0 RESET: what is not read any more" <the merge commit on live>, and push the tag',
  '     (annotated, RESET in the first line; a plain tag, as GitHub\'s release page makes, does not hold the box)',
  '  4. remove HOLD: the box now refuses the release until it is run with ALLOW_RESET=1',
];
