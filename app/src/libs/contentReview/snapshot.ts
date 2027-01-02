import alea from "alea";
import { z } from "zod";
import {
  CONTENT_AUDIT_INTERVAL_HOURS,
  CONTENT_PROPOSAL_RETENTION_DAYS,
  type ContentAuditFocus,
  ContentAuditFocuses,
  type ContentProposalEntityType,
  IMG_AVATAR_DEFAULT,
} from "@/drizzle/constants";
import {
  selectContentProposalForRecentSuggestions,
  selectDataBattleActionForUsageStats,
  selectGameAssetForBuildAuditSnapshot,
  selectUserItemForOwnerCounts,
  selectUserJutsuForOwnerCounts,
} from "@/queries/contentReview";
import { listSplashAnnouncements } from "@/queries/splash";
import type { DrizzleClient } from "@/server/db";
import { DAY_S, HOUR_S, secondsFromNow } from "@/utils/time";
import { agentAuditOutputSchema, visualCheckSchema } from "@/validators/contentReview";
import {
  type ContentEntity,
  editableOf,
  entityKey,
  loadAllEntities,
  pick,
} from "./entities";
import { isEpidemicConfigured } from "./epidemic";
import { expireStaleEvidence } from "./outdate";
import { questSceneAssetIds } from "./paths";
import { contentVersion } from "./version";

/**
 * Everything the audit reads: visible content of the run's focus with versions and usage,
 * the asset library, which media services are available, open suggestions and recent
 * decisions (so rejected ideas are not repeated), and the JSON schemas its answers must
 * match. Suggestions whose usage data expired are outdated first. Entities come most used
 * first when the focus reads usage and in a per-run shuffled order otherwise, cut to keep the
 * response under MAX_SNAPSHOT_BYTES.
 */
export const buildAuditSnapshot = async (
  client: DrizzleClient,
  requested: ContentAuditFocus | "rotate",
) => {
  const now = new Date();
  const focus = resolveFocus(requested, now);
  const view = VIEWS[focus];
  await expireStaleEvidence(client);
  const [entityLists, stats, owners, assets, recent, announcements] = await Promise.all(
    [
      Promise.all(view.types.map((type) => loadAllEntities(client, type))),
      view.hasUsage ? usageStats(client) : Promise.resolve(new Map<string, Usage>()),
      focus === "balance"
        ? ownerCounts(client)
        : Promise.resolve(new Map<string, number>()),
      view.assets.length
        ? selectGameAssetForBuildAuditSnapshot(client, view)
        : Promise.resolve([]),
      recentSuggestions(client),
      focus === "splash" ? listSplashAnnouncements(client) : Promise.resolve([]),
    ],
  );
  const visible = entityLists.flat().filter((entity) => !entity.isHidden);
  const assetUse = countAssetUse(visible);
  const imageUse = new Map<string, number>();
  for (const entity of visible) {
    if (entity.image) imageUse.set(entity.image, (imageUse.get(entity.image) ?? 0) + 1);
  }
  const rows = visible.map((entity) => {
    const usage = stats.get(entityKey(entity.type, entity.id));
    return {
      type: entity.type,
      id: entity.id,
      v: entity.version,
      fields: view.fields(entity),
      ...(usage ? { casts30d: usage.casts, winRate30d: usage.winRate } : {}),
      ...(owners.has(entity.id) ? { owners: owners.get(entity.id) } : {}),
      ...(focus === "visual"
        ? {
            placeholderImage: !entity.image || entity.image === IMG_AVATAR_DEFAULT,
            imageSharedBy: entity.image ? (imageUse.get(entity.image) ?? 1) - 1 : 0,
          }
        : {}),
    };
  });
  // Ties, which are every row on a focus without usage, get an order that changes with every
  // scheduled run, so a trimmed snapshot shows the audit a different part of the content.
  const run = auditRun(now);
  const tieBreak = new Map(
    rows.map((row) => [row, alea(`${run}:${row.type}:${row.id}`)()]),
  );
  rows.sort(
    (a, b) =>
      Number(b.type === "SPLASH") - Number(a.type === "SPLASH") ||
      (b.casts30d ?? 0) - (a.casts30d ?? 0) ||
      (tieBreak.get(a) ?? 0) - (tieBreak.get(b) ?? 0),
  );
  const snapshot = {
    generatedAt: now.toISOString(),
    ...(focus === "splash"
      ? {
          announcements,
          splashCatalog: visible
            .filter((entry) => entry.type === "SPLASH")
            .map((entry) => ({
              id: entry.id,
              name: entry.name,
              topicKey: entry.editable.topicKey,
              enabled: entry.editable.enabled,
              href: entry.editable.href,
              videoUrl: entry.editable.videoUrl,
              startsAt: entry.editable.startsAt,
              endsAt: entry.editable.endsAt,
            })),
        }
      : {}),
    focus,
    capabilities: {
      epidemicSoundSearch: isEpidemicConfigured(),
      generation: !!process.env.REPLICATE_API_TOKEN,
    },
    examples: Object.fromEntries(
      view.types.flatMap((type) => {
        const sample = visible.find((entity) => entity.type === type);
        return sample
          ? [[type, { id: sample.id, v: sample.version, editable: sample.editable }]]
          : [];
      }),
    ),
    // Keep this focus's candidate library and only referenced media from the other family.
    assets: assets
      .filter(
        (asset) =>
          (focus !== "sound" || asset.type === "SFX" || assetUse.has(asset.id)) &&
          (focus !== "animation" || asset.type !== "SFX" || assetUse.has(asset.id)),
      )
      .map((asset) => ({
        id: asset.id,
        name: asset.name,
        type: asset.type,
        image: asset.image,
        url: asset.url,
        frames: asset.frames,
        speed: asset.speed,
        folder: asset.folder,
        v: contentVersion(editableOf("GAME_ASSET", asset)),
        usedBy: assetUse.get(asset.id) ?? 0,
      })),
    ...recent,
    proposalSchema: auditJsonSchema(),
    visualCheckSchema: visualCheckJsonSchema(),
    entities: rows,
  };
  snapshot.entities = leadingRowsWithin(
    rows,
    MAX_SNAPSHOT_BYTES -
      Buffer.byteLength(JSON.stringify({ ...snapshot, entities: [] })),
  );
  return snapshot;
};

