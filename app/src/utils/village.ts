import type { SHRINE_BOOST_TYPE, StructureRoute } from "@/drizzle/constants";
import {
  BUILDING_UPGRADE_BASE_COST,
  BUILDING_UPGRADE_PER_LEVEL_COST,
  FACTION_RAID_BOOST_PERCENT,
  FED_BANK_INTEREST,
  SHRINE_BOOST_BASE_PERC,
  SHRINE_BOOST_PER_SHRINE_PERC,
  VILLAGE_MAINTAINED_STRUCTURE_ROUTES,
  VILLAGE_STRUCTURE_UPGRADE_BASE_COST,
  VILLAGE_STRUCTURE_UPGRADE_PER_LEVEL_COST,
  WAREHOUSE_CONSTRUCTION_COST,
  WAREHOUSE_UPGRADE_COST,
} from "@/drizzle/constants";
import type {
  UserData,
  Village,
  VillageAlliance,
  VillageStructure,
} from "@/drizzle/schema";
import { getWarRelationship } from "@/libs/objectiveWar";
import type { UserWithRelations } from "@/routers/profile";
import { findVillageUserRelationship } from "@/utils/alliance";
import { getUserFederalStatus } from "@/utils/paypal";

/**
 * Structure columns that only the sector map and village pages read, from their own
 * queries. Structure art (`worldArt`) is most of a village's profile payload.
 */
const PROFILE_OMITTED_STRUCTURE_COLUMNS = [
  "worldArt",
  "hasPage",
  "showInVillagePage",
  "curSp",
  "maxSp",
] as const;
type ProfileOmittedStructureColumn = (typeof PROFILE_OMITTED_STRUCTURE_COLUMNS)[number];

/**
 * A village structure as the profile's own village carries it: names, routes, access,
 * levels and the menu's image and map position. Sector queries return the omitted columns.
 */
export type ProfileVillageStructure = Omit<
  VillageStructure,
  ProfileOmittedStructureColumn
> &
  Partial<Pick<VillageStructure, ProfileOmittedStructureColumn>>;

/** The structure without its art, hit points and page flags, for `profile.getUser`. */
export const toProfileVillageStructure = (
  structure: VillageStructure,
): ProfileVillageStructure => {
  const profileStructure: Partial<VillageStructure> = { ...structure };
  for (const column of PROFILE_OMITTED_STRUCTURE_COLUMNS) {
    Reflect.deleteProperty(profileStructure, column);
  }
  return profileStructure as ProfileVillageStructure;
};

/**
 * A village with the relations that sector and structure checks read. The player's own
 * village comes from the profile, so its structures carry the profile's columns only.
 */
export type SectorVillage = Village & {
  relationshipA: VillageAlliance[];
  relationshipB: VillageAlliance[];
  structures: ProfileVillageStructure[];
};

/** The parts of a sector village that decide whether a visitor may use one of its structures. */
export type StructureAccessVillage = Pick<Village, "id" | "sector" | "type"> & {
  relationshipA: VillageAlliance[];
  relationshipB: VillageAlliance[];
  structures: Pick<VillageStructure, "route" | "allyAccess">[];
};

/**
 * The player's own village while they stand in its sector, read from the user data that
 * `profile.getUser` already returned. It is the row `travel.getVillageInSector` resolves
 * for that sector, so the sidebar and structure checks need not wait for that request.
 * Outlaws get undefined: their sector village comes from a different lookup.
 * @param userData - The user data.
 * @returns The user's village, or undefined outside its sector.
 */
export const getOwnSectorVillage = (
  userData?: Pick<
    NonNullable<UserWithRelations>,
    "sector" | "isOutlaw" | "village"
  > | null,
): SectorVillage | undefined => {
  const village = userData?.village;
  if (!userData || userData.isOutlaw || village?.type !== "VILLAGE") return undefined;
  if (village.sector !== userData.sector) return undefined;
  if (!village.structures || !village.relationshipA || !village.relationshipB) {
    return undefined;
  }
  return village as SectorVillage;
};

type VillageVisitor = Pick<NonNullable<UserWithRelations>, "villageId"> & {
  userId?: string;
  village?: { sector: number } | null;
  activeWars?: Parameters<typeof getWarRelationship>[0];
};

