/**
 * Reference-counted async resources. Release each acquisition when its owner ends,
 * even while loading; release is idempotent. Idle byte/count budgets exclude active
 * leases, and reacquisition waits for an in-flight unload of the same key.
 */
export const createLeaseCache = <T>(options: {
  load: (key: string) => Promise<T>;
  unload: (key: string, resource: T) => Promise<void>;
  bytes: (resource: T) => number;
  idleBudget: number;
  idleLimit?: number;
  /** Bounds simultaneous downloads/decodes, including resources whose owner already left. */
  maxConcurrentLoads?: number;
}) => {
  const entries = new Map<string, Entry<T>>();
  const unloading = new Map<string, Promise<void>>();
  let sequence = 0;
  let activeLoads = 0;
  const waiting: (() => void)[] = [];
  const load = async (key: string) => {
    if (activeLoads >= (options.maxConcurrentLoads ?? Infinity))
      await new Promise<void>((resolve) => waiting.push(resolve));
    else activeLoads++;
    try {
      // Reacquisition while waiting keeps the original queue position.
      const entry = entries.get(key);
      if (entry?.refs === 0 && !entry.keepWarm) {
        entries.delete(key);
        throw new DOMException("Resource no longer requested", "AbortError");
      }
      return await options.load(key);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else activeLoads--;
    }
  };
  const trim = () => {
    const idle = [];
    let bytes = 0;
    for (const [key, { refs, idleAt, loaded }] of entries) {
      if (refs || !loaded) continue;
      bytes += loaded.bytes;
      idle.push({ key, idleAt, loaded });
    }
    idle.sort((a, b) => a.idleAt - b.idleAt);
    let count = idle.length;
    for (const { key, loaded } of idle) {
      if (bytes <= options.idleBudget && count <= (options.idleLimit ?? 64)) break;
      bytes -= loaded.bytes;
      count--;
      entries.delete(key);
      const pending = options.unload(key, loaded.resource);
      unloading.set(key, pending);
      void pending.then(
        () => {
          if (unloading.get(key) === pending) unloading.delete(key);
        },
        () => {
          if (unloading.get(key) === pending) unloading.delete(key);
        },
      );
    }
  };
  return {
    acquire: (key: string) => {
      let entry = entries.get(key);
      if (!entry) {
        const loading = Promise.resolve(unloading.get(key)).then(() => load(key));
        entry = { refs: 0, idleAt: 0, loading };
        entries.set(key, entry);
        const current = entry;
        void loading.then(
          (resource) => {
            current.loaded = { resource, bytes: options.bytes(resource) };
            trim();
          },
          () => {
            if (entries.get(key) === current) entries.delete(key);
          },
        );
      }
      entry.refs++;
      const current = entry;
      let released = false;
      return {
        resource: entry.loading,
        /** Skip pending work only when every owner cancelled before dispatch. */
        release: (mode?: "cancelQueued") => {
          if (released) return;
          released = true;
          // A normal release may intentionally warm the cache for a later scene.
          if (mode !== "cancelQueued") current.keepWarm = true;
          current.refs--;
          current.idleAt = ++sequence;
          trim();
        },
      };
    },
  };
};

type Entry<T> = {
  refs: number;
  idleAt: number;
  loaded?: { resource: T; bytes: number };
  keepWarm?: boolean;
  loading: Promise<T>;
};
