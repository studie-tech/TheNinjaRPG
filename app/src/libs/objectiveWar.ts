import {
  FACTION_VILLAGE_TYPES,
  MAP_RESERVED_SECTORS,
  MAP_TOTAL_SECTORS,
  VILLAGE_SYNDICATE_ID,
  WAR_ESPIONAGE_TARGET,
  WAR_OBJECTIVES_PER_SIDE,
  WORLD_WAR_SHRINES_PER_SIDE,
} from "@/drizzle/constants";
import type {
  Clan,
  SectorType,
  Village,
  War,
  WarCypherHunt,
  WarCypherHuntParticipant,
  WarParticipant,
} from "@/drizzle/schema";
import { shuffle } from "@/utils/array";
import { DAY_S } from "@/utils/time";
import {
  resolveWarRules,
  type WarObjectiveState,
  type WarRules,
  type WorldWarRules,
} from "@/validators/war";

/** Shared enabled-state label for staff settings and player-facing rules. */
export const WAR_RULE_ENABLED_LABEL = "Enable objective village wars";

/** World War event damage applies to every rival. */
export const getSharedWarRuleGroups = (type: "VILLAGE_WAR" | "WORLD_WAR") => {
  const isWorld = type === "WORLD_WAR";
  const target = isWorld ? " (to all rivals)" : "";
  return [
    {
      label: isWorld ? "War Camp" : "War camp",
      fields: [
        { name: "campDamage", label: `Camp victory damage${target}` },
        { name: "campIntervalHours", label: "Event rotation interval (hours)" },
        { name: "campDurationHours", label: "Camp duration (hours)" },
      ],
    },
    {
      label: "Cypher Hunt",
      fields: [
        { name: "cypherHuntDurationHours", label: "Hunt duration (hours)" },
        { name: "cypherHuntTarget", label: "Encryption target (points)" },
        { name: "cypherHuntPointsRegular", label: "Regular encryption points" },
        { name: "cypherHuntPointsAnbu", label: "ANBU / Assassin encryption points" },
        { name: "cypherHuntPointsLeader", label: "Elder / Co-leader / Kage points" },
        { name: "cypherHuntHealPercRegular", label: "Regular enemy boss heal (%)" },
        { name: "cypherHuntHealPercAnbu", label: "ANBU / Assassin boss heal (%)" },
        {
          name: "cypherHuntHealPercLeader",
          label: "Elder / Co-leader / Kage heal (%)",
        },
        { name: "cypherHuntDamage", label: `Boss kill town hall damage${target}` },
        { name: "cypherHuntHealing", label: "Boss kill town hall healing" },
        { name: "cypherHuntLobbySeconds", label: "Boss lobby timer (seconds)" },
        { name: "cypherHuntMaxPlayers", label: "Max players per boss group" },
        { name: "cypherHuntMaxConcurrentTeams", label: "Max concurrent boss groups" },
      ],
    },
    {
      label: isWorld ? "Role Damage & Recovery" : "Role damage and recovery",
      fields: [
        { name: "regularDamage", label: "Regular damage" },
        { name: "regularRecovery", label: "Regular recovery" },
        { name: "anbuDamage", label: "ANBU damage" },
        { name: "anbuRecovery", label: "ANBU recovery" },
        { name: "assassinDamage", label: "Assassin damage" },
        { name: "assassinRecovery", label: "Assassin recovery" },
        { name: "elderDamage", label: "Elder damage" },
        { name: "elderRecovery", label: "Elder recovery" },
        { name: "coleaderDamage", label: "Co-leader damage" },
        { name: "coleaderRecovery", label: "Co-leader recovery" },
        { name: "leaderDamage", label: "Leader damage" },
        { name: "leaderRecovery", label: "Leader recovery" },
      ],
    },
  ] as const;
};

/** Field labels and units shared by the war settings form and live guide references. */
export const WAR_RULE_GROUPS = [
  {
    label: "General rules",
    fields: [
      { name: "townhallHp", label: "Town hall HP" },
      { name: "shrineHp", label: "Shrine HP" },
      { name: "declarationCost", label: "Declaration cost (tokens)" },
      { name: "noticeHours", label: "Notice period (hours)" },
      { name: "durationDays", label: "War duration (days)" },
      { name: "dailyDecay", label: "Daily town hall HP decay" },
      { name: "guardianDamage", label: "Guardian victory damage" },
      { name: "objectiveDamage", label: "Objective capture damage" },
    ],
  },
  ...getSharedWarRuleGroups("VILLAGE_WAR"),
] as const;

