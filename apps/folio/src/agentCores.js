/**
 * folio — pure agent cores (PLAN-folio-as-file-agent.md).
 *
 * Extracted from the hand-rolled `agent.register(...)` handlers in
 * `browser.js` so folio's pod-file ops become MANIFEST-DERIVED wireSkill
 * capabilities (the `apps/agents/src/cores.js` shape).
 *
 * Uniform-route shape (decision #5): each core is a pure
 * `(store, args, ctx) → result`.  `store` is the injected folio backend
 * the browser handlers close over today — the file index + share/pod/
 * search collaborators — threaded as one object so the cores stay pure
 * and testable:
 *
 *   store = {
 *     files,                        // the mutable in-process file index
 *     identity,                     // AgentIdentity (shareFolder signer)
 *     podRoot,                      // token's `pod` field (may be absent)
 *     mintShareToken,               // autoShare.mintShareToken
 *     simulateSync,                 // sync-envelope stub the chat-shell reads
 *     listPodFolio,                 // live-pod list walk
 *     getPodSource,   () => src|null   // N5 lazy pod source (mutable via closure)
 *     ensureNoteSearch,  () => search  // /zoek stateful index (mutable embedder)
 *     searchFolioNotes,             // pod-search ranker
 *   }
 *
 * Each core RETURNS THE EXACT PLAIN-OBJECT PAYLOAD the old handler wrapped
 * in `DataPart(...)` — `Parts.wrap()` re-wraps a plain object as
 * `[DataPart(obj)]`, so the wire reply the chat-shell renders is preserved
 * BYTE-FOR-BYTE (the handlers returned `[DataPart(x)]`; the cores return
 * `x`; `Parts.wrap(x) === [DataPart(x)]`).
 *
 * `args` arrive pre-decoded by `wireSkill` per each op's manifest `params`
 * (so `readNote` gets `{path}`, `shareFolder` gets `{folder, with}`, …).
 * Non-declared args (`listFiles.source`, `searchNotes.limit/minScore/
 * filters`) still flow through `decodeArgs`' merged-DataPart object and are
 * read here exactly as before.
 *
 * Import-free (like `apps/agents/src/cores.js`) — every collaborator is
 * threaded via `store`, so this module drags no node/browser deps.
 */

/* ── the pod a file is on, when this device has one attached ──
 * The folio ops that name the pod reach it through the attached pod source's client (`read`, `delete`): the pod
 * client's surface, never a transport. No pod source ⇒ null, and those ops refuse (`folio-no-pod`) rather than answer
 * as if they had done it. A path that climbs out of the folio container is refused (`folio-bad-path`) before any call. */
const CLIMBS = /(^|\/)\.{2}(\/|$)/;

function findFile(store, path) {
  return store.files.find((f) => f.id === path || f.name === path || f.relPath === path) ?? null;
}

function podFileOf(store, target, path) {
  const src = store.getPodSource?.();
  if (!src?.podClient || !src.containerUri) return { none: true };
  const rel = String(target?.relPath ?? target?.id ?? path ?? '').replace(/^\/+/, '');
  if (!rel || CLIMBS.test(rel)) return { bad: true };
  const root = String(src.containerUri).endsWith('/') ? String(src.containerUri) : `${src.containerUri}/`;
  const uri = typeof target?.podUri === 'string' && target.podUri.startsWith(root) ? target.podUri : `${root}${rel}`;
  return { podClient: src.podClient, uri };
}

const isNotFound = (err) => err?.code === 'NOT_FOUND' || err?.status === 404;
const sizeOf = (content) => (typeof content === 'string' ? new TextEncoder().encode(content).length
  : (content?.byteLength ?? content?.length ?? null));

/* ── readNote — a note's text from the pod; without a pod, its name and size and that the text is not shown ── */
export async function readNote(store, args = {}) {
  const target = findFile(store, args.path);
  const pod = podFileOf(store, target, args.path);
  if (pod.bad) return { ok: false, error: 'folio-bad-path' };
  if (!target && pod.none) return { ok: false, error: `No file at "${args.path}".` };
  const reply = { name: target?.name ?? String(args.path), path: target?.id ?? args.path };
  if (target?.bytes != null) reply.bytes = target.bytes;
  if (target?.mime) reply.mime = target.mime;
  if (target?.frontmatter?.embeds) reply.embeds = target.frontmatter.embeds;
  if (pod.none) {
    // what is known here is the row on this device's list; the text is on the pod, and no pod is attached
    return { ...reply, textShown: false,
      message: `${reply.name}: ${target.bytes} bytes, ${target.mime}. Its text is not shown: this device has no pod attached.` };
  }
  try {
    const res = await pod.podClient.read(pod.uri, { decode: 'string' });
    const text = typeof res?.content === 'string' ? res.content : String(res?.content ?? '');
    return { ...reply, textShown: true, text, message: text };
  } catch (err) {
    if (isNotFound(err)) {
      // on the list here, not on the pod: its name and size are known, its text is not
      if (target) return { ...reply, textShown: false, onPod: false,
        message: `${reply.name}: ${target.bytes} bytes, ${target.mime}. Its text is not on your pod.` };
      return { ok: false, error: 'folio-not-on-pod' };
    }
    return { ok: false, error: `readNote failed: ${err?.message ?? err}` };
  }
}

