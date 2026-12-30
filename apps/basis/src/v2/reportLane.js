/**
 * Reports on the governance rail: a report and its resolution are SIGNED statements, so who filed and who closed one
 * are facts the rail proves rather than fields anyone may write.
 *
 * Two rules, one place each:
 *   - ADMISSION (`reportStatementAdmissible`, checked at the rail's ingest — a live fan and a catch-up batch alike): a
 *     filed report's `by` is its author; a resolution's author is an admin of the circle in the folded roster.
 *   - VISIBILITY (`reportReaders`, read by the fan AND the catch-up serve): a report statement is for the circle's
 *     admins and the person who filed it, nobody else — the reported member never learns a report exists, also when
 *     they are an admin (the filing names them, `about`). A report that would leave no admin but the one it is about
 *     is not filed: there is nobody to read it (`reportHasReader`).
 *
 * Confidentiality on the wire is the envelope's: every copy is sealed to its one recipient.
 */

/** The two report kinds on the governance lane (distinct from governance's own `resolve`, a proposal's close). */
export const REPORT_FILE_KIND = 'report-file';
export const REPORT_RESOLVE_KIND = 'report-resolve';
export const REPORT_STATEMENT_KINDS = Object.freeze([REPORT_FILE_KIND, REPORT_RESOLVE_KIND]);
export const isReportStatementKind = (kind) => REPORT_STATEMENT_KINDS.includes(kind);

/** The circle's admins by webid, from the folded roster (the projection every binding on this rail reads). */
async function adminRefs(callSkill, circleId) {
  try {
    const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    return (Array.isArray(r?.members) ? r.members : []).filter((m) => m && m.role === 'admin').map((m) => m.webid ?? m.addr ?? m.ref).filter(Boolean);
  } catch { return []; }
}

/**
 * Whether a report statement may land (beside its key↔ref binding, which the rail checks first): a filed report names
 * its own author as `by`; a resolution comes from an admin. Any other kind passes through untouched.
 *
 * `adminsOf(circleId)`: the admins from rows the caller already holds. A rail read from INSIDE a roster read (the
 * membership gate's) gives it: asking the roster there waits on the read that is asking, and never answers.
 */
export async function reportStatementAdmissible({ kind, ref, circleId, payload }, { callSkill, adminsOf = null }) {
  if (kind === REPORT_FILE_KIND) return typeof ref === 'string' && !!ref && payload?.by === ref;
  if (kind === REPORT_RESOLVE_KIND) {
    if (typeof ref !== 'string' || !ref) return false;
    const admins = typeof adminsOf === 'function' ? await adminsOf(circleId) : await adminRefs(callSkill, circleId);
    return [...(admins ?? [])].includes(ref);
  }
  return true;
}

/** The member a report is about: a member report names them as its target; a post or message report names its writer. */
export function reportAboutOf({ targetType, targetRef = null, about = null } = {}) {
  if (typeof about === 'string' && about) return about;
  return targetType === 'member' && typeof targetRef === 'string' && targetRef ? targetRef : null;
}

/**
 * Who may hold a report statement: the circle's admins and the reporter, never the member it is about (`about`), also
 * when that member is an admin. For a resolution the reporter and the member are read from the filed report it closes,
 * so the person who filed learns the outcome and the person reported does not.
 */
export async function reportReaders({ circleId, reporter, about = null }, { callSkill }) {
  const readers = [...new Set([...(await adminRefs(callSkill, circleId)), ...(typeof reporter === 'string' && reporter ? [reporter] : [])])];
  return typeof about === 'string' && about ? readers.filter((r) => r !== about) : readers;
}

/**
 * May a report about this member be filed at all: is there an admin besides the member it is about? No: the only admin
 * is the one reported, so the report would reach nobody but the reporter, and it is not sent.
 */
export async function reportHasReader({ circleId, about = null }, { callSkill }) {
  const admins = await adminRefs(callSkill, circleId);
  return admins.some((a) => a !== about);
}

