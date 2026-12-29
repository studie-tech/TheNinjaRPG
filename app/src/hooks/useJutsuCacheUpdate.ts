import { type QueryClient, type QueryKey, useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import {
  getArrangedJutsus,
  getJutsusWithEquipped,
  getLoadoutEquippedJutsus,
  hasLoadoutInventoryMismatch,
} from "@/deltas/jutsu";
import { prepareQueryUpdate, updateQueryCache } from "@/utils/queryCache";
import type { UserJutsuFilteringSchema } from "@/validators/jutsu";

/** Bind confirmed changes of owned jutsu to every loaded jutsu list, whatever its filter. */
export const useJutsuCacheUpdate = () => {
  const client = useQueryClient();
  /** Capture each loaded list's revision before the change can reach the server. */
  const prepareJutsuUpdate = () => prepareListings(client);
  /**
   * Patch each list with the filter it was read with. A list whose rows `update` cannot
   * derive, or without a captured revision, is read again.
   */
  const updateJutsuRows = (
    update: (
      rows: UserJutsus,
      input: UserJutsuFilteringSchema,
    ) => UserJutsus | undefined,
    snapshot: ReturnType<typeof prepareJutsuUpdate>,
  ) =>
    Promise.all(
      getListings(client).map(({ queryKey, queryHash }) =>
        updateQueryCache<UserJutsus>(
          client,
          queryKey,
          (rows) => update(rows, getUserJutsusInput(queryKey)),
          { revision: snapshot.get(queryHash) },
        ),
      ),
    );
  return { prepareJutsuUpdate, updateJutsuRows };
};

/** Bind a loadout selection's confirmed equipment to every loaded jutsu list. */
export const useLoadoutJutsusCacheUpdate = () => {
  const client = useQueryClient();
  const listings = () => getListings(client);
  /** Capture each loaded list's revision before the selection can change equipment. */
  const prepareLoadoutJutsusUpdate = () => prepareListings(client);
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
        const input = getUserJutsusInput(query.queryKey);
        const staleInventory =
          preview &&
          hasLoadoutInventoryMismatch(
            client.getQueryData<UserJutsus>(query.queryKey),
            preview,
            input,
          );
        if (preview && preview.destination.id !== preview.activeId && !staleInventory)
          return undefined;
        return updateQueryCache<UserJutsus>(
          client,
          query.queryKey,
          equippedJutsuIds && !staleInventory
            ? (rows) => getLoadoutEquippedJutsus(rows, equippedJutsuIds, input)
            : undefined,
          { revision: snapshot.get(query.queryHash) },
        );
      }),
    );
  /**
   * Show equip flags the server has not confirmed: a change in flight, or the flags from
   * before it. Lists being read or changed since `snapshot` keep their rows.
   */
  const showLoadoutJutsus = (
    equippedJutsuIds: string[],
    snapshot: ReturnType<typeof prepareLoadoutJutsusUpdate>,
  ) =>
    Promise.all(
      listings().map((query) =>
        updateQueryCache<UserJutsus>(
          client,
          query.queryKey,
          (rows) => getJutsusWithEquipped(rows, equippedJutsuIds),
          { revision: snapshot.get(query.queryHash), refetch: false },
        ),
      ),
    );
  /** Patch each list after a confirmed loadout change; unknown memberships are read again. */
  const updateArrangedJutsus = (
    change: Parameters<typeof getArrangedJutsus>[1],
    snapshot: ReturnType<typeof prepareLoadoutJutsusUpdate>,
  ) =>
    Promise.all(
      listings().map((query) =>
        updateQueryCache<UserJutsus>(
          client,
          query.queryKey,
          (rows) => getArrangedJutsus(rows, change, getUserJutsusInput(query.queryKey)),
          { revision: snapshot.get(query.queryHash) },
        ),
      ),
    );
  return {
    prepareLoadoutJutsusUpdate,
    updateLoadoutJutsus,
    showLoadoutJutsus,
    updateArrangedJutsus,
  };
};

/** Every cached list of owned jutsu. */
const getListings = (client: QueryClient) =>
  client
    .getQueryCache()
    .findAll({ queryKey: getQueryKey(api.jutsu.getUserJutsus, undefined, "query") });

/** The revision of every cached list, by query hash. */
const prepareListings = (client: QueryClient) =>
  new Map(
    getListings(client).map((query) => [
      query.queryHash,
      prepareQueryUpdate<UserJutsus>(client, query.queryKey),
    ]),
  );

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
