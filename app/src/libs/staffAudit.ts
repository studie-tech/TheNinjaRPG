import { parseContentChange } from "@/utils/diff";
import type { StaffAuditEvent } from "@/validators/staffAudit";

const MAX_DETAILS = 100;
const MAX_ENTRY_LENGTH = 20_000;
const publicFields =
  /^(role|staffAccount|rank|level|bloodlineId|bloodlineReskinId|sageModeId|villageId|isElder|rankedLp|seichiSilver|experience|earnedExperience|money|bank|reputationPoints|maxHealth|maxChakra|maxStamina|strength|speed|intelligence|willpower|ninjutsuOffence|ninjutsuDefence|genjutsuOffence|genjutsuDefence|taijutsuOffence|taijutsuDefence|bukijutsuOffence|bukijutsuDefence|reskinId|reskinOwnership|badge|inventory|debugCopy|auctionPrice|currency|offence|defence|ninjutsuMastery|genjutsuMastery|taijutsuMastery|bukijutsuMastery|bloodlineMastery|sageMastery|petPotential|petGenerationAttempts|isKage|villagePrestige|forumPermissions|status|questHistory|craftingService|warehouseAccess|federalStatus|subscriptionStatus|supportExpiresAt|clanBoost|clanBank|clanTreasury|definitionVersion|quantity|petExperience|prestige|pvpStreak|arenaRank|clanPoints|anbuPoints|villageTokens|warDamage|warHealing|title|skillPoints|medicalExperience|huntingExperience|craftingExperience|gatheringExperience|sageMasteryExperience)$/;

/** Extract recorded game facts without publishing free-text reasons or account evidence. */
export const decodeStaffAuditChanges = (value: unknown) => {
  value = parseStoredJson(value, 200_000);
  if (isRecord(value) && "staffAudit" in value)
    return decodeArchivedFacts(value.staffAudit);
  if (isRecord(value)) return decodeAuctionFacts(value);
  if (!Array.isArray(value)) return [];

  const details: StaffAuditEvent["details"] = [];
  for (const entry of value.slice(0, MAX_DETAILS)) {
    if (details.length >= MAX_DETAILS) break;
    if (typeof entry !== "string" || entry.length > MAX_ENTRY_LENGTH) continue;
    const structured = parseStoredJson(entry, MAX_ENTRY_LENGTH);
    if (isRecord(structured)) {
      details.push(...decodeAuctionFacts(structured));
      continue;
    }
    let parsed: ReturnType<typeof parseContentChange>;
    try {
      parsed = parseContentChange(entry);
    } catch {
      continue;
    }
    if (parsed) {
      for (const field of parsed.fields.slice(0, MAX_DETAILS)) {
        // Profile inventory diffs store positional names, not copy IDs or quantities.
        const isInventoryEntry = /^(?:items|jutsus)\.\d{1,4}$/.test(field.path);
        const isInventoryRemoval =
          parsed.kind === "Deleted" && /^(?:items|jutsus)$/.test(field.path);
        if (!publicFields.test(field.path) && !isInventoryEntry && !isInventoryRemoval)
          continue;
        if (field.value !== undefined && !safeFact(field.value)) continue;
        details.push({
          label: `${parsed.kind}: ${field.path}`,
          value: isInventoryRemoval
            ? "Removed entries (names and quantities not recorded)"
            : (field.value ?? "Removed (prior value not recorded)"),
        });
        if (details.length >= MAX_DETAILS) break;
      }
    } else if (isKnownAction(entry)) {
      details.push({ label: "Recorded action", value: entry.trimEnd() });
    }
  }
  return details.slice(0, MAX_DETAILS);
};

/** Keep the same total ordering in the federated page and its per-source SQL cursors. */
export const compareStaffAuditEvents = (a: StaffAuditEvent, b: StaffAuditEvent) =>
  b.at.getTime() - a.at.getTime() ||
  (a.source < b.source ? -1 : a.source > b.source ? 1 : 0) ||
  (a.sourceId > b.sourceId ? -1 : a.sourceId < b.sourceId ? 1 : 0);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Stored JSON may itself contain a JSON-encoded string; never recursively unwrap it. */
const parseStoredJson = (value: unknown, maximum: number): unknown => {
  if (typeof value !== "string") return value;
  if (value.length > maximum) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};

