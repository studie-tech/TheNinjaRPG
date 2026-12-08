import { gunzipSync, gzipSync } from "node:zlib";
import type { ExtraState } from "@/libs/combat/types";

/*
 * Every action and poll reads the whole battle row, and most of its bytes are catalogs
 * frozen at initiation. A row can keep them gzipped in `Battle.catalogs`, which shrinks each
 * read several times over while combat still loads its complete state in one query.
 * Turn updates rewrite `revealedActions`, `dungeon`, `encounter` and `replayVersion` with
 * JSON_SET, so those, and every key not listed below, stay in `extraState`. Rows without
 * catalogs hold their whole state as JSON and read unchanged. SQL reaches only the JSON
 * columns: a data migration that reshapes content inside live battles' catalogs has to
 * decode `Battle.catalogs` in code.
 */

/**
 * Whether writes move the catalogs out of the JSON column. A build that predates
 * `Battle.catalogs` reads only the JSON column and settles a moved battle without its
 * settings, quests or villages rather than failing, so no such build may serve requests
 * while these rows exist. Turning writes off is always safe: every reader here accepts both
 * row formats.
 */
export const WRITE_COMPRESSED_CATALOGS = true;

/** The stored catalog keys; only a full extraState write may change them. */
const STORED_CATALOG_KEYS = [
  "jutsus",
  "jutsuReskins",
  "items",
  "bloodlines",
  "bloodrightChanges",
  "enemySkills",
  "sageModes",
  "villages",
  "anbuSquads",
  "keystoneItems",
  "wars",
  "aiProfiles",
  "relations",
  "clans",
  "userQuests",
  "completedQuests",
  "questData",
  "bounties",
  "bountySignups",
  "settings",
  "profileCacheSnapshots",
  "sectorExclusiveRaids",
] as const satisfies readonly (keyof ExtraState)[];

type StoredCatalogKey = (typeof STORED_CATALOG_KEYS)[number];
type StoredExtraState = Omit<ExtraState, StoredCatalogKey> &
  Partial<Pick<ExtraState, StoredCatalogKey>>;

/** Split a battle's extraState into its JSON column and the compressed catalogs column. */
export const packBattleExtraState = (
  state: ExtraState,
  compress = WRITE_COMPRESSED_CATALOGS,
): { extraState: ExtraState; catalogs: Buffer | null } => {
  if (!compress) return { extraState: state, catalogs: null };
  const extraState: StoredExtraState = { ...state };
  const catalogs: Partial<ExtraState> = {};
  for (const key of STORED_CATALOG_KEYS) {
    if (state[key] === undefined) continue;
    Object.assign(catalogs, { [key]: state[key] });
    delete extraState[key];
  }
  // The column keeps its in-memory type; fetchBattle restores the omitted catalogs.
  return {
    extraState: extraState as ExtraState,
    catalogs: gzipSync(JSON.stringify(catalogs)),
  };
};

/** Rebuild the complete extraState from both columns; rows without catalogs are already complete. */
export const unpackBattleExtraState = (
  extraState: ExtraState,
  catalogs: Uint8Array | null,
): ExtraState =>
  catalogs ? mergeCatalogs(extraState, decodeCatalogs(catalogs)) : extraState;

/** Decoded catalogs this instance read, by battle, with the SHA-256 of the stored bytes. */
export type HeldBattleCatalogs = { revision: string; json: string };

/*
 * Each action and poll of a battle reads its row again, while the catalogs change only on a
 * full extraState write. The read sends the revision this instance holds, and the row returns
 * the catalogs only when their SHA-256 differs, so a held battle reads and inflates them once.
 * The held copy is checked against the row in the same statement and is never stale; a
 * shared cache would need a read of its own before the battle's single query. Entries are
 * immutable JSON text that every read parses into its own copy.
 */
const heldCatalogs = new Map<string, HeldBattleCatalogs>();
const HELD_CATALOGS_LIMIT = 64;

/** The decoded catalogs this instance holds for a battle, to name in its next read. */
export const findHeldBattleCatalogs = (battleId: string) => heldCatalogs.get(battleId);

/**
 * Rebuild extraState from a read that named `held`: `catalogs` are the stored bytes when
 * their `revision` differs from the held one, and null when it matches.
 */
export const unpackHeldBattleExtraState = (
  battleId: string,
  extraState: ExtraState,
  read: { revision: string | null; catalogs: Uint8Array | null },
  held: HeldBattleCatalogs | undefined,
): ExtraState => {
  if (read.revision === null) return extraState;
  let entry = held;
  if (read.catalogs) {
    entry = { revision: read.revision, json: decodeCatalogs(read.catalogs) };
  } else if (entry?.revision !== read.revision) {
    throw new Error(`Battle ${battleId} omitted catalogs this instance does not hold`);
  }
  heldCatalogs.delete(battleId);
  heldCatalogs.set(battleId, entry);
  while (heldCatalogs.size > HELD_CATALOGS_LIMIT) {
    const oldest = heldCatalogs.keys().next().value;
    if (oldest !== undefined) heldCatalogs.delete(oldest);
  }
  return mergeCatalogs(extraState, entry.json);
};

/** Inflate stored catalogs to JSON text. */
const decodeCatalogs = (catalogs: Uint8Array) =>
  // SQL migrations cannot rewrite gzip. Battles captured with an Elder rank
  // keep Jonin requirements, rewards and profile baselines until settlement.
  gunzipSync(catalogs)
    .toString("utf8")
    .replace(/"(rank|requiredRank|reward_rank)"\s*:\s*"ELDER"/g, '"$1":"JONIN"');

/** Parse a private copy of the catalogs under the row's own extraState keys. */
const mergeCatalogs = (extraState: ExtraState, json: string): ExtraState => ({
  ...(JSON.parse(json) as Partial<ExtraState>),
  ...extraState,
});
