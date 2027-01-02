/**
 * circleLists — the composable LISTS feature over the substrate (the container UI).
 *
 * A `list` CONTAINER whose entries are `list-item` CHILDREN (containment), and — since the child type is
 * now POLICY-DRIVEN (`buildAcceptsPolicy` + `resolveAddInContainer`, not a hardcoded `list`→`list-item`) — a
 * `list-item` is itself a container that accepts SUB-items: the offer→list→tasks→subtasks nesting made real.
 * One per-circle `CircleItemStore`; the panel (web `openListsPanel` / RN `CircleListsScreen`) renders a list
 * via `projectContainer` + the per-platform container card. PERSISTENT (web IDB / mobile AsyncStorage); the
 * `accepts` policy is the SURFACING contract other apps extend (a notes app could declare "a list accepts
 * notes" without this module knowing). web≡mobile: both shells reuse this module.
 */
import {
  createCircleStores, memoryDataSource, addChildTo, projectContainer,
  buildAcceptsPolicy, resolveAddInContainer, subtaskSpawnRefusal,
} from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { TASKS_ACCEPTS_MANIFEST } from './tasksInLists.js';

// Re-export so a shell importing from circleLists gets the tasks-in-lists declaration alongside the module.
export { TASKS_ACCEPTS_MANIFEST } from './tasksInLists.js';

// The three container schemas are CANONICAL types now (`@onderling/item-types`), not this module's own.
// They had to be: a type the circle's shared store must hold is a shared noun, and registering them on a
// private registry is what gave lists a second store per circle — the thing the architecture calls a
// defect ("two stores for one circle is a defect, not a design").

/**
 * The lists feature's manifest-style `accepts` declaration (surfacing): a `list` CONTAINS
 * `list-item`s; a `list-item` CONTAINS sub-items (the composable nesting). `buildAcceptsPolicy` merges this
 * with any other apps' declarations, so what a container accepts is EXTENSIBLE, not baked into this module.
 */
/**
 * An entry's words as every door shows them: how many before the words when more than one ("2× Halfvolle melk 1 L").
 * The ONE formatter (the read model's label, the lists ops' replies, the shop visit), so web, phone and bot say the same.
 * @param {{text?: string, quantity?: number}} item
 */
export function entryWords(item) {
  const text = item?.text ?? '';
  return Number.isInteger(item?.quantity) && item.quantity > 1 ? `${item.quantity}× ${text}` : text;
}

export const LISTS_ACCEPTS_MANIFEST = Object.freeze({
  app: 'lists',
  accepts: {
    list:        [{ type: 'list-item', op: 'addItem', default: true }],
    'list-item': [{ type: 'list-item', op: 'addItem', default: true }],   // sub-items → arbitrary nesting
    // A board accepts an item OR a sub-list, NO default → the ambiguous case (the type picker fires).
    board:       [{ type: 'list-item', op: 'addItem' }, { type: 'list', op: 'addItem' }],
  },
});

/**
 * A self-contained lists service: per-circle store + policy-driven create/add/complete/remove + render tree.
 *
 * `peekStoreFor` (optional, with `storeFor`) answers a read's look at a circle's store, null while it is not built:
 * the agent's `circleStorePeek`. Exposed as `peekStore(circleId)`.
 *
 * `openForWrite` (optional, with `storeFor`) opens a circle before a write from outside the lists' ops (a share), so
 * the circle's sync runs (basis's `openCircleForWrite` over the agent's `ensureCircleSync`). Exposed as
 * `openForWrite(circleId)`; its answer passes through (`{refused: 'left'|'removed'|null}`).
 *
 * `rootPrefix` (optional) is the logical root the per-circle stores namespace under. It's the seam for the
 * L1b pod tier: pass `podGroupPrefix(podRoot)` (`<podRoot>/group/`) alongside a sealed pod DataSource so the
 * store's physical keys BE the canonical `resourceUriFor` pod URIs (`<podRoot>/group/<circleId>/items/<id>.json`).
 * Omitted → `createCircleStores`' `mem://circles/` default (the no-pod memory/IDB path).
 */