const safeName = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[\p{L}\p{N} _'’"().,:+&!?/-]{1,191}$/u.test(value) &&
  !/https?:/i.test(value);

const safeFact = (value: unknown) =>
  (typeof value === "number" && Number.isFinite(value)) ||
  typeof value === "boolean" ||
  value === null ||
  safeName(value);

/** Each template is emitted by an existing game operation, never by a support reason. */
const isKnownAction = (entry: string) => {
  if (
    /^(?:Adjusted Seichi Silver by -?\d+(?:\.\d+)?|Awarded \d+(?:\.\d+)? experience points|Mass awarded \d+(?:\.\d+)? experience points to all users|Purchased \d+ reputation for \d+ ryo|Bloodline Removed|SageMode Removed|Bloodright reset|Bloodline swap \(free (?:SILVER|GOLD) - \d+ days\))$/.test(
      entry,
    )
  )
    return true;
  const patterns = [
    /^(?:Item|Jutsu) (.{1,191}) lvl \d+ -> \d+$/u,
    /^Jutsu (.{1,191}) reskin (.{1,191}) -> (.{1,191})$/u,
    /^Evolved (.{1,191}) into (.{1,191})$/u,
    /^Sold item: (.{1,191}) for \d+(?:\.\d+)? ryo$/u,
    /^Removed bloodline (.{1,191}) from pool$/u,
    /^(?:Bloodline Swapped|Diamond bloodline swap) from (.{1,191}) to (.{1,191})$/u,
    /^Diamond Federal Support ended: bloodline reverted from (.{1,191}) to (.{1,191})$/u,
    /^Bloodline Purchased: (.{1,191})$/u,
    /^Pity roll for (?:[SABCDE]|undefined): (.{1,191})$/u,
    /^Reskin created for (.{1,191}): (.{1,191})$/u,
    /^Created reskin of (.{1,191}) for (.{1,191})$/u,
    /^Cloned from (.{1,191})$/u,
    /^(?:Insert|Remove) badge: (.{1,191})$/u,
    /^Transferred \d+ level\(s\) from (.{1,191}) \(new level: \d+\) to (.{1,191}) \(new level: \d+\)\. *(?:Used free transfer\.)?$/u,
  ];
  return patterns.some((pattern) => {
    const match = pattern.exec(entry);
    return match?.slice(1).every(safeName);
  });
};

/** Auction payloads have explicit action names and a small set of game-only fields. */
const decodeAuctionFacts = (record: Record<string, unknown>) => {
  const actions = [
    "CREATE_AUCTION",
    "CANCEL_AUCTION",
    "PLACE_BID",
    "RAISE_BID",
    "CREATE",
    "ACCEPT",
    "CANCEL",
  ];
  if (typeof record.action !== "string" || !actions.includes(record.action)) return [];
  const facts = isRecord(record.details) ? record.details : record;
  const details: StaffAuditEvent["details"] = [
    { label: "Recorded auction action", value: record.action },
  ];
  for (const field of [
    "auctionId",
    "userItemId",
    "originalUserItemId",
    "itemId",
    "requestedItemId",
    "offeredUserItemId",
    "ownerId",
    "offerType",
    "quantity",
    "requestedQuantity",
    "offeredQuantity",
    "startingPrice",
    "buyoutPrice",
    "amount",
    "previousAmount",
    "newAmount",
    "ryo",
    "bidderMinLevel",
    "bidderMaxLevel",
  ]) {
    if (facts[field] !== undefined && safeFact(facts[field]))
      details.push({ label: field, value: String(facts[field]) });
  }
  return details.length > 1 ? details : [];
};

/** Archived envelopes retain only their named public facts, never their private reason. */
const decodeArchivedFacts = (archived: unknown) => {
  const details: StaffAuditEvent["details"] = [];
  if (!isRecord(archived)) return details;
  if (typeof archived.kind === "string" && /^[A-Z_]{1,64}$/.test(archived.kind))
    details.push({ label: "Archived event type", value: archived.kind });
  if (Array.isArray(archived.changes)) {
    for (const change of archived.changes.slice(0, MAX_DETAILS)) {
      if (
        !isRecord(change) ||
        typeof change.field !== "string" ||
        !publicFields.test(change.field) ||
        !safeFact(change.after)
      )
        continue;
      const effect =
        change.effect === "delta"
          ? `Recorded change: ${String(change.after)}`
          : change.effect === "price"
            ? `Recorded price: ${String(change.after)}`
            : safeFact(change.before)
              ? `${String(change.before)} → ${String(change.after)}`
              : `Recorded value: ${String(change.after)}`;
      details.push({ label: change.field, value: effect });
      if (details.length >= MAX_DETAILS) return details;
    }
  }
  if (!Array.isArray(archived.assets)) return details;
  for (const asset of archived.assets.slice(0, MAX_DETAILS)) {
    if (
      !isRecord(asset) ||
      typeof asset.type !== "string" ||
      ![
        "item",
        "jutsu",
        "badge",
        "bloodline",
        "sageMode",
        "pet",
        "quest",
        "rewardPackage",
        "bloodlineReskin",
        "title",
        "roll",
      ].includes(asset.type) ||
      !safeName(asset.definitionId) ||
      typeof asset.quantity !== "number" ||
      !Number.isFinite(asset.quantity)
    )
      continue;
    const operation = ["grant", "remove", "transfer", "adjust"].includes(
      String(asset.operation),
    )
      ? ` (${String(asset.operation)})`
      : "";
    details.push({
      label: `${asset.type}${operation}`,
      value: `${asset.definitionId} × ${asset.quantity}`,
    });
    for (const field of ["name", "instanceId", "sourceInstanceId"])
      if (safeName(asset[field]))
        details.push({ label: `${asset.type} ${field}`, value: String(asset[field]) });
    for (const field of ["quantityBefore", "quantityAfter"])
      if (typeof asset[field] === "number" && Number.isFinite(asset[field]))
        details.push({ label: `${asset.type} ${field}`, value: String(asset[field]) });
    if (details.length >= MAX_DETAILS) return details.slice(0, MAX_DETAILS);
  }
  return details;
};