/**
 * The focus of an audit run. "rotate" takes the focuses in turn, one per scheduled run, and
 * carries on across days rather than restarting at midnight, so every focus comes up equally
 * often.
 */
export const resolveFocus = (focus: ContentAuditFocus | "rotate", now = new Date()) =>
  focus === "rotate"
    ? (ContentAuditFocuses[
        auditRun(now) % ContentAuditFocuses.length
      ] as ContentAuditFocus)
    : focus;

/**
 * The leading rows whose JSON fits in `budget` bytes as array entries; the first row that
 * does not fit ends the list.
 */
export const leadingRowsWithin = <T>(rows: T[], budget: number) => {
  let left = budget;
  const kept: T[] = [];
  for (const row of rows) {
    const size = Buffer.byteLength(JSON.stringify(row)) + 1;
    if (size > left) break;
    left -= size;
    kept.push(row);
  }
  return kept;
};

/**
 * JSON schema of the audit's answer, in the subset Codex's strict structured output accepts.
 * The submission endpoint validates the full zod schema again, so the limits the subset
 * cannot express still hold.
 */
export const auditJsonSchema = () => strict(z.toJSONSchema(agentAuditOutputSchema));

/** JSON schema of the audit's verdict on the battlefield renders of its suggestions. */
const visualCheckJsonSchema = () => strict(z.toJSONSchema(visualCheckSchema));

/**
 * A JSON schema reduced to the strict structured-output subset: every object property
 * required, no extra properties, and no string formats, patterns or length limits.
 */
const strict = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(strict);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (!DROP_KEYWORDS.has(key)) out[key] = strict(value);
  }
  if (out.type === "object" && out.properties && typeof out.properties === "object") {
    out.required = Object.keys(out.properties);
    out.additionalProperties = false;
  }
  return out;
};

/**
 * Casts and win rate per jutsu, item and bloodline over DataBattleAction's 30 days, keyed by
 * `entityKey`.
 */
const usageStats = async (client: DrizzleClient) => {
  const rows = await selectDataBattleActionForUsageStats(client);
  const totals = new Map<string, { casts: number; wins: number; decided: number }>();
  const typeOf = { jutsu: "JUTSU", item: "ITEM", bloodline: "BLOODLINE" } as const;
  for (const row of rows) {
    const type = typeOf[row.type as keyof typeof typeOf];
    if (!type) continue;
    const key = entityKey(type, row.contentId);
    const total = totals.get(key) ?? { casts: 0, wins: 0, decided: 0 };
    total.casts += row.n;
    if (row.battleWon === 1) total.wins += row.n;
    if (row.battleWon === 0 || row.battleWon === 1) total.decided += row.n;
    totals.set(key, total);
  }
  return new Map(
    [...totals.entries()].map(([key, total]) => [
      key,
      {
        casts: total.casts,
        winRate:
          total.decided > 0
            ? Math.round((total.wins / total.decided) * 100) / 100
            : null,
      },
    ]),
  );
};

/** How many players hold each jutsu and item, by id: the reach of a balance change. */
const ownerCounts = async (client: DrizzleClient) => {
  const [jutsus, items] = await Promise.all([
    selectUserJutsuForOwnerCounts(client),
    selectUserItemForOwnerCounts(client),
  ]);
  return new Map([...jutsus, ...items].map((row) => [row.id, row.n]));
};