export type WarParticipantLike = Pick<
  WarParticipant,
  "villageId" | "warHealth" | "warHealthMax" | "espionage" | "eliminatedAt"
>;

/** Whether a war is an N-sided Free-For-All World War. */
export const isWorldWar = (w: Pick<War, "type">) => w.type === "WORLD_WAR";

/** Describe the cap imposed at elimination, even when a player reads it after expiry. */
export const describeWorldWarDefeat = ({
  defeatPenaltyLevelCap,
  defeatPenaltyDays,
}: WorldWarRules) =>
  `Structures were capped at Level ${defeatPenaltyLevelCap} for ${defeatPenaltyDays} day${defeatPenaltyDays === 1 ? "" : "s"}.`;

/**
 * Settlements eligible to join a World War: all warring villages, all Hideouts and
 * Strongholds regardless of member count, and Syndicate for unaligned outlaws.
 * Excludes Horizon, Freedom State (pvpDisabled/non-alliance) and Wake Island (SAFEZONE).
 */
export const isWorldWarEligibleVillage = (
  v: Pick<Village, "id" | "type" | "allianceSystem" | "pvpDisabled">,
) =>
  !v.pvpDisabled &&
  (v.id === VILLAGE_SYNDICATE_ID ||
    (v.type === "VILLAGE" && v.allianceSystem) ||
    FACTION_VILLAGE_TYPES.includes(v.type as (typeof FACTION_VILLAGE_TYPES)[number]));

/** A null village marks a disbanded faction. Combat snapshots omit the relation. */
export const isLivingWorldWarParticipant = (
  participant: Pick<WarParticipant, "warHealth" | "eliminatedAt">,
) =>
  !participant.eliminatedAt &&
  participant.warHealth > 0 &&
  (!("village" in participant) || participant.village !== null);

/** Keep the caller’s participant fields and order when selecting surviving settlements. */
export const getLivingWorldWarParticipants = <
  T extends Pick<WarParticipant, "villageId" | "warHealth" | "eliminatedAt">,
>(activeWar: {
  participants?: T[];
}) => (activeWar.participants ?? []).filter(isLivingWorldWarParticipant);

/** Unified objective list for both 2-sided objective wars and N-sided World Wars. */
export const getWarObjectives = (
  activeWar: Pick<War, "objectiveState"> & {
    type?: War["type"];
    participants?: Pick<WarParticipant, "villageId" | "warHealth" | "eliminatedAt">[];
    warObjectives?: WarObjectiveState[];
  },
): WarObjectiveState[] => {
  if (activeWar.type === "WORLD_WAR") {
    const livingIds = new Set(
      getLivingWorldWarParticipants(activeWar).map((p) => p.villageId),
    );
    return (activeWar.warObjectives ?? []).filter((o) => livingIds.has(o.villageId));
  }
  return activeWar.warObjectives?.length
    ? activeWar.warObjectives
    : (activeWar.objectiveState?.objectives ?? []);
};

/** Locate an intact enemy shrine. Village wars settle by objective index, World Wars by sector. */
export const findEnemyObjectiveIndex = (
  activeWar: ShrineWar,
  sideVillageId: string,
  sector: number,
) => {
  const { attackerVillageId, defenderVillageId } = activeWar;
  const enemyId =
    sideVillageId === attackerVillageId ? defenderVillageId : attackerVillageId;
  return getWarObjectives(activeWar).findIndex(
    (o) =>
      o.sector === sector &&
      !o.destroyed &&
      (isWorldWar(activeWar) ? o.villageId !== sideVillageId : o.villageId === enemyId),
  );
};

/** Whether the user holds a mercenary appointment in any of the wars. */
export const isWarMercenary = (
  wars: { warMercenaries?: { userId: string }[] }[],
  userId: string,
) => wars.some((war) => war.warMercenaries?.some((m) => m.userId === userId));

/**
 * Resolve the credited village; a mercenary appointment overrides the player's village
 * and excludes participation in other wars. Callers supply accepted, unended memberships,
 * with mercenary contracts from open wars only. User-specific checks require the war ID
 * and complete cross-war assignments from withMercenaryParticipation, or an explicit
 * fetchMercenaryWarId result for a single-war read.
 */
