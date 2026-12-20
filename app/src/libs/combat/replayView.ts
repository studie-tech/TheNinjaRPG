import type { BattleAction } from "@/drizzle/schema";
import { getDefaultBasicActions } from "@/libs/combat/actions";
import type { ReturnedBattle } from "@/libs/combat/types";
import { stripHtmlPreview } from "@/utils/string";

const BASIC_ACTION_ART = new Map(
  Object.values(getDefaultBasicActions(undefined)).map(({ id, name, image }) => [
    id,
    { name, image },
  ]),
);

/** Keep settled originals on the replay field while respecting fleeing, hidden actors and replaced boss forms. */
export const replayFieldBattle = (battle: ReturnedBattle): ReturnedBattle => {
  const usersState = battle.usersState.map((user) =>
    user.leftBattle &&
    user.isOriginal &&
    !user.isSummon &&
    !user.hidden &&
    !user.fledBattle &&
    !user.risesAgain
      ? { ...user, leftBattle: false }
      : user,
  );
  return usersState.some((user, index) => user !== battle.usersState[index])
    ? { ...battle, usersState }
    : battle;
};

/** A terminal reward-only tail stays in the full log without becoming another replay action. */
export const replayTimelineEntries = <
  Entry extends Pick<BattleAction, "actionId" | "appliedEffects" | "replay">,
>(
  entries: Entry[],
): Entry[] => {
  const final = entries.at(-1)?.replay;
  if (final?.kind !== "step" || !final.complete) return entries;
  let end = entries.length;
  while (end > 1) {
    const entry = entries[end - 1];
    if (!entry) break;
    const record = entry.replay;
    if (
      entry.actionId !== "unknown" ||
      entry.appliedEffects.length ||
      record?.kind !== "step" ||
      record.action ||
      record.fields ||
      record.effects ||
      record.ground ||
      record.gear ||
      record.villages ||
      record.clans
    )
      break;
    const onlySettlement = Object.values(record.users ?? {}).every(
      (change) =>
        change &&
        !change.unset?.length &&
        Object.entries(change.set ?? {}).every(
          ([key, value]) => key === "leftBattle" && value === true,
        ),
    );
    if (!onlySettlement) break;
    end--;
  }
  return end === entries.length ? entries : entries.slice(0, end);
};

/** Use immutable cast metadata when present; historical descriptions remain public fallbacks. */
export const replayActionDetails = (
  entry: Pick<BattleAction, "replay" | "actionId" | "description"> & {
    actionImage?: string | null;
  },
  actorName?: string,
) => {
  if (entry.replay?.kind === "step" && entry.replay.action) return entry.replay.action;
  const basic = BASIC_ACTION_ART.get(entry.actionId);
  const description = stripHtmlPreview(entry.description)
    .split(". It is now ")[0]
    ?.trim();
  const actorPrefix = actorName ? `: ${actorName}` : undefined;
  const name =
    actorPrefix && description?.includes(actorPrefix)
      ? description.split(actorPrefix)[0]
      : description?.split(": ")[0];
  return {
    name: basic?.name ?? (name || "Action"),
    image: basic?.image ?? entry.actionImage ?? undefined,
    apCost: undefined,
  };
};

/** A cast can remove its own actor; its preceding public frame still identifies the action owner. */
export const replayActionActor = (
  battle: ReturnedBattle | undefined,
  previous: ReturnedBattle | undefined,
  userId: string | undefined,
) => {
  const current = battle?.usersState.find((user) => user.userId === userId);
  if (current) return current.hidden ? undefined : current;
  return previous?.usersState.find((user) => user.userId === userId && !user.hidden);
};