/** How often the effects of these entities use each asset id. */
const countAssetUse = (entities: ContentEntity[]) => {
  const used = new Map<string, number>();
  for (const entity of entities) {
    if (entity.type === "QUEST") {
      for (const id of questSceneAssetIds(entity.editable.content)) {
        used.set(id, (used.get(id) ?? 0) + 1);
      }
    }
    const effects = entity.editable.effects;
    if (!Array.isArray(effects)) continue;
    for (const effect of effects as Record<string, unknown>[]) {
      for (const key of MEDIA_KEYS) {
        const id = effect?.[key];
        if (typeof id === "string" && id) used.set(id, (used.get(id) ?? 0) + 1);
      }
    }
  }
  return used;
};

/**
 * Suggestions the audit should not repeat, one entry per change, by status: every open one
 * however old, and decided ones within the retention window.
 */
const recentSuggestions = async (client: DrizzleClient) => {
  const since = secondsFromNow(-CONTENT_PROPOSAL_RETENTION_DAYS * DAY_S);
  const rows = await selectContentProposalForRecentSuggestions(client, since);
  const shape = (status: string) =>
    rows
      .filter((row) => row.status === status)
      .map((row) => ({
        title: row.title,
        category: row.category,
        target: row.entityId
          ? `${row.entityType}:${row.entityId}`
          : `new ${row.entityType}`,
        fields: Object.keys(row.after),
        ...(row.rejectReason ? { reason: row.rejectReason, note: row.reviewNote } : {}),
        ...(row.outdatedReason ? { outdatedBecause: row.outdatedReason } : {}),
      }));
  return {
    openSuggestions: shape("PENDING"),
    recentlyRejected: shape("REJECTED"),
    recentlyOutdated: shape("OUTDATED"),
    recentlyApplied: shape("APPLIED"),
  };
};

/** Keep only these keys on every effect, preserving list positions for `effects.N` paths. */
const effectsWith = (effects: unknown, keep: (key: string) => boolean) =>
  Array.isArray(effects)
    ? effects.map((effect) =>
        Object.fromEntries(
          Object.entries((effect ?? {}) as Record<string, unknown>).filter(([key]) =>
            keep(key),
          ),
        ),
      )
    : effects;

/** Effect keys that decide how an effect plays, leaving out media, text and battle state. */
const isMechanicKey = (key: string) =>
  !PRESENTATION_KEYS.includes(key) && key !== "description" && key !== "timeTracker";

/** Text leaves of a quest's content; objects and list positions stay addressable. */
const textOnly = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(textOnly);
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node).flatMap(([key, value]) => {
        if (typeof value === "string") {
          return /desc|text|dialog|title|name|message|story/i.test(key)
            ? [[key, value]]
            : [];
        }
        return value && typeof value === "object" ? [[key, textOnly(value)]] : [];
      }),
    );
  }
  return node;
};

/** Texts the grammar focus reads from an entity: quest content and card flavor reduced to their prose. */
export const grammarFields = (
  type: ContentProposalEntityType,
  editable: Record<string, unknown>,
) => {
  const fields = pick(editable, TEXT_FIELDS[type]);
  if ("content" in fields) return { ...fields, content: textOnly(fields.content) };
  if ("cardData" in fields) {
    const card = fields.cardData as { flavor?: unknown } | null;
    const rest = omit(fields, ["cardData"]);
    return card?.flavor ? { ...rest, cardData: { flavor: card.flavor } } : rest;
  }
  return fields;
};

/** Number of the scheduled run window `now` falls in, counted from the epoch. */
const auditRun = (now: Date) =>
  Math.floor(now.getTime() / 1000 / (CONTENT_AUDIT_INTERVAL_HOURS * HOUR_S));