export const getWarSide = (
  activeWar: Pick<War, "attackerVillageId" | "defenderVillageId"> & {
    id?: string;
    type?: string;
    participants?: Pick<WarParticipant, "villageId" | "warHealth" | "eliminatedAt">[];
    warAllies?: { villageId: string; supportVillageId: string }[];
    warMercenaries?: { userId: string; sideVillageId: string }[];
    mercenaryWarIds?: Record<string, string>;
  },
  villageId: string | null,
  userId?: string,
  mercenaryWarId?: string | null,
) => {
  if (activeWar.type === "WORLD_WAR") {
    if (!villageId) return null;
    return activeWar.participants?.some(
      (p) => p.villageId === villageId && isLivingWorldWarParticipant(p),
    )
      ? villageId
      : null;
  }
  const assignedWar =
    mercenaryWarId ?? (userId ? activeWar.mercenaryWarIds?.[userId] : undefined);
  if (assignedWar && "id" in activeWar && activeWar.id !== assignedWar) return null;
  const contract = activeWar.warMercenaries?.find((m) => m.userId === userId);
  if (contract) return contract.sideVillageId;
  if (!villageId) return null;
  if ([activeWar.attackerVillageId, activeWar.defenderVillageId].includes(villageId))
    return villageId;
  return (
    activeWar.warAllies?.find((ally) => ally.villageId === villageId)
      ?.supportVillageId ?? null
  );
};

/** The moment a war's combat window closes. */
export const getObjectiveWarDeadline = (
  combatStartedAt: Date,
  rules: Pick<WarRules, "durationDays">,
) => new Date(combatStartedAt).getTime() + rules.durationDays * DAY_S * 1000;

/** Exclude expired and defeated wars even before background settlement finishes. */
export const isObjectiveWarOpen = (
  activeWar: Pick<
    War,
    | "rules"
    | "combatStartedAt"
    | "endedAt"
    | "status"
    | "attackerWarHealth"
    | "defenderWarHealth"
  > & {
    type?: War["type"];
    participants?: Pick<WarParticipant, "villageId" | "warHealth" | "eliminatedAt">[];
  },
  now = new Date(),
) => {
  if (activeWar.type === "WORLD_WAR") {
    return (
      activeWar.status === "ACTIVE" &&
      !activeWar.endedAt &&
      !!activeWar.rules &&
      !!activeWar.combatStartedAt &&
      getLivingWorldWarParticipants(activeWar).length >= 2
    );
  }
  return (
    activeWar.status === "ACTIVE" &&
    activeWar.attackerWarHealth > 0 &&
    activeWar.defenderWarHealth > 0 &&
    !activeWar.endedAt &&
    !!activeWar.rules &&
    !!activeWar.combatStartedAt &&
    now.getTime() < getObjectiveWarDeadline(activeWar.combatStartedAt, activeWar.rules)
  );
};

/** The notice period permits hiring and anonymity; combat starts at its own deadline. */
export const isObjectiveWarActive = (
  activeWar: Parameters<typeof isObjectiveWarOpen>[0],
  now = new Date(),
) =>
  isObjectiveWarOpen(activeWar, now) &&
  !!activeWar.combatStartedAt &&
  new Date(activeWar.combatStartedAt) <= now;

/**
 * The open war holding the user's mercenary appointment, from wars loaded with their
 * accepted, unended contracts; the in-memory twin of fetchMercenaryWarId.
 */
export const findMercenaryWarId = (
  wars: (Parameters<typeof isObjectiveWarOpen>[0] & {
    id: string;
    warMercenaries: { userId: string }[];
  })[],
  userId: string,
  now = new Date(),
) =>
  wars.find(
    (w) =>
      isObjectiveWarOpen(w, now) && w.warMercenaries.some((m) => m.userId === userId),
  )?.id ?? null;

/**
 * Attach exclusive mercenary assignments and strip contracts from closed wars.
 * Supply every open war with accepted, unended contracts before filtering by viewer
 * or village, so appointments in other wars still exclude native participation.
 */
export const withMercenaryParticipation = <
  T extends War & {
    participants?: Pick<WarParticipant, "villageId" | "warHealth" | "eliminatedAt">[];
    warMercenaries?: { userId: string; sideVillageId: string }[];
  },
>(
  wars: T[],
) => {
  const mercenaryWarIds = Object.fromEntries(
    wars
      .filter((w) => isObjectiveWarOpen(w))
      .flatMap((w) => (w.warMercenaries ?? []).map((m) => [m.userId, w.id])),
  );
  return wars.map((w) => ({
    ...w,
    warMercenaries: isObjectiveWarOpen(w) ? w.warMercenaries : [],
    mercenaryWarIds,
  }));
};