/** Living World War opponents cannot visit each other, even with a permanent alliance. */
export const isWorldWarRival = (user: VillageVisitor, villageId: string) =>
  getWarRelationship(
    user.activeWars?.filter(
      (war) => war.type === "WORLD_WAR" && war.status === "ACTIVE",
    ) ?? [],
    { userId: user.userId ?? "", villageId: user.villageId },
    { userId: "", villageId },
  ) === "ENEMY";

/**
 * World War rivals lose both village and building access. Ordinary wars leave
 * permanent allies' building permissions intact.
 * @param userData - The user data.
 * @param structureRoute - The requested structure, or none for the village itself.
 * @param sectorVillage - The sector village data, including relationships and structures.
 * @returns A boolean indicating whether the user can access the structure.
 */
export const canAccessStructure = (
  userData: VillageVisitor,
  structureRoute?: StructureRoute,
  sectorVillage?: StructureAccessVillage | null,
) => {
  if (!sectorVillage) return !structureRoute;
  const structure =
    structureRoute && sectorVillage.structures.find((s) => s.route === structureRoute);
  if (structureRoute && !structure) return false;
  const ownVillage = userData.village?.sector === sectorVillage.sector;
  if (ownVillage || sectorVillage.type === "SAFEZONE") return true;
  if (isWorldWarRival(userData, sectorVillage.id)) return false;
  if (!structure) return true;
  const relationship = findVillageUserRelationship(sectorVillage, userData.villageId);
  return relationship?.status === "ALLY" && structure.allyAccess !== 0;
};

/**
 * Explains why `canAccessStructure` refused a building, naming where to travel when the
 * player's own village has it.
 * @param userData - The user data, whose village carries its structures.
 * @param structureRoute - The requested structure, or none for the village itself.
 * @param sectorVillage - The village in the player's current sector, if any.
 * @returns A sentence for the player.
 */
export const structureAccessDeniedMessage = (
  userData: Pick<NonNullable<UserWithRelations>, "village">,
  structureRoute?: StructureRoute,
  sectorVillage?: SectorVillage | null,
) => {
  const home = userData.village;
  const homeStructure = structureRoute
    ? home?.structures?.find((s) => s.route === structureRoute)
    : undefined;
  const hereStructure = structureRoute
    ? sectorVillage?.structures.find((s) => s.route === structureRoute)
    : undefined;
  const place = hereStructure?.name ?? homeStructure?.name;
  const travelHome = home && (!structureRoute || homeStructure);
  if (!sectorVillage) {
    if (!travelHome)
      return "You need to be in a village to go there. Travel to one first.";
    return place
      ? `The ${place} is in ${home.name}. Travel there first.`
      : `You are outside ${home.name}. Travel there first.`;
  }
  if (!structureRoute)
    return `${sectorVillage.name} is closed to your village during the World War.`;
  if (!hereStructure) {
    return travelHome && home.id !== sectorVillage.id
      ? `${sectorVillage.name} has no ${place ?? "such building"}. Travel to ${home.name} to use yours.`
      : `${sectorVillage.name} has no ${place ?? "such building"}.`;
  }
  return travelHome
    ? `The ${place} in ${sectorVillage.name} is closed to your village. Travel to ${home.name} to use yours.`
    : `The ${place} in ${sectorVillage.name} is closed to your village.`;
};

export type StructureAttribute = Extract<keyof VillageStructure, `${string}PerLvl`>;

/** What boost calculations read, which battle snapshots keep from each structure. */
export type BoostStructure = Pick<
  VillageStructure,
  | StructureAttribute
  | "level"
  | "temporaryLevelBonus"
  | "temporaryLevelBonusExpiresAt"
  | "raidBoostExpiresAt"
> & {
  temporaryLevelCap?: VillageStructure["temporaryLevelCap"];
};

type StructureLevel = Pick<
  BoostStructure,
  "level" | "temporaryLevelBonus" | "temporaryLevelCap" | "temporaryLevelBonusExpiresAt"
>;

/** War penalties can restrict new squads, but temporary boosts cannot grant permanent squad slots. */
export const getAnbuSquadLimit = (
  hall: StructureLevel & Pick<VillageStructure, "maxLevel">,
  now?: Date,
) => Math.min(hall.level, hall.maxLevel, getEffectiveStructureLevel(hall, now));

/**
 * Calculates the effective level of a structure, including temporary bonuses/caps from war outcomes.
 * @param structure - The village structure.
 * @param now - The current date (optional, defaults to now)
 * @returns The effective level including temporary bonus or cap if not expired.
 */
