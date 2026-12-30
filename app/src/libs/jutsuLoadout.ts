import type { Jutsu } from "@/drizzle/schema";
import { effectLabel } from "@/libs/itemStats";
import {
  countEquippedByCap,
  findExceededJutsuEquipCap,
  getJutsuCapFlags,
  getJutsuCategoryDef,
  type JutsuEquipCap,
} from "@/libs/jutsu";
import {
  calcJutsuEquipLimit,
  canUseJutsu,
  checkJutsuBloodlineItem,
  findJutsuRequirementFailure,
} from "@/libs/jutsuRequirements";
import type { MasteryStatSource } from "@/libs/mastery";
import type { UserWithRelations } from "@/routers/profile";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import type { JutsuLoadoutChange } from "@/validators/jutsu";

/**
 * The equipped jutsu in the order their slots show them: the stored order without entries
 * that are not equipped, then equipped jutsu the stored order does not list.
 */
export const getShownJutsuOrder = ({
  jutsuIds,
  equippedJutsuIds,
}: JutsuLoadoutState): string[] => {
  const equipped = new Set(equippedJutsuIds);
  return completeOrder(jutsuIds, equippedJutsuIds).filter((id) => equipped.has(id));
};

/**
 * Apply one change to a loadout, or return undefined when it changes nothing the player
 * sees or names a jutsu that is not equipped as its target. Entries stored without being
 * equipped keep their places, except the placed jutsu, which is listed once.
 */
export const arrangeJutsuLoadout = (
  state: JutsuLoadoutState,
  change: JutsuLoadoutChange,
): JutsuLoadoutArrangement | undefined => {
  const { jutsuId } = change;
  const order = completeOrder(state.jutsuIds, state.equippedJutsuIds);
  const without = (id: string) => order.filter((entry) => entry !== id);
  const isEquipped = state.equippedJutsuIds.includes(jutsuId);
  const arranged = (
    jutsuIds: string[],
    flags: Pick<JutsuLoadoutArrangement, "equipId" | "unequipId"> = {},
  ): JutsuLoadoutArrangement => {
    const equippedJutsuIds = state.equippedJutsuIds.filter(
      (id) => id !== flags.unequipId,
    );
    if (flags.equipId) equippedJutsuIds.push(flags.equipId);
    return {
      jutsuIds,
      equippedJutsuIds: getShownJutsuOrder({ jutsuIds, equippedJutsuIds }),
      ...flags,
    };
  };

  if (change.type === "remove") {
    return isEquipped ? arranged(without(jutsuId), { unequipId: jutsuId }) : undefined;
  }
  const targetId = change.targetJutsuId;
  if (targetId === undefined) {
    const jutsuIds = [...without(jutsuId), jutsuId];
    if (!isEquipped) return arranged(jutsuIds, { equipId: jutsuId });
    return getShownJutsuOrder(state).at(-1) === jutsuId
      ? undefined
      : arranged(jutsuIds);
  }
  if (targetId === jutsuId || !state.equippedJutsuIds.includes(targetId))
    return undefined;
  if (isEquipped) {
    return arranged(
      order.map((id) => (id === jutsuId ? targetId : id === targetId ? jutsuId : id)),
    );
  }
  return arranged(
    without(jutsuId).map((id) => (id === targetId ? jutsuId : id)),
    { equipId: jutsuId, unequipId: targetId },
  );
};

/**
 * What a change would do, for the label of a drag, the choice of a place and the check
 * before it is sent. Undefined when it changes nothing. `user` adds the requirements the
 * server checks; without `caps` nothing is refused here and the server decides alone.
 */