/** Missing progress on legacy wars behaves as an empty espionage counter. */
export const getWarEspionage = (
  activeWar: Pick<War, "objectiveState" | "attackerVillageId"> & {
    type?: War["type"];
    participants?: Pick<WarParticipantLike, "villageId" | "espionage">[];
  },
  sideVillageId: string,
) => {
  if (activeWar.type === "WORLD_WAR") {
    return (
      activeWar.participants?.find((p) => p.villageId === sideVillageId)?.espionage ?? 0
    );
  }
  return (
    (sideVillageId === activeWar.attackerVillageId
      ? activeWar.objectiveState?.attackerEspionage
      : activeWar.objectiveState?.defenderEspionage) ?? 0
  );
};

/** Both sides' objective locations unlock together when the viewing side finishes espionage. */
export const areWarObjectivesRevealed = (
  activeWar: Parameters<typeof getWarEspionage>[0],
  sideVillageId: string,
) => getWarEspionage(activeWar, sideVillageId) >= WAR_ESPIONAGE_TARGET;

/** The war, in any state, that holds an objective on the sector. */
export const findObjectiveWarForSector = <
  T extends Pick<War, "rules" | "objectiveState"> & {
    warObjectives?: WarObjectiveState[];
  },
>(
  wars: T[],
  sector: number | null,
) => wars.find((w) => w.rules && getWarObjectives(w).some((o) => o.sector === sector));

/**
 * The war that lets a player fight at this sector's shrine. Objective wars need a live,
 * revealed, intact enemy objective; sector wars admit attackers only; village wars and
 * raids admit either side at the opposing village. `allowDefend` also admits a side at
 * its own village while its shrine is damaged, restoring shrine HP.
 */
export const findShrineAttackWar = <T extends ShrineWar>(
  wars: T[],
  villageId: string | null,
  userId: string | undefined,
  sector: number,
  { allowDefend = false }: { allowDefend?: boolean } = {},
) =>
  wars.find((w) => {
    if (w.status !== "ACTIVE") return false;
    const side = getWarSide(w, villageId, userId);

    if (w.rules) {
      return (
        !!side &&
        isObjectiveWarActive(w) &&
        areWarObjectivesRevealed(w, side) &&
        findEnemyObjectiveIndex(w, side, sector) >= 0
      );
    }

    if (w.type === "SECTOR_WAR") {
      return w.sector === sector && side === w.attackerVillageId;
    }

    const action = getVillageWarShrineAction(w, side, sector);
    return action === "attack" || (allowDefend && action === "defend");
  });

/**
 * What a war side may do at a sector's shrine in a village war or raid: attack the enemy
 * village's shrine, or defend its own while damaged. Rules, status and shrine HP floors
 * belong to the caller; other war types get null.
 */
export const getVillageWarShrineAction = (
  war: VillageWarShrine,
  sideVillageId: string | null | undefined,
  sector: number,
): "attack" | "defend" | null => {
  if (war.type !== "VILLAGE_WAR" && war.type !== "WAR_RAID") return null;
  const isUserOnAttackerSide = sideVillageId === war.attackerVillageId;
  const isUserOnDefenderSide = sideVillageId === war.defenderVillageId;
  const atDefenderVillage = war.defenderVillage?.sector === sector;
  const atAttackerVillage = war.attackerVillage?.sector === sector;
  if (
    (atDefenderVillage && isUserOnAttackerSide) ||
    (atAttackerVillage && isUserOnDefenderSide)
  ) {
    return "attack";
  }
  if (
    (atAttackerVillage &&
      isUserOnAttackerSide &&
      war.attackerShrineHp < war.attackerShrineMaxHp) ||
    (atDefenderVillage &&
      isUserOnDefenderSide &&
      war.defenderShrineHp < war.defenderShrineMaxHp)
  ) {
    return "defend";
  }
  return null;
};

/**
 * Choose distinct, usable shrines. Ordinary ownership blocks reserve fallback even
 * when those ordinary shrines are destroyed, disputed or temporarily locked.
 */