/* ── shareFolder — REAL PodCapabilityToken via autoShare ── */
export async function shareFolder(store, args = {}) {
  const folder       = String(args.folder ?? '').trim();
  const subjectWebid = String(args.with ?? '').trim();
  if (!folder)       return { ok: false, error: 'folder required' };
  if (!subjectWebid) return { ok: false, error: 'with (webid) required' };

  const podRootStr  = store.podRoot || 'https://basis.invalid/';
  const sharePodUri = `${podRootStr.replace(/\/$/, '')}/${folder.replace(/^\//, '').replace(/\/$/, '')}/`;
  try {
    const record = await store.mintShareToken(store.identity, {
      webid:     subjectWebid,
      sharePath: folder,
      podRoot:   podRootStr,
      sharePodUri,
    });
    return {
      ok:      true,
      // the token is made and returned; nothing is sent to the contact, so the reply does not say they have it
      sent:    false,
      message: `Access token made for "${folder}" (${record.mode}) for ${subjectWebid}; it is not sent to them.`,
      share: {
        webid:     record.webid,
        sharePath: record.sharePath,
        podUri:    record.podUri,
        mode:      record.mode,
        issuer:    record.issuer,
        issuedAt:  record.issuedAt,
        expiresAt: record.expiresAt,
        token:     record.token,
      },
      _sync: store.simulateSync(),
    };
  } catch (err) {
    return { ok: false, error: `shareFolder failed: ${err.message ?? err}` };
  }
}

/* ── listFiles — in-process index, or the live pod when asked ── */
export async function listFiles(store, args = {}) {
  // N5 — `source:'pod'` reads the user's real pod (when a pod source is
  // attached).  Falls back to the index (with a `needsPod` flag) otherwise.
  if (args.source === 'pod') {
    const podSource = store.getPodSource();
    if (!podSource?.podClient) {
      return { items: [], source: 'pod', needsPod: true };
    }
    try {
      const items = await store.listPodFolio(podSource.podClient, podSource.containerUri);
      return { items, source: 'pod', _sync: store.simulateSync() };
    } catch (err) {
      return { items: [], source: 'pod', error: `pod list failed: ${err?.message ?? err}` };
    }
  }
  return { items: store.files, source: 'index', _sync: store.simulateSync() };
}

/* ── searchNotes — `/zoek`: pod-search over the note corpus (52.25) ── */
export async function searchNotes(store, args = {}) {
  // Manifest param is `query`; the legacy `text` alias is still honoured.
  const text      = String(args.query ?? args.text ?? '').trim();
  const requested = (args.mode === 'semantic' || args.mode === 'hybrid') ? args.mode : 'lexical';
  if (!text) return { items: [], mode: requested, semantic: false };

  const search = await store.ensureNoteSearch();
  const ready  = search.semanticReady;
  // Asked for semantic/hybrid but the index has no embedder → lexical.
  const mode = (requested !== 'lexical' && !ready) ? 'lexical' : requested;

  const res = await store.searchFolioNotes(search, {
    text, mode, limit: args.limit ?? 20, minScore: args.minScore, filters: args.filters,
  });
  const reply = {
    items:    res.items.map((n) => ({ id: n.id, label: n.name ?? n.title, type: 'file', path: n.path ?? n.id })),
    total:    res.total,
    mode,
    semantic: ready,
  };
  if (mode !== requested) reply.degraded = 'lexical';   // semantic asked, none available
  if (res.code)           reply.code = res.code;
  return reply;
}

/* ── getFileSnapshot — cardSnapshotSkill for /embed-file ── */
export function getFileSnapshot(store, args = {}) {
  const target = store.files.find((f) => f.id === args.path || f.name === args.path);
  if (!target) return { ok: false, error: `No file at "${args.path}".` };
  return {
    id:    target.id,
    type:  'file',
    name:  target.name,
    mime:  target.mime,
    bytes: target.bytes,
    path:  target.id,
    state: target.state ?? 'synced',
  };
}

