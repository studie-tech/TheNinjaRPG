import type { Jutsu } from "@/drizzle/schema";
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
 * Why the equip limits refuse `incoming`, as the text shown to the player, or undefined
 * when it fits. The jutsu it replaces does not count toward any limit.
 */
export const findJutsuEquipLimitError = ({
  equipped,
  incoming,
  outgoingId,
  maxEquip,
  caps,
}: JutsuEquipChange & { incoming: LoadoutJutsu; maxEquip: number }):
  | string
  | undefined => {
  const staying = equipped.filter((entry) => entry.jutsuId !== outgoingId);
  if (staying.length >= maxEquip) return "You cannot equip more jutsu";
  const exceeded = findExceededJutsuEquipCap(
    getJutsuCapFlags(incoming.jutsu),
    countEquippedByCap(staying, caps),
    caps,
  );
  return exceeded
    ? `You cannot equip more than ${exceeded.max} ${exceeded.label} jutsu`
    : undefined;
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
}): string | undefined => {
  const { jutsu } = change.incoming;
  if (jutsu.hidden && !canChangeContent(getContentRole(user)))
    return "Jutsu is hidden, cannot be equipped";
  // The bloodline item has its own message, so the shared requirements skip it.
  if (!canUseJutsu(jutsu, user, true, masteries))
    return "You cannot equip this jutsu due to missing requirements";
  if (!checkJutsuBloodlineItem(jutsu, user.items))
    return "You don't have the required bloodline item equipped for this jutsu";
  return findJutsuEquipLimitError({ ...change, maxEquip: calcJutsuEquipLimit(user) });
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

export type JutsuEquipLimitCount = {
  key: string;
  label: string;
  count: number;
  max: number;
  /** The incoming or outgoing jutsu counts toward this limit. */
  isTouched: boolean;
  isExceeded: boolean;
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