export const selectWarObjectives = (
  sectors: Pick<
    SectorType,
    "sector" | "villageId" | "boostLockedUntil" | "shrineLevel"
  >[],
  villageId: string,
  homeSector: number,
  rules: WarRules,
  random = Math.random,
  excludedSectors: number[] = [],
): WarObjectiveState[] => {
  const owned = sectors.filter((s) => s.villageId === villageId);
  const ordinary = owned.filter(
    (s) => s.sector !== homeSector && !MAP_RESERVED_SECTORS.includes(s.sector),
  );
  const eligible = (ordinary.length ? ordinary : owned).filter(
    (s) =>
      s.shrineLevel > 0 &&
      !excludedSectors.includes(s.sector) &&
      (!s.boostLockedUntil || new Date(s.boostLockedUntil) <= new Date()),
  );
  const shuffled = shuffle(eligible, (n) => Math.floor(random() * n));
  return shuffled.slice(0, WAR_OBJECTIVES_PER_SIDE).map((s) => ({
    sector: s.sector,
    villageId,
    hp: rules.shrineHp,
    maxHp: rules.shrineHp,
    isReserve: s.sector === homeSector || MAP_RESERVED_SECTORS.includes(s.sector),
    destroyed: false,
  }));
};

/** Preview and assignment split unclaimed, non-reserved sectors evenly across settlements. */
export const getWorldWarShrinePool = (
  sectors: Pick<SectorType, "sector">[],
  allVillageSectors: Iterable<number>,
  participantCount: number,
) => {
  const excluded = new Set([
    ...MAP_RESERVED_SECTORS,
    ...allVillageSectors,
    ...sectors.map((s) => s.sector),
  ]);
  const pool: number[] = [];
  for (let sector = 0; sector < MAP_TOTAL_SECTORS; sector++) {
    if (!excluded.has(sector)) pool.push(sector);
  }
  const shrinesPerSide =
    participantCount === 0
      ? 0
      : Math.min(
          WORLD_WAR_SHRINES_PER_SIDE,
          Math.floor(pool.length / participantCount),
        );
  return { pool, shrinesPerSide };
};

/** Assign distinct temporary World War shrines without affecting normal owned shrines. */
export const selectWorldWarObjectives = (
  sectors: Pick<SectorType, "sector">[],
  participants: Pick<Village, "id">[],
  allVillageSectors: Iterable<number>,
  rules: Pick<WarRules, "shrineHp">,
  random = Math.random,
): WarObjectiveState[] => {
  const { pool, shrinesPerSide } = getWorldWarShrinePool(
    sectors,
    allVillageSectors,
    participants.length,
  );
  if (!shrinesPerSide) return [];
  const shuffled = shuffle(pool, (n) => Math.floor(random() * n));
  return participants.flatMap(({ id }, index) =>
    shuffled
      .slice(index * shrinesPerSide, (index + 1) * shrinesPerSide)
      .map((sector) => ({
        sector,
        villageId: id,
        hp: rules.shrineHp,
        maxHp: rules.shrineHp,
        isReserve: false,
        isTemporary: true,
        destroyed: false,
      })),
  );
};

/**
 * Elders and the Kage of a village (or Leader and Co-Leaders of a faction) read
 * objectives without espionage and decrypt Cypher Hunts. Syndicate has no leaders.
 */
export const isWarObjectiveLeader = (
  user: { userId: string; isElder: boolean },
  ownVillage:
    | { id?: string; kageId: string; type?: Village["type"] }
    | null
    | undefined,
  ownClan?: Pick<Clan, "coLeader1" | "coLeader2" | "coLeader3"> | null,
) => {
  if (!ownVillage || ownVillage.id === VILLAGE_SYNDICATE_ID) return false;
  if (
    ownVillage.type &&
    FACTION_VILLAGE_TYPES.includes(
      ownVillage.type as (typeof FACTION_VILLAGE_TYPES)[number],
    )
  ) {
    return (
      ownVillage.kageId === user.userId ||
      ownClan?.coLeader1 === user.userId ||
      ownClan?.coLeader2 === user.userId ||
      ownClan?.coLeader3 === user.userId
    );
  }
  return user.isElder || ownVillage.kageId === user.userId;
};

/**
 * Return only the viewer's mercenary contract and cross-war assignment. Objective
 * locations require participation and either leader access or completed side espionage.
 */
export const maskWarObjectives = <
  T extends War & {
    participants?: WarParticipantLike[];
    warObjectives?: WarObjectiveState[];
    warAllies: { villageId: string; supportVillageId: string }[];
    warMercenaries?: { userId: string; sideVillageId: string }[];
    mercenaryWarIds?: Record<string, string>;
  },