/** The filing a statement belongs to: itself, or for a resolution the filing it closes, among `statements`. */
function filingOfStatement(body, statements) {
  return body?.kind === REPORT_FILE_KIND ? body : (statements ?? []).find((s) => s?.body?.kind === REPORT_FILE_KIND && s.body.subject === body?.subject)?.body;
}
/** Who filed the report a statement is about. */
function reporterOfStatement(body, statements) {
  return filingOfStatement(body, statements)?.payload?.by ?? null;
}
/** The member the report a statement belongs to is about. */
function aboutOfStatement(body, statements) {
  return reportAboutOf(filingOfStatement(body, statements)?.payload ?? {});
}

/**
 * Whom a report statement may be TOLD AGAIN to (lateRecipientWaits.js): its readers as they are now, and of those only
 * `only` when the caller names whom it is for. Nobody: an empty list, and then nothing may go out.
 */
export async function reportRetellTo(statement, { circleId, only = null, statements = [] }, { callSkill }) {
  const readers = await reportReaders({ circleId, reporter: reporterOfStatement(statement?.body, statements), about: aboutOfStatement(statement?.body, statements) }, { callSkill });
  return Array.isArray(only) ? readers.filter((w) => only.includes(w)) : readers;
}

/** A report statement as the report model's event (`reportModel.js`): the rail's verified author is `by`. */
export function reportEventOf(statementBody) {
  const b = statementBody ?? {};
  const p = b.payload ?? {};
  if (b.kind === REPORT_FILE_KIND) {
    return { kind: 'report', event: 'report', reportId: b.subject, targetType: p.targetType, targetRef: p.targetRef ?? null,
      targetLabel: p.targetLabel ?? null, reason: typeof p.reason === 'string' ? p.reason : '', by: p.authorRef ?? p.by ?? null, about: reportAboutOf(p), at: p.at ?? 0 };
  }
  if (b.kind === REPORT_RESOLVE_KIND) {
    return { kind: 'report', event: 'resolve', reportId: b.subject, outcome: p.outcome ?? null, by: p.authorRef ?? null, at: p.at ?? 0 };
  }
  return null;
}

/** Which member of the circle an address belongs to (any of their proven per-circle addresses, or their webid). */
async function memberAt(callSkill, circleId, addr) {
  try {
    const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    const row = (Array.isArray(r?.members) ? r.members : []).find((m) => m && (m.webid === addr || m.circleAddress === addr
      || (Array.isArray(m.circleAddresses) && m.circleAddresses.some((a) => (typeof a === 'string' ? a : a?.address) === addr))));
    return row ? (row.webid ?? null) : null;
  } catch { return null; }
}

/**
 * THE CATCH-UP SERVE'S NARROWING, by kind: of a circle's governance statements, the report ones go only to their readers
 * (`reportReaders`) — the requester must be an admin, or the person who filed the report (a resolution is theirs through
 * the filing it closes), and never the member the report is about. Every other statement passes. An unknown requester gets no report statement at all.
 *
 * @param {Array<object>} statements  what the serve would send
 * @param {{fromPeerAddr: string, circleId: string}} who
 */
export async function narrowReportStatements(statements, { fromPeerAddr, circleId }, { callSkill }) {
  const list = Array.isArray(statements) ? statements : [];
  if (!list.some((s) => isReportStatementKind(s?.body?.kind))) return list;
  const requester = await memberAt(callSkill, circleId, fromPeerAddr);
  const admins = requester ? await adminRefs(callSkill, circleId) : [];
  return list.filter((s) => {
    const b = s?.body;
    if (!isReportStatementKind(b?.kind)) return true;
    if (!requester) return false;
    if (aboutOfStatement(b, list) === requester) return false;   // the member it is about, admin or not
    if (admins.includes(requester)) return true;
    return reporterOfStatement(b, list) === requester;
  });
}