export const getEffectiveStructureLevel = (
  structure: StructureLevel,
  now: Date = new Date(),
): number => {
  const bonusExpiry = structure.temporaryLevelBonusExpiresAt;
  const bonusActive = Boolean(bonusExpiry && new Date(bonusExpiry) > now);
  if (bonusActive && structure.temporaryLevelCap != null) {
    return structure.level > 0
      ? Math.min(structure.level, structure.temporaryLevelCap)
      : 0;
  }
  const level = structure.level + (bonusActive ? structure.temporaryLevelBonus : 0);
  return Math.max(0, level);
};

/** Patrol slots use the lower of the built and effective levels to preserve war penalties. */
export const getStructureBonusLevel = (
  attribute: StructureAttribute,
  structure: StructureLevel,
  effectiveLevel = getEffectiveStructureLevel(structure),
) =>
  attribute === "patrolSlotsPerLvl"
    ? Math.min(structure.level, effectiveLevel)
    : effectiveLevel;

/**
 * Calculates the total boost for a given structure attribute in a village.
 * @param attribute - The attribute to calculate the boost for.
 * @param structures - An optional array of village structures.
 * @returns The total boost for the given attribute.
 */
export const getStrucBoost = (
  attribute: StructureAttribute,
  structures?: BoostStructure[],
) => {
  return (
    structures?.reduce(
      (total, structure) =>
        total +
        structure[attribute] *
          getStructureBonusLevel(attribute, structure) *
          getRaidStructureMultiplier(structure),
      0,
    ) ?? 0
  );
};

/**
 * Calculates the boost factor for a given shrine boost type: 0 unless the village has
 * that boost active, otherwise getShrineBoostPercentage(sectors) / 100.
 * @param sectors - The number of boosting shrines (countBoostingShrines).
 * @param boostType - The type of boost to calculate.
 * @param village - The village to calculate the boost for.
 * @returns The boost factor for the given shrine boost type.
 */
export const getShrineBoost = (
  sectors: number,
  boostType: SHRINE_BOOST_TYPE,
  village?: Village | null,
) => {
  const now = new Date();
  const shrineBoost = village?.shrineSettings?.activeBoosts?.[boostType];
  const expiry = shrineBoost ? new Date(shrineBoost) : now;
  if (expiry < now) return 0;
  if (!shrineBoost || sectors <= 0) return 0;
  return getShrineBoostPercentage(sectors) / 100;
};

/** Boost percentage from boosting shrines: base with 1+, then a step per additional shrine. */
export const getShrineBoostPercentage = (shrineCount: number) =>
  shrineCount > 0
    ? SHRINE_BOOST_BASE_PERC + (shrineCount - 1) * SHRINE_BOOST_PER_SHRINE_PERC
    : 0;

/**
 * Calculates the bank interest rate based on the boost value. Boost value is
 * the sum of all bank interest boosts from village structures multiplied by the
 * level of the structure.
 *
 * @param boost - The boost value to calculate the interest rate.
 * @param user - Adds the federal supporter bonus when given.
 * @returns The daily bank interest rate in percent.
 */
export const calcBankInterest = (
  boost: number,
  user?: Pick<UserData, "staffAccount" | "federalStatus">,
) => {
  const baseFactor = boost > 1 ? 1 + (boost - 1) * 0.1 : 1;
  if (!user) return baseFactor;
  return baseFactor + FED_BANK_INTEREST[getUserFederalStatus(user)];
};

/**
 * Calculates the cost of upgrading a village structure.
 *
 * @param structure - The village structure to upgrade.
 * @returns The cost of upgrading the structure in village funds
 */