>(
  activeWar: T,
  villageId: string | null,
  isLeader: boolean,
  userId?: string,
): T => {
  activeWar = {
    ...activeWar,
    warMercenaries: activeWar.warMercenaries?.filter((m) => m.userId === userId),
    mercenaryWarIds:
      userId && activeWar.mercenaryWarIds?.[userId]
        ? { [userId]: activeWar.mercenaryWarIds[userId] }
        : {},
  };
  const side = getWarSide(activeWar, villageId, userId);
  const canSeeObjectives =
    !!side && (isLeader || areWarObjectivesRevealed(activeWar, side));
  if (activeWar.type === "WORLD_WAR") {
    return {
      ...activeWar,
      warObjectives: canSeeObjectives ? getWarObjectives(activeWar) : [],
      objectiveState: activeWar.objectiveState
        ? { ...activeWar.objectiveState, objectives: [] }
        : activeWar.objectiveState,
    };
  }
  if (!activeWar.objectiveState) return activeWar;
  if (canSeeObjectives) return activeWar;
  return {
    ...activeWar,
    objectiveState: { ...activeWar.objectiveState, objectives: [] },
  };
};

/** War allegiance overrides permanent diplomacy only when both players participate. */
export const getWarRelationship = (
  wars: (Parameters<typeof getWarSide>[0] &
    Partial<
      Pick<
        War,
        | "rules"
        | "combatStartedAt"
        | "endedAt"
        | "attackerWarHealth"
        | "defenderWarHealth"
      >
    > & { status?: string })[],
  first: { userId: string; villageId: string | null },
  second: { userId: string; villageId: string | null },
): "ALLY" | "ENEMY" | undefined => {
  for (const activeWar of wars) {
    if (
      activeWar.rules &&
      !isObjectiveWarActive({
        rules: activeWar.rules,
        combatStartedAt: activeWar.combatStartedAt ?? null,
        endedAt: activeWar.endedAt ?? null,
        status: (activeWar.status ?? "ACTIVE") as War["status"],
        attackerWarHealth: activeWar.attackerWarHealth ?? 0,
        defenderWarHealth: activeWar.defenderWarHealth ?? 0,
        type: activeWar.type as War["type"] | undefined,
        participants: activeWar.participants,
      })
    )
      continue;
    const firstSide = getWarSide(activeWar, first.villageId, first.userId);
    const secondSide = getWarSide(activeWar, second.villageId, second.userId);
    if (firstSide && secondSide) return firstSide === secondSide ? "ALLY" : "ENEMY";
  }
};

type VillageWarShrine = Pick<
  War,
  | "type"
  | "attackerVillageId"
  | "defenderVillageId"
  | "attackerShrineHp"
  | "attackerShrineMaxHp"
  | "defenderShrineHp"
  | "defenderShrineMaxHp"
> & {
  attackerVillage?: { sector?: number } | null;
  defenderVillage?: { sector?: number } | null;
};

type ShrineWar = Parameters<typeof isObjectiveWarActive>[0] &
  Parameters<typeof getWarSide>[0] &
  VillageWarShrine &
  Pick<War, "objectiveState" | "sector"> & {
    participants?: WarParticipantLike[];
    warObjectives?: WarObjectiveState[];
  };

export type ObjectiveWarRole =
  | "leader"
  | "elder"
  | "coleader"
  | "anbu"
  | "assassin"
  | "regular";

/** Encryption points and enemy boss healing per defeated or fleeing war participant. */
export const getCypherHuntEffectsForRole = (
  role: ObjectiveWarRole,
  rules?: Partial<WarRules> | null,
) => {
  const resolved = resolveWarRules(rules);
  const tier =
    role === "leader" || role === "elder" || role === "coleader"
      ? "Leader"
      : role === "anbu" || role === "assassin"
        ? "Anbu"
        : "Regular";
  return {
    points: resolved[`cypherHuntPoints${tier}`],
    bossHealPercent: resolved[`cypherHuntHealPerc${tier}`],
  };
};

/**
 * Pick a non-village, non-reserved sector for a War Camp. Prefers sectors held by the
 * two warring villages before falling back to other eligible sectors so camps never
 * spawn on a village home sector.
 */