export const describeJutsuLoadoutChange = ({
  change,
  state,
  owned,
  maxEquip,
  caps,
  user,
}: {
  change: JutsuLoadoutChange;
  state: JutsuLoadoutState;
  /** Every owned jutsu. */
  owned: LoadoutJutsu[];
  maxEquip: number;
  caps: JutsuEquipCap[] | undefined;
  user?: NonNullable<UserWithRelations>;
}): JutsuLoadoutPreview | undefined => {
  const arrangement = arrangeJutsuLoadout(state, change);
  const moved = owned.find((row) => row.jutsuId === change.jutsuId);
  if (!arrangement || !moved) return undefined;
  const { equipId, unequipId } = arrangement;
  const { name } = moved.jutsu;
  const targetId = change.type === "place" ? change.targetJutsuId : undefined;
  const targetName = owned.find((row) => row.jutsuId === targetId)?.jutsu.name;
  const words =
    change.type === "remove"
      ? { label: "Unequip", done: `${name} is unequipped` }
      : equipId === undefined
        ? targetId === undefined
          ? { label: "Moves to the end", done: `${name} moves to the end` }
          : {
              label: `Changes places with ${targetName}`,
              done: `${name} changes places with ${targetName}`,
            }
        : targetId === undefined
          ? { label: "Equip", done: `${name} is equipped` }
          : {
              label: `Replaces ${targetName}`,
              done: `${name} replaces ${targetName}`,
            };
  if (!caps) return { ...words, limits: [] };
  const equippedIds = new Set(state.equippedJutsuIds);
  const step = {
    equipped: owned.filter((row) => equippedIds.has(row.jutsuId)),
    incoming: equipId === undefined ? undefined : moved,
    outgoingId: unequipId,
    caps,
  };
  // Moves within the loadout and removals are never refused.
  const { incoming } = step;
  const refusal =
    incoming &&
    ((user && findJutsuUseRefusal(incoming.jutsu, user, user.effectiveMasteries)) ??
      findJutsuEquipLimitRefusal({ ...step, incoming, maxEquip }));
  return { ...words, refusal, limits: listTouchedJutsuEquipLimits(step) };
};

/**
 * Why the equip limits refuse `incoming`, as the text shown to the player, or undefined
 * when it fits. The jutsu it replaces does not count toward any limit.
 */
export const findJutsuEquipLimitError = (change: JutsuEquipLimitCheck) =>
  findJutsuEquipLimitRefusal(change)?.message;

const findJutsuEquipLimitRefusal = ({
  equipped,
  incoming,
  outgoingId,
  maxEquip,
  caps,
}: JutsuEquipLimitCheck): JutsuEquipRefusal | undefined => {
  const staying = equipped.filter((entry) => entry.jutsuId !== outgoingId);
  if (staying.length >= maxEquip)
    return {
      message: "You cannot equip more jutsu",
      reason: "Unequip other first",
      isLimit: true,
    };
  const counts = countEquippedByCap(staying, caps);
  const exceeded = findExceededJutsuEquipCap(
    getJutsuCapFlags(incoming.jutsu),
    counts,
    caps,
  );
  return (
    exceeded && {
      message: `You cannot equip more than ${exceeded.max} ${exceeded.label} jutsu`,
      reason: `${effectLabel(exceeded.key)}: ${counts[exceeded.key] ?? 0} of ${exceeded.max}`,
      isLimit: true,
    }
  );
};

/**
 * Why a player cannot equip a jutsu they own, or undefined when they can: visibility,
 * requirements, bloodline item, then the equip limits.
 */
export const findJutsuEquipError = ({
  user,
  masteries,
  ...change
}: JutsuEquipChange & {
  incoming: LoadoutJutsu;
  user: NonNullable<UserWithRelations>;
  /** effectiveMasteries of the user; see canUseJutsu */
  masteries?: MasteryStatSource;
}): string | undefined =>
  findJutsuUseRefusal(change.incoming.jutsu, user, masteries)?.message ??
  findJutsuEquipLimitError({ ...change, maxEquip: calcJutsuEquipLimit(user) });

/** Why the player cannot use a jutsu, whatever else is equipped. */
const findJutsuUseRefusal = (
  jutsu: Jutsu,
  user: NonNullable<UserWithRelations>,
  masteries: MasteryStatSource | undefined,
): JutsuEquipRefusal | undefined => {
  if (jutsu.hidden && !canChangeContent(getContentRole(user)))
    return { message: "Jutsu is hidden, cannot be equipped", reason: "Hidden" };
  // The bloodline item has its own message, so the shared requirements skip it.
  if (!canUseJutsu(jutsu, user, true, masteries)) {
    const unmet = findJutsuRequirementFailure(jutsu, user, {
      ignoreBloodlineItem: true,
      masteries,
    });
    return {
      message: "You cannot equip this jutsu due to missing requirements",
      reason: unmet?.short || "Not available",
    };
  }
  if (!checkJutsuBloodlineItem(jutsu, user.items))
    return {
      message: "You don't have the required bloodline item equipped for this jutsu",
      reason: "Needs an item",
    };
  return undefined;
};

