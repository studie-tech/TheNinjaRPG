import { hashKey, type QueryKey, useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import {
  getEquippedJutsus,
  getLoadoutEquippedJutsus,
  hasUnownedLoadoutJutsu,
} from "@/deltas/jutsu";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { prepareQueryUpdate, updateQueryCache } from "@/utils/queryCache";
import type { UserJutsuFilteringSchema } from "@/validators/jutsu";

/** Bind jutsu equipment reconciliation to the initiating filter and refresh other memberships. */
export const useJutsuCacheUpdate = (input: UserJutsuFilteringSchema) => {
  const utils = api.useUtils();
  const cache = useQueryCacheUpdate<RouterOutputs["jutsu"]["getUserJutsus"]>(
    getQueryKey(api.jutsu.getUserJutsus, input, "query"),
  );
  /** Capture the filter and query revision before later renders can change the selection. */
  const prepareJutsuUpdate = () => ({ query: cache.prepareUpdate(), input });
  /** Patch the initiating filter and refresh other filters, whose rows may also change. */
  const updateJutsuRows = async (
    update: (
      rows: UserJutsus,
      input: UserJutsuFilteringSchema,
    ) => UserJutsus | undefined,
    snapshot: ReturnType<typeof prepareJutsuUpdate>,
  ) => {
    void utils.jutsu.getUserJutsus.invalidate(undefined, {
      predicate: (query) => hashKey(query.queryKey) !== hashKey(snapshot.query.key),
    });
    await cache.updateCache((rows) => update(rows, snapshot.input), snapshot.query);
  };
  /** Reconcile a confirmed equip change across the jutsu lists. */
  const updateJutsus = (
    userJutsuId: string,
    change: RouterOutputs["jutsu"]["toggleEquip"]["data"],
    snapshot: ReturnType<typeof prepareJutsuUpdate>,
  ) =>
    updateJutsuRows(
      (rows, filter) => getEquippedJutsus(rows, userJutsuId, change, filter),
      snapshot,
    );
  return { prepareJutsuUpdate, updateJutsus, updateJutsuRows };
};

/** Bind a loadout selection's confirmed equipment to every loaded jutsu list. */
export const useLoadoutJutsusCacheUpdate = () => {
  const client = useQueryClient();
  const listings = () =>
    client
      .getQueryCache()
      .findAll({ queryKey: getQueryKey(api.jutsu.getUserJutsus, undefined, "query") });
  /** Capture each loaded list's revision before the selection can change equipment. */
  const prepareLoadoutJutsusUpdate = () =>
    new Map(
      listings().map((query) => [
        query.queryHash,
        prepareQueryUpdate<UserJutsus>(client, query.queryKey),
      ]),
    );
  /** Patch the equip flags of each list; a list without a captured revision is read again. */
  const updateLoadoutJutsus = (
    equippedJutsuIds: string[] | undefined,
    snapshot: ReturnType<typeof prepareLoadoutJutsusUpdate>,
    preview?: Extract<
      RouterOutputs["jutsu"]["previewJutsuLoadout"],
      { success: true }
    >["preview"],
  ) =>
    Promise.all(
      listings().map((query) => {
        const staleOwnership =
          preview &&
          hasUnownedLoadoutJutsu(
            client.getQueryData<UserJutsus>(query.queryKey) ?? [],
            preview.entries,
          );
        if (preview?.isActive === false && !staleOwnership) return undefined;
        return updateQueryCache<UserJutsus>(
          client,
          query.queryKey,
          equippedJutsuIds && !staleOwnership
            ? (rows) =>
                getLoadoutEquippedJutsus(
                  rows,
                  equippedJutsuIds,
                  getUserJutsusInput(query.queryKey),
                )
            : undefined,
          { revision: snapshot.get(query.queryHash) },
        );
      }),
    );
  return { prepareLoadoutJutsusUpdate, updateLoadoutJutsus };
};

/** The filter a `getUserJutsus` query key was read with. */
const getUserJutsusInput = (key: QueryKey): UserJutsuFilteringSchema => {
  const meta = key[1];
  return (
    (meta && typeof meta === "object" && "input" in meta
      ? (meta.input as UserJutsuFilteringSchema | undefined)
      : undefined) ?? {}
  );
};

type UserJutsus = RouterOutputs["jutsu"]["getUserJutsus"];