export function makeCircleLists({ storeFor, peekStoreFor = null, openForWrite = null, dataSource, manifests, rootPrefix } = {}) {
  // WHICH STORE. A composition that has one — every production shell — passes `storeFor`, the circle's
  // own `CircleItemStore`, and lists then live where every other item lives: one store per circle, on the
  // one fan-out path, obeying the circle's data-move branch (fan-out · pod-signal · pod-only · ref+blob)
  // like a task or a message. That is the whole sharing story, and it is not this module's to invent.
  //
  // `dataSource` stays for tests and for a composition with no circle stores: it builds a private
  // registry + stores exactly as before. It is the fallback, not the path.
  const own = storeFor ? null : (() => {
    const registry = createRegistry();
    registerCanonicalTypes(registry);   // the container types are canonical now — no private registration
    return createCircleStores({ dataSource: dataSource || memoryDataSource(), registry, rootPrefix });
  })();
  const s = (circleId) => {
    if (!storeFor) return own.getStore(circleId);
    const store = storeFor(circleId);
    // A composition that promised a store and cannot produce one is a wiring fault, and it must SAY so:
    // silently falling back to a private store is how this feature came to have two of them.
    if (!store) throw new Error(`circleLists: no store for circle "${circleId}" — the composition wired storeFor but it returned nothing`);
    return store;
  };
  const peek = (circleId) => {
    if (typeof peekStoreFor === 'function') { try { return peekStoreFor(circleId) ?? null; } catch { return null; } }
    try { return s(circleId); } catch { return null; }
  };
  const CONTAINER_TYPES = ['list', 'board'];   // heterogeneous containers rendered by the panel (no row-actions)
  // The accepted-child ops that are another app's own verb, with rules of their own: the child is made by that op,
  // never by this service (see `addItem`). Today one: a task's subtask.
  const OWN_VERB_OPS = new Set(['addSubtask']);
  // …and whether the viewer may add such a kind under THIS item, by that op's own rule (the one the op refuses by), so a
  // row never offers a "+ add" that refuses the person who taps it. A viewer not known yet may not (`{ id, isAdmin }`).
  const MAY_ADD = {
    addSubtask: (parent, viewer) => subtaskSpawnRefusal({ parent, actor: viewer?.id ?? null, isAdminish: viewer?.isAdmin === true }) === null,
  };
  const mayAdd = (kind, item, viewer) => (typeof MAY_ADD[kind.op] === 'function' ? MAY_ADD[kind.op](item, viewer) : true);

  // The accepts policy: the lists declaration + the tasks-in-lists declaration (a list/list-item ALSO accepts
  // a `task` child — the nesting made real) + any injected extras (other apps extending what a list holds).
  // Order matters: LISTS first so `list-item` stays the DEFAULT child; TASKS adds `task` as a non-default
  // alternative the picker offers. (buildAcceptsPolicy is first-declarer-per-child-type wins.)
  const policy = buildAcceptsPolicy([
    LISTS_ACCEPTS_MANIFEST, TASKS_ACCEPTS_MANIFEST, ...(Array.isArray(manifests) ? manifests : []),
  ]);

  // Render shape per type — a node can-add iff its type accepts ≥1 child type (policy-driven, not hardcoded).
  const renderFor = (item, viewer) => {
    const canAdd = policy.acceptsFor(item.type).some((k) => mayAdd(k, item, viewer));
    if (CONTAINER_TYPES.includes(item.type)) return { label: item.text, canAdd };   // list/board = container, no row-actions
    const done = item.completedAt != null;
    return {
      label: `${done ? '✓ ' : ''}${entryWords(item)}`,
      rowActions: done ? ['removeItem'] : ['markComplete', 'removeItem'],
      canAdd,
    };
  };

  return {
    // The per-circle store registry, exposed so the app-level cross-circle SHARE op (`circleShare.js`)
    // threads shareIntoAudience / resolveSharedRef through the SAME stores this service persists to.
    // With `storeFor` injected there is no registry of our own to hand out — the caller already holds
    // the circle's stores, which is the point — so this is the private-registry case only.
    stores: own,
    /** The circle's store, however this service was composed. One place that answers "which store". */
    storeFor: s,
    /**
     * Before a write that does not come through the lists' own ops (a share): open the circle, so its sync runs and the
     * write fans to the members. A composition over the circle store passes `openForWrite` (the agent's
     * `ensureCircleSync`); without one there is nothing to open (a private registry syncs nothing).
     */
    openForWrite: async (circleId) => (typeof openForWrite === 'function' ? (await openForWrite(circleId)) ?? null : null),
    /**
     * A READ's look at the circle's store: null while it is not built, so a read never builds (and caches) a store before
     * its medium exists, as `hostCircles.storeFor` does for a post's read. A composition over the circle store passes
     * `peekStoreFor` (the agent's `circleStorePeek`); without one this is `storeFor` (a private registry builds nothing
     * that could come too early).
     */
    peekStore: (circleId) => peek(circleId),
    /**
     * A new list. `opts.defaultChild` — one of the kinds a list accepts — is what a bare add to THIS list makes (a
     * chores list: `task`); one the list type does not accept is not stored, so the type's default applies.
     */
    createList: (circleId, text, by, { defaultChild } = {}) => {
      const ok = typeof defaultChild === 'string' && policy.acceptsFor('list').some((a) => a.type === defaultChild);
      return s(circleId).put({ type: 'list', text, ...(ok ? { defaultChild } : {}) }, { by });
    },
    createBoard: (circleId, text, by) => s(circleId).put({ type: 'board', text }, { by }),   // multi-type container
    /**
     * Add a child to a container — the child TYPE is resolved from the container type's `accepts` (not fixed).
     * `opts.hint` names a specific accepted child type (e.g. a UI picker for an ambiguous container). Returns
     * the created child, or null when the container isn't found / accepts nothing / the type is ambiguous, or
     * `{ through: { op, type, text } }` when the kind is made by another app's own verb (a task's subtask): nothing is
     * written, the caller dispatches that op.
     */
    async addItem(circleId, containerId, text, by, { hint, ref, quantity } = {}) {
      const store = s(circleId);
      const container = await store.get(containerId);
      if (!container) return null;
      const r = resolveAddInContainer({ container, acceptsFor: policy.acceptsFor, body: hint ? `${hint} ${text}` : text });
      if (!r) return null;                                  // container accepts nothing
      if (r.ambiguous) return { ambiguous: r.ambiguous };  // ≥2 accepted types, no default → the shell shows a type
                                                           // picker, then re-calls addItem(…, { hint: <chosen type> })
      const childText = (r.body && r.body.trim()) ? r.body.trim() : text;
      // A kind its own app's verb makes (a task's subtask: the tasks app's `addSubtask`, which holds who may and how
      // deep) is never written here as a plain contained child: the answer names that op, and the caller dispatches it.
      if (OWN_VERB_OPS.has(r.op)) return { through: { op: r.op, type: r.type, text: childText } };
      // a THING the entry stands for rides as a plain reference in its own embeds (never read here); how many beside the words
      const thing = ref && typeof ref.type === 'string' && typeof ref.ref === 'string' ? { embeds: [{ type: ref.type, ref: ref.ref, rel: 'refers' }] } : {};
      const many = Number.isInteger(quantity) && quantity > 1 ? { quantity } : {};
      return addChildTo(store, containerId, { type: r.type, text: childText, completedAt: null, createdBy: by, ...thing, ...many });
    },
    async markDone(circleId, itemId, by) {
      const it = await s(circleId).get(itemId);
      // who ticked it, as the tasks record who completed one (`completedBy`): the write's person
      return it ? s(circleId).put({ ...it, completedAt: Date.now(), ...(by ? { completedBy: by } : {}) }, { by }) : null;
    },
    remove:    (circleId, itemId) => s(circleId).delete(itemId),
    listLists: (circleId) => s(circleId).listByType('list'),
    /** Every top-level CONTAINER in the circle (lists + boards), each tagged with its `type`. */
    async listContainers(circleId) {
      const all = await s(circleId).list();
      return all.filter((i) => CONTAINER_TYPES.includes(i.type));
    },
    /** A container's tree; `opts.viewer` (`{ id, isAdmin }`, the one `listsViewer` answers) decides a row's "+ add". */
    tree:      (circleId, listId, { viewer } = {}) => projectContainer(s(circleId), listId, { renderFor: (item) => renderFor(item, viewer) }),
    /**
     * A SCREEN'S READS: the containers and one container's tree, through the look (`peekStore`), never building a store.
     * Before the circle opens they show nothing (no containers, no tree); the screen follows its circle, and the agent
     * says the circle changed when it opens one, so the rows come then. Both shells' lists views read through these.
     */
    async lookContainers(circleId) {
      const store = peek(circleId);
      if (!store) return [];
      return (await store.list()).filter((i) => CONTAINER_TYPES.includes(i.type));
    },
    async lookTree(circleId, listId, { viewer } = {}) {
      const store = peek(circleId);
      return store ? projectContainer(store, listId, { renderFor: (item) => renderFor(item, viewer) }) : null;
    },
    /** The accepted child kinds for a container type, and whether the choice is AMBIGUOUS (≥2, no default). */
    addKinds(containerType) {
      const kinds = policy.acceptsFor(containerType);
      return { kinds, ambiguous: kinds.length > 1 && !kinds.some((k) => k.default) };
    },
    acceptsFor: policy.acceptsFor,   // exposed so a shell can offer a type picker when a container is ambiguous
  };
}