export const selectWarCampSector = (
  sectors: Pick<SectorType, "sector" | "villageId">[],
  villageSectors: Iterable<number>,
  warringVillageIds: readonly string[],
  random = Math.random,
): number | null => {
  const excluded = new Set<number>([...MAP_RESERVED_SECTORS, ...villageSectors]);
  const preferred = [
    ...new Set(
      sectors
        .filter(
          (s) => warringVillageIds.includes(s.villageId) && !excluded.has(s.sector),
        )
        .map((s) => s.sector),
    ),
  ];
  if (preferred.length) {
    return preferred[Math.floor(random() * preferred.length)] ?? null;
  }
  const fallback = [...new Set(sectors.map((s) => s.sector))].filter(
    (s) => !excluded.has(s),
  );
  if (!fallback.length) return null;
  return fallback[Math.floor(random() * fallback.length)] ?? null;
};

/**
 * Pick two distinct non-village, non-reserved sectors for a Cypher Hunt's attacker and
 * defender bosses. Prefers sectors held by the two warring villages before falling back
 * to other eligible sectors so neither boss ever spawns on a village home sector.
 */
export const selectCypherHuntSectors = (
  sectors: Pick<SectorType, "sector" | "villageId">[],
  villageSectors: Iterable<number>,
  warringVillageIds: readonly string[],
  random = Math.random,
): { attackerSector: number; defenderSector: number } | null => {
  const excluded = [...villageSectors];
  const pick = () => selectWarCampSector(sectors, excluded, warringVillageIds, random);
  const attackerSector = pick();
  if (attackerSector === null) return null;
  excluded.push(attackerSector);
  const defenderSector = pick();
  return defenderSector === null ? null : { attackerSector, defenderSector };
};

/**
 * Pick `count` distinct non-village, non-reserved sectors for a World War Cypher Hunt,
 * preferring sectors held by living participants and avoiding active shrine sectors first.
 */
export const selectWorldWarCypherHuntSectors = (
  sectors: Pick<SectorType, "sector" | "villageId">[],
  villageSectors: Iterable<number>,
  warringVillageIds: readonly string[],
  count: number,
  objectiveSectors: Iterable<number> = [],
  random = Math.random,
): number[] | null => {
  const excluded = new Set<number>([...MAP_RESERVED_SECTORS, ...villageSectors]);
  const objectiveSet = new Set<number>(objectiveSectors);
  const allEligible: number[] = [];
  for (let s = 0; s < MAP_TOTAL_SECTORS; s++) {
    if (!excluded.has(s)) allEligible.push(s);
  }
  if (allEligible.length < count) return null;
  const preferred = [
    ...new Set(
      sectors
        .filter(
          (s) =>
            warringVillageIds.includes(s.villageId) &&
            !excluded.has(s.sector) &&
            !objectiveSet.has(s.sector),
        )
        .map((s) => s.sector),
    ),
  ];
  const preferredSet = new Set(preferred);
  const nonObjectiveFallback = allEligible.filter(
    (s) => !preferredSet.has(s) && !objectiveSet.has(s),
  );
  const objectiveFallback = allEligible.filter(
    (s) => !preferredSet.has(s) && objectiveSet.has(s),
  );
  const ordered = [
    ...shuffle(preferred, (n) => Math.floor(random() * n)),
    ...shuffle(nonObjectiveFallback, (n) => Math.floor(random() * n)),
    ...shuffle(objectiveFallback, (n) => Math.floor(random() * n)),
  ];
  return ordered.slice(0, count);
};

export type MaskedCypherHuntRival = {
  villageId: string;
  villageName: string;
  progress: number;
  decrypted: boolean;
  bossHpPercent: number;
};

export type MaskedWarCypherHunt = {
  id: string;
  warId: string;
  startsAt: Date;
  endsAt: Date;
  target: number;
  ownProgress: number;
  enemyProgress: number;
  decryptedAt: Date | null;
  enemyDecrypted: boolean;
  /** Unveiled only after the viewer's own side has decrypted; enemy sector is never exposed. */
  sector: number | null;
  ownBossMaxHealth: number;
  ownBossCurrentHealth: number;
  enemyBossMaxHealth: number;
  enemyBossCurrentHealth: number;
  winnerVillageId: string | null;
  resolvedAt: Date | null;
  /** Sanitized rival progress for N-sided World War Cypher Hunts (sectors never exposed). */
  rivals?: MaskedCypherHuntRival[];
};