/**
 * The category limits worth showing for a change, counted as they stand after it: those
 * some equipped jutsu fills and those the incoming or outgoing jutsu belongs to.
 */
export const listTouchedJutsuEquipLimits = ({
  equipped,
  incoming,
  outgoingId,
  caps,
}: JutsuEquipChange): JutsuEquipLimitCount[] => {
  const outgoing = equipped.filter((entry) => entry.jutsuId === outgoingId);
  const staying = equipped.filter((entry) => entry.jutsuId !== outgoingId);
  const moving = countEquippedByCap(
    incoming ? [...outgoing, incoming] : outgoing,
    caps,
  );
  const counts = countEquippedByCap(incoming ? [...staying, incoming] : staying, caps);
  return caps.flatMap(({ key, max }) => {
    const count = counts[key] ?? 0;
    const isTouched = (moving[key] ?? 0) > 0;
    if (count === 0 && !isTouched) return [];
    const { label } = getJutsuCategoryDef(key);
    return [{ key, label, count, max, isTouched, isExceeded: count > max }];
  });
};

/** Every category limit with the equipped jutsu that count toward it, in the rules' order. */
export const listJutsuEquipLimits = (
  equipped: LoadoutJutsu[],
  caps: JutsuEquipCap[],
): JutsuEquipLimit[] =>
  caps.map(({ key, max }) => ({
    key,
    max,
    jutsuIds: equipped
      .filter(({ jutsu }) => getJutsuCapFlags(jutsu)[key])
      .map(({ jutsuId }) => jutsuId),
  }));

/** Each stored jutsu once, followed by equipped jutsu the stored order does not list. */
const completeOrder = (jutsuIds: string[], equippedJutsuIds: string[]) => [
  ...new Set([...jutsuIds, ...equippedJutsuIds]),
];

/** A loadout's stored order, which may list jutsu that are not equipped, and the equipment. */
export type JutsuLoadoutState = { jutsuIds: string[]; equippedJutsuIds: string[] };

/** A changed loadout: the order to store, the equipped jutsu as shown, and the flags to flip. */
export type JutsuLoadoutArrangement = JutsuLoadoutState & {
  equipId?: string;
  unequipId?: string;
};

/** A change before it is made: its words, what it breaks and the limits after it. */
export type JutsuLoadoutPreview = {
  /** What it will do: "Replaces Heal". */
  label: string;
  /** What it did, as a sentence for screen readers. */
  done: string;
  refusal?: JutsuEquipRefusal;
  limits: JutsuEquipLimitCount[];
};

/** Why a jutsu cannot be equipped: the full message, and a few words for a label. */
export type JutsuEquipRefusal = {
  message: string;
  reason: string;
  /** What is already equipped is in the way, so replacing one of those can help. */
  isLimit?: boolean;
};

/** How many jutsu of one category fit in a loadout, and which take those places now. */
export type JutsuEquipLimit = { key: string; max: number; jutsuIds: string[] };

export type JutsuEquipLimitCount = {
  key: string;
  label: string;
  count: number;
  max: number;
  /** The incoming or outgoing jutsu counts toward this limit. */
  isTouched: boolean;
  isExceeded: boolean;
};

type JutsuEquipLimitCheck = JutsuEquipChange & {
  incoming: LoadoutJutsu;
  maxEquip: number;
};

type LoadoutJutsu = { jutsuId: string; jutsu: Jutsu };

type JutsuEquipChange = {
  /** Every equipped jutsu before the change. */
  equipped: LoadoutJutsu[];
  incoming?: LoadoutJutsu;
  /** The equipped jutsu that leaves its place. */
  outgoingId?: string;
  caps: JutsuEquipCap[];
};
