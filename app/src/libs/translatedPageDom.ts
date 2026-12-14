/**
 * Keeps React's DOM commits working on a page the browser has machine-translated.
 *
 * Page translation (Google Translate in Chrome, and translators that work the same way)
 * replaces every text node it translates with `<font>` elements and detaches the
 * original. React still holds the original node, so its next `removeChild` of that node,
 * or `insertBefore` with it as the reference, throws `NotFoundError` and the nearest
 * error boundary replaces the screen (facebook/react#11538). Any conditional text that
 * sits beside an element can trigger it, so no per-component fix reaches every case.
 *
 * Installed once on the client before hydration, the guard completes each call the way
 * React meant it when the DOM no longer matches:
 * - a child that left this parent is removed from wherever it now sits inside it, and a
 *   child already detached needs no removal;
 * - a node inserted before a reference that left this parent goes before the direct
 *   child that now holds the reference, or at the end when the reference is detached,
 *   so new content still appears.
 * Calls whose nodes match the DOM run the native methods unchanged.
 *
 * React writes later changes of a text node into the detached original, so translated
 * text that React edits in place keeps its earlier wording. Screens that swap a whole
 * view or lesson key the swapped element so React replaces it rather than editing text
 * nodes in it, and values that change in place are marked `translate="no"`.
 */
export const installTranslatedPageDomGuard = ({
  nodePrototype = Node.prototype,
  onMismatch,
}: {
  nodePrototype?: Node;
  onMismatch?: (operation: TranslatedDomOperation) => void;
} = {}) => {
  const guarded = nodePrototype as GuardedNode;
  if (guarded[GUARD]) return;

  const nativeRemoveChild = guarded.removeChild;
  const nativeInsertBefore = guarded.insertBefore;

  guarded.removeChild = function removeChild<T extends Node>(this: Node, child: T): T {
    if (child.parentNode === this) return nativeRemoveChild.call(this, child) as T;
    onMismatch?.("removeChild");
    const holder = child.parentNode;
    if (holder && this.contains(child)) nativeRemoveChild.call(holder, child);
    return child;
  };

  guarded.insertBefore = function insertBefore<T extends Node>(
    this: Node,
    node: T,
    reference: Node | null,
  ): T {
    if (!reference || reference.parentNode === this) {
      return nativeInsertBefore.call(this, node, reference) as T;
    }
    onMismatch?.("insertBefore");
    return nativeInsertBefore.call(
      this,
      node,
      directChildHolding(this, reference),
    ) as T;
  };

  guarded[GUARD] = { removeChild: nativeRemoveChild, insertBefore: nativeInsertBefore };
};

/** Restore the native methods; for tests, which share one DOM across suites. */
export const removeTranslatedPageDomGuard = (nodePrototype: Node = Node.prototype) => {
  const guarded = nodePrototype as GuardedNode;
  const natives = guarded[GUARD];
  if (!natives) return;
  guarded.removeChild = natives.removeChild;
  guarded.insertBefore = natives.insertBefore;
  delete guarded[GUARD];
};

/** The child of `parent` that contains `node`, or null (append) when none does. */
const directChildHolding = (parent: Node, node: Node) => {
  let current: Node | null = node;
  while (current && current.parentNode !== parent) current = current.parentNode;
  return current;
};

/** Holds the native methods; a string key survives a re-evaluated module, unlike a fresh symbol. */
const GUARD = "__tnrTranslatedPageDomGuard";

type GuardedNode = Node & {
  [GUARD]?: Pick<Node, "removeChild" | "insertBefore">;
};

export type TranslatedDomOperation = "removeChild" | "insertBefore";
