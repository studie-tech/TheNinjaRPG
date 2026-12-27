import type { AnimationClip } from "three";

/** Share a composed clip by ordered input identities without retaining released models. */
export const createComposedClipCache = <Key extends object>() => {
  type Entry = { next: WeakMap<Key, Entry>; clip?: AnimationClip };
  const roots = new WeakMap<AnimationClip, Entry>();

  return (
    body: AnimationClip,
    orderedKeys: Iterable<Key>,
  ): { clip?: AnimationClip } => {
    let entry = roots.get(body);
    if (!entry) {
      entry = { next: new WeakMap() };
      roots.set(body, entry);
    }
    for (const key of orderedKeys) {
      let child: Entry | undefined = entry.next.get(key);
      if (!child) {
        child = { next: new WeakMap() };
        entry.next.set(key, child);
      }
      entry = child;
    }
    return entry;
  };
};