export const calcStructureUpgrade = (
  structure: VillageStructure,
  village: Village & { structures: VillageStructure[] },
  now?: Date,
) => {
  // The Warehouse has fixed construction and upgrade prices, untaxed and undiscounted.
  if (structure.route === "/warehouse") {
    const cost =
      structure.level === 0 ? WAREHOUSE_CONSTRUCTION_COST : WAREHOUSE_UPGRADE_COST;
    return { cost, tax: 0, discount: 0, total: cost };
  }
  // Base cost (uses base level, not effective level - upgrades are based on permanent level)
  const isVillageStructure =
    village.type === "VILLAGE" && isMaintainedStructure(structure.route);
  const cost = isVillageStructure
    ? VILLAGE_STRUCTURE_UPGRADE_BASE_COST +
      VILLAGE_STRUCTURE_UPGRADE_PER_LEVEL_COST * structure.level
    : BUILDING_UPGRADE_BASE_COST + BUILDING_UPGRADE_PER_LEVEL_COST * structure.level;
  // Village tax
  const population = village.populationCount;
  const hundredsOver200 = Math.max(Math.floor((population - 200) / 100), 0);
  const taxPerc = Math.min(hundredsOver200 * 0.05, 0.25);
  const tax = Math.floor(cost * taxPerc);
  const subTotal = cost + tax;
  // Discount (uses effective level for benefits)
  const townHall = village?.structures.find((s) => s.name === "Town Hall");
  const discountLevel = townHall
    ? getEffectiveStructureLevel(townHall, now) *
      (townHall.structureDiscountPerLvl ?? 0)
    : 0;
  const discount = Math.floor(subTotal * (discountLevel / 100));
  // Return result & infor on calculation
  return { cost, tax, discount, total: subTotal - discount };
};

/** Whether a structure at this route is village-funded and billed monthly upkeep. */
export const isMaintainedStructure = (route: string) =>
  (VILLAGE_MAINTAINED_STRUCTURE_ROUTES as readonly string[]).includes(route);

/** Built structures a village is billed monthly upkeep for. */
export const countMaintainedStructures = (
  structures: Pick<VillageStructure, "level" | "route">[],
) =>
  structures.filter(
    (structure) => structure.level > 0 && isMaintainedStructure(structure.route),
  ).length;

/** Raid bonuses multiply each benefit supplied by the matching structure. */
export const getRaidStructureMultiplier = (
  structure: BoostStructure,
  now = new Date(),
) =>
  structure.raidBoostExpiresAt && new Date(structure.raidBoostExpiresAt) > now
    ? 1 + FACTION_RAID_BOOST_PERCENT / 100
    : 1;

/**
 * Count only active, unlocked shrines for every boost consumer. Omitted shrine levels
 * preserve callers that already load only active shrines; reserve locks retain ownership.
 */
export const countBoostingShrines = (
  sectors:
    | {
        sector?: number;
        boostLockedUntil?: Date | string | null;
        shrineLevel?: number;
      }[]
    | undefined,
  now = new Date(),
) =>
  sectors?.filter(
    (sector) =>
      (sector.shrineLevel === undefined || sector.shrineLevel > 0) &&
      (!sector.boostLockedUntil || new Date(sector.boostLockedUntil) <= now),
  ).length ?? 0;

/**
 * One display order for every village, faction, hideout, stronghold and safe zone. Keys are
 * routes, so renamed counterparts (Mission Hall / Crimes Board, Town Hall / Rumours, Clan
 * Hall / Factions) share a slot; route-less structures (Walls, Protectors) key on their name.
 * The order is the one villages have always shown (names, Z to A).
 */
const STRUCTURE_DISPLAY_ORDER = [
  "/warehouse",
  "Walls",
  "/traininggrounds",
  "/townhall",
  "/souvenirs",
  "/silentBlade",
  "/chakraStorm",
  "/science",
  "/ramenshop",
  "Protectors",
  "/missionhall",
  "/minigames",
  "/itemshop",
  "/hospital",
  "/home",
  "/historybuilding",
  "/towerDefense",
  "/globalanbuhq",
  "/colosseum",
  "/clanhall",
  "/pets",
  "/blackmarket",
  "/battlearena",
  "/bank",
  "/auctionhouse",
  "/anbu",
  "/adminbuilding",
  "/academy",
];
const STRUCTURE_DISPLAY_RANK = new Map(
  STRUCTURE_DISPLAY_ORDER.map((key, index) => [key, index]),
);

/** Sort structures into the shared display order; unknown ones follow, by name. */
export const sortVillageStructures = <T extends { route: string; name: string }>(
  structures: readonly T[],
): T[] => {
  const rank = (structure: T) =>
    STRUCTURE_DISPLAY_RANK.get(structure.route || structure.name) ??
    STRUCTURE_DISPLAY_ORDER.length;
  return [...structures].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
};

/** Share the village directory and its ally visibility rules with world navigation. */
export const villageDirectory = (structures: VillageStructure[], ownSector: boolean) =>
  structures.filter(
    (s) => s.hasPage !== 0 && s.showInVillagePage && (ownSector || s.allyAccess),
  );