const omit = (source: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(Object.entries(source).filter(([key]) => !keys.includes(key)));

/** Vercel caps function responses at 4.5 MB; stay well under it. */
const MAX_SNAPSHOT_BYTES = 3_800_000;

/** Effect fields that hold the asset ids of its visuals and sounds. */
const MEDIA_KEYS = [
  "staticAssetPath",
  "staticAnimation",
  "appearAnimation",
  "projectileAnimation",
  "disappearAnimation",
  "appearSfx",
  "disappearSfx",
];

/** Cosmetic controls accompany their media in both sound and animation reviews. */
const PRESENTATION_KEYS = [
  ...MEDIA_KEYS,
  "animationScale",
  "projectileScale",
  "animationOffsetY",
  "groundStyle",
  "groundOpacity",
  "groundFeather",
  "appearSfxPrimary",
  "disappearSfxPrimary",
];

/** Preserve the purpose, lifetime and geometry needed to judge the complete cast. */
const battlefieldFields = (entity: ContentEntity) => ({
  ...pick(entity.editable, [
    "name",
    "description",
    "battleDescription",
    "jutsuRank",
    "jutsuType",
    "rarity",
    "itemType",
    "rank",
    "target",
    "method",
    "methodSize",
    "coordinateTargeting",
    "range",
  ]),
  effects: effectsWith(
    entity.editable.effects,
    (key) =>
      PRESENTATION_KEYS.includes(key) ||
      [
        "type",
        "target",
        "rounds",
        "coordinateTargeting",
        "elements",
        "description",
      ].includes(key),
  ),
});

/** Fields the grammar focus reads per type: the texts players see, and what they describe. */
const TEXT_FIELDS: Record<ContentProposalEntityType, string[]> = {
  JUTSU: ["name", "description", "battleDescription", "jutsuRank", "jutsuType"],
  ITEM: ["name", "description", "battleDescription", "rarity", "itemType", "cardData"],
  BLOODLINE: ["name", "description", "rank"],
  QUEST: ["name", "description", "successDescription", "questType", "content"],
  BADGE: ["name", "description"],
  TITLE: ["name", "description"],
  SPLASH: ["name", "description", "topicKey", "enabled"],
  GAME_ASSET: ["name"],
  AI: ["username", "npcTitle", "level"],
  TRIAL: ["name", "description"],
};

/** What the audit reads for each focus: only what that focus judges, so the catalog fits. */
const VIEWS: Record<ContentAuditFocus, View> = {
  splash: {
    types: ["SPLASH", "QUEST"],
    fields: (entity) => entity.editable,
    hasUsage: false,
    assets: [],
  },
  grammar: {
    types: ["JUTSU", "ITEM", "BLOODLINE", "QUEST", "BADGE", "TITLE", "AI"],
    fields: (entity) => grammarFields(entity.type, entity.editable),
    hasUsage: false,
    assets: [],
  },
  balance: {
    types: ["JUTSU", "ITEM", "BLOODLINE"],
    fields: (entity) => ({
      ...omit(entity.editable, ["description", "battleDescription", "image"]),
      effects: effectsWith(entity.editable.effects, isMechanicKey),
    }),
    hasUsage: true,
    assets: [],
  },
  sound: {
    types: ["JUTSU", "ITEM"],
    fields: battlefieldFields,
    hasUsage: true,
    assets: ["SFX", "ANIMATION", "STATIC"],
  },
  // Targets decide where combat draws each effect, which the battlefield renders reproduce.
  animation: {
    types: ["JUTSU", "ITEM", "BLOODLINE"],
    fields: battlefieldFields,
    hasUsage: true,
    assets: ["ANIMATION", "STATIC", "SFX"],
  },
  visual: {
    types: ["JUTSU", "ITEM", "BLOODLINE", "QUEST", "BADGE", "TITLE", "AI"],
    fields: (entity) =>
      entity.type === "QUEST"
        ? entity.editable
        : pick(entity.editable, [
            "name",
            "image",
            "avatar",
            "jutsuRank",
            "rarity",
            "itemType",
            "rank",
          ]),
    hasUsage: true,
    assets: ["SCENE_CHARACTER", "SCENE_BACKGROUND"],
  },
  consistency: {
    types: ["JUTSU", "ITEM", "BLOODLINE", "QUEST"],
    fields: (entity) =>
      entity.type === "QUEST"
        ? entity.editable
        : {
            ...omit(entity.editable, ["image"]),
            effects: effectsWith(entity.editable.effects, isMechanicKey),
          },
    hasUsage: false,
    assets: ["SCENE_CHARACTER", "SCENE_BACKGROUND"],
  },
  new_content: {
    types: ["JUTSU", "ITEM", "QUEST", "AI"],
    fields: (entity) =>
      pick(entity.editable, [
        "name",
        "jutsuRank",
        "jutsuType",
        "requiredRank",
        "rarity",
        "itemType",
        "questType",
        "questRank",
        "requiredLevel",
        "villageId",
        "level",
        "rank",
        "primaryElement",
      ]),
    hasUsage: false,
    assets: ["SFX", "ANIMATION", "SCENE_CHARACTER", "SCENE_BACKGROUND"],
  },
};

const DROP_KEYWORDS = new Set([
  "$schema",
  "format",
  "pattern",
  "minLength",
  "maxLength",
]);

/**
 * The slice of the catalog one focus reads: its content types, the fields of each entity,
 * whether rows carry 30-day usage, and which asset types the library listing includes.
 */
type View = {
  types: ContentProposalEntityType[];
  fields: (entity: ContentEntity) => Record<string, unknown>;
  hasUsage: boolean;
  assets: ("SFX" | "ANIMATION" | "STATIC" | "SCENE_CHARACTER" | "SCENE_BACKGROUND")[];
};

/** Casts, and the share of decided battles won; null when no battle was decided. */
type Usage = { casts: number; winRate: number | null };