/* ── verifyPodState — is the file on the pod, and the same size as on the list here ── */
export async function verifyPodState(store, args = {}) {
  const target = findFile(store, args.relPath);
  const pod = podFileOf(store, target, args.relPath);
  if (pod.none) return { ok: false, error: 'folio-no-pod' };
  if (pod.bad)  return { ok: false, error: 'folio-bad-path' };
  const name = target?.name ?? String(args.relPath).split('/').pop();
  try {
    const res = await pod.podClient.read(pod.uri, { decode: 'bytes' });
    const podBytes = sizeOf(res?.content);
    const sameSize = typeof target?.bytes === 'number' && typeof podBytes === 'number' ? podBytes === target.bytes : null;
    return { ok: true, name, onPod: true, sameSize, podBytes, ...(target ? { localBytes: target.bytes } : {}) };
  } catch (err) {
    if (isNotFound(err)) return { ok: true, name, onPod: false };
    return { ok: false, error: `verifyPodState failed: ${err?.message ?? err}` };
  }
}

/* ── deleteFromPod — delete on the pod through its client, then drop the row; no pod ⇒ refused, nothing dropped ── */
export async function deleteFromPod(store, args = {}) {
  const target = findFile(store, args.relPath);
  const pod = podFileOf(store, target, args.relPath);
  if (pod.none) return { ok: false, error: 'folio-no-pod' };
  if (pod.bad)  return { ok: false, error: 'folio-bad-path' };
  try {
    await pod.podClient.delete(pod.uri);
  } catch (err) {
    if (isNotFound(err)) return { ok: false, error: 'folio-not-on-pod' };
    return { ok: false, error: `deleteFromPod failed: ${err?.message ?? err}` };
  }
  const idx = target ? store.files.indexOf(target) : -1;
  if (idx !== -1) store.files.splice(idx, 1);
  const name = target?.name ?? String(args.relPath).split('/').pop();
  return { ok: true, name, deleted: pod.uri, message: `Deleted from your pod: ${name}`, _sync: store.simulateSync() };
}

/* ── downloadFile / saveToMyPod — the cross-pod fetch and copy are not built: refused, never "done" ──
 * Fetching from the sender's pod needs a read grant on THEIR pod and a path the receiver can hold; neither exists
 * yet. A file card that carries its bytes inline is saved by the shell before this op (mobile `buttonSpecials`). */
export function downloadFile() {
  return { ok: false, error: 'folio-not-built' };
}

export function saveToMyPod() {
  return { ok: false, error: 'folio-not-built' };
}

/* ── folioStatus — what this device's list holds; no sync time or share count it does not know ── */
export function folioStatus(store /*, args, ctx */) {
  const synced     = store.files.filter((f) => f.state === 'synced').length;
  const conflicted = store.files.filter((f) => f.state === 'conflict').length;
  return {
    title:         'Folio sync status',
    fileCount:     store.files.length,
    syncedCount:   synced,
    conflictCount: conflicted,
    podAttached:   Boolean(store.getPodSource?.()?.podClient),
  };
}

/**
 * The manifest-derived core map — EXACTLY the folioManifest ops tagged
 * `runtime:'browser'` (the relocatable pod-file set).  `buildFolioSkills`
 * wireSkill-wraps each, and the fitness test asserts route parity against
 * the manifest (a browser op with no core here, or a core with no op,
 * fails CI — the anti-drift guarantee).
 */
export const FOLIO_CORES = Object.freeze({
  readNote,
  shareFolder,
  listFiles,
  searchNotes,
  getFileSnapshot,
  verifyPodState,
  deleteFromPod,
  downloadFile,
  saveToMyPod,
  folioStatus,
});

/* ── Ops WITHOUT a manifest operation (registered directly, not via
 *    wireSkill, so they stay OUT of the manifest route-parity set) ── */

/**
 * searchFiles — name/path substring match.  No manifest op today (the
 * SEMANTIC sibling `searchNotes`/`/zoek` is the declared one); kept as a
 * direct registration.  Reads `{query}` from the decoded first DataPart.
 */
export function searchFiles(store, args = {}) {
  const q = String(args.query ?? '').toLowerCase();
  if (!q) return { items: [] };
  const hits = store.files.filter((f) =>
    f.name.toLowerCase().includes(q) || f.id.toLowerCase().includes(q),
  );
  return { items: hits.map((f) => ({ id: f.id, label: f.name, type: 'file' })) };
}

/**
 * folio_briefSummary — briefSummary. No manifest op (basis's
 * generic `/brief` maps to this named skill); kept as a direct registration.
 */
export function folioBriefSummary(store /*, args, ctx */) {
  if (store.files.length === 0) return { ok: true };
  return {
    count: store.files.length,
    label: `file${store.files.length === 1 ? '' : 's'} in folio`,
  };
}