/** Only the viewer's own decryption unlocks a boss sector in notices and war panels. */
export const getCypherHuntNotice = (
  hunt: Pick<WarCypherHunt, "id" | "endsAt">,
  own:
    | Pick<WarCypherHuntParticipant, "progress" | "sector" | "decryptedAt">
    | undefined,
  rules: Partial<WarRules> | null | undefined,
) => ({
  id: hunt.id,
  endsAt: hunt.endsAt,
  target: resolveWarRules(rules).cypherHuntTarget,
  ownProgress: own?.progress ?? 0,
  sector: own?.decryptedAt ? own.sector : null,
});

/** Mask hidden sectors and project a viewer-safe Cypher Hunt view for a World War participant. */
export const maskWorldWarCypherHuntForViewer = (
  hunt: WarCypherHunt & { participants: WarCypherHuntParticipant[] },
  sideVillageId: string,
  rules: Partial<WarRules> | null | undefined,
  villageNames: ReadonlyMap<string, string>,
): MaskedWarCypherHunt => {
  const own = hunt.participants.find((p) => p.villageId === sideVillageId);
  const rivals: MaskedCypherHuntRival[] = hunt.participants
    .filter((p) => p.villageId !== sideVillageId)
    .map((p) => ({
      villageId: p.villageId,
      villageName: villageNames.get(p.villageId) ?? "Unknown",
      progress: p.progress,
      decrypted: !!p.decryptedAt,
      bossHpPercent: Math.round(
        (p.bossCurrentHealth / Math.max(1, p.bossMaxHealth)) * 100,
      ),
    }))
    .sort(
      (a, b) =>
        Number(b.decrypted) - Number(a.decrypted) ||
        (a.decrypted && b.decrypted
          ? a.bossHpPercent - b.bossHpPercent
          : b.progress - a.progress) ||
        a.villageName.localeCompare(b.villageName),
    );
  const topRival = rivals[0];
  return {
    ...getCypherHuntNotice(hunt, own, rules),
    warId: hunt.warId,
    startsAt: hunt.startsAt,
    enemyProgress: topRival?.progress ?? 0,
    decryptedAt: own?.decryptedAt ?? null,
    enemyDecrypted: Boolean(topRival?.decrypted),
    ownBossMaxHealth: own?.bossMaxHealth ?? 0,
    ownBossCurrentHealth: own?.bossCurrentHealth ?? 0,
    enemyBossMaxHealth: 100,
    enemyBossCurrentHealth: topRival?.bossHpPercent ?? 100,
    winnerVillageId: hunt.winnerVillageId,
    resolvedAt: hunt.resolvedAt,
    rivals,
  };
};

/** Read one side of a two-sided hunt, including its private boss location for admission. */
export const getCypherHuntSideState = (hunt: WarCypherHunt, isAttacker: boolean) => {
  const side = isAttacker ? "attacker" : "defender";
  return {
    progress: hunt[`${side}Progress`],
    sector: hunt[`${side}Sector`],
    decryptedAt: hunt[`${side}DecryptedAt`],
    bossId: hunt[`${side}BossId`],
    bossMaxHealth: hunt[`${side}BossMaxHealth`],
    bossCurrentHealth: hunt[`${side}BossCurrentHealth`],
  };
};

/** Mask hidden sectors and project a viewer-safe Cypher Hunt view for the viewer's war side. */
export const maskCypherHuntForViewer = (
  hunt: WarCypherHunt,
  sideVillageId: string,
  activeWar: Pick<War, "attackerVillageId"> & { rules?: Partial<WarRules> | null },
): MaskedWarCypherHunt => {
  const isAttacker = sideVillageId === activeWar.attackerVillageId;
  const own = getCypherHuntSideState(hunt, isAttacker);
  const enemy = getCypherHuntSideState(hunt, !isAttacker);
  return {
    ...getCypherHuntNotice(hunt, own, activeWar.rules),
    warId: hunt.warId,
    startsAt: hunt.startsAt,
    enemyProgress: enemy.progress,
    decryptedAt: own.decryptedAt,
    enemyDecrypted: !!enemy.decryptedAt,
    ownBossMaxHealth: own.bossMaxHealth,
    ownBossCurrentHealth: own.bossCurrentHealth,
    enemyBossMaxHealth: enemy.bossMaxHealth,
    enemyBossCurrentHealth: enemy.bossCurrentHealth,
    winnerVillageId: hunt.winnerVillageId,
    resolvedAt: hunt.resolvedAt,
  };
};
