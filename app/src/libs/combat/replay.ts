import type { BattleAction } from "@/drizzle/schema";
import { maskBattleEffects, maskUsersState } from "@/libs/combat/masking";
import type {
  CompleteBattle,
  GroundEffect,
  ReturnedBattle,
  ReturnedUserState,
  UserEffect,
} from "@/libs/combat/types";
import { createEmptyExtraState } from "@/libs/combat/util";

type Rows<T> = { put: T[]; remove: string[] };
/** Public, versioned recording stored with the expiring battle action log. */
export type BattleReplayRecord =
  | { format: 1; kind: "start"; state: ReturnedBattle }
  | {
      format: 1;
      kind: "step";
      previousVersion: number;
      complete?: boolean;
      gear: ReturnedBattle["extraState"]["preBattleGearModifiers"];
      round: number;
      activeUserId: string | null;
      users: Rows<ReturnedUserState>;
      effects: Rows<UserEffect>;
      ground: Rows<GroundEffect>;
    };

/** Capture only public rendering state, never loadouts, stats, quests or future waves. */
export const captureBattleReplay = (battle: CompleteBattle): ReturnedBattle => {
  // No controller matches the empty spectator identity; use the combat privacy boundary.
  const usersState = maskUsersState(battle.usersState, "");
  return structuredClone({
    id: battle.id,
    version: battle.version,
    round: battle.round,
    activeUserId: battle.activeUserId,
    createdAt: battle.createdAt,
    updatedAt: battle.updatedAt,
    roundStartAt: battle.roundStartAt,
    background: battle.background,
    width: battle.width,
    height: battle.height,
    battleType: battle.battleType,
    rewardScaling: 1,
    forceKeepPools: false,
    usersState,
    usersEffects: maskBattleEffects(battle.usersEffects, battle, ""),
    groundEffects: maskBattleEffects(battle.groundEffects, battle, ""),
    extraState: {
      ...createEmptyExtraState(),
      preBattleGearModifiers: Object.fromEntries(
        usersState.flatMap((user) => {
          const gear = battle.extraState.preBattleGearModifiers?.[user.userId];
          return gear ? [[user.userId, gear]] : [];
        }),
      ),
      villages: Object.fromEntries(
        usersState.flatMap((user) => {
          const village =
            user.villageId && battle.extraState.villages?.[user.villageId];
          return village
            ? [[village.id, { id: village.id, hexColor: village.hexColor }]]
            : [];
        }),
      ),
      clans: Object.fromEntries(
        usersState.flatMap((user) => {
          const clan = user.clanId && battle.extraState.clans?.[user.clanId];
          return clan ? [[clan.id, { id: clan.id, image: clan.image }]] : [];
        }),
      ),
    },
  });
};

/** Keep only changed public rows and removed IDs in each saved action. */
const changes = <T>(before: T[], after: T[], key: (row: T) => string): Rows<T> => {
  const previous = new Map(before.map((row) => [key(row), JSON.stringify(row)]));
  const next = new Set(after.map(key));
  return {
    put: after.filter((row) => previous.get(key(row)) !== JSON.stringify(row)),
    remove: before.map(key).filter((id) => !next.has(id)),
  };
};
/** Apply a recorded row delta without mutating earlier replay frames. */
const apply = <T>(before: T[], delta: Rows<T>, key: (row: T) => string): T[] => {
  const rows = new Map(before.map((row) => [key(row), row]));
  for (const id of delta.remove) rows.delete(id);
  for (const row of delta.put) rows.set(key(row), row);
  return [...rows.values()];
};

/** Record exact public state changes while combat is already processing in memory. */
export const createBattleReplayRecorder = (battle: CompleteBattle) => {
  let previous = captureBattleReplay(battle);
  let previousVersion = battle.extraState.replayVersion ?? -1;
  let last:
    | { record: Extract<BattleReplayRecord, { kind: "step" }>; before: ReturnedBattle }
    | undefined;
  const delta = (before: ReturnedBattle, next: ReturnedBattle) => ({
    gear: next.extraState.preBattleGearModifiers,
    round: next.round,
    activeUserId: next.activeUserId,
    users: changes(before.usersState, next.usersState, (row) => row.userId),
    effects: changes(before.usersEffects, next.usersEffects, (row) => row.id),
    ground: changes(before.groundEffects, next.groundEffects, (row) => row.id),
  });
  return {
    record: (
      state: CompleteBattle,
      version = previousVersion + 1,
    ): BattleReplayRecord => {
      const next = captureBattleReplay(state);
      const record: Extract<BattleReplayRecord, { kind: "step" }> = {
        format: 1,
        kind: "step",
        previousVersion,
        ...delta(previous, next),
      };
      last = { record, before: previous };
      previous = next;
      previousVersion = version;
      state.extraState.replayVersion = version;
      return record;
    },
    /** Include wave arrivals, visual expiry and settlement performed after the final action. */
    finish: (state: CompleteBattle, complete: boolean) => {
      if (last)
        Object.assign(last.record, delta(last.before, captureBattleReplay(state)), {
          complete,
        });
    },
  };
};

/** Rebuild recorded frames without computing damage, durations or battle outcomes. */
export const rebuildBattleReplay = (
  entries: Pick<BattleAction, "battleVersion" | "battleRound" | "replay">[],
) => {
  const ordered = [...entries].sort(
    (a, b) => a.battleVersion - b.battleVersion || a.battleRound - b.battleRound,
  );
  const start = ordered[0]?.replay;
  if (start?.format !== 1 || start.kind !== "start") return null;
  let state = start.state;
  const frames = [state];
  let previousVersion = ordered[0]!.battleVersion;
  for (const entry of ordered.slice(1)) {
    const delta = entry.replay;
    // Never invent state across missing records or a recording format we cannot read.
    if (
      delta?.format !== 1 ||
      delta.kind !== "step" ||
      delta.previousVersion !== previousVersion
    )
      return null;
    previousVersion = entry.battleVersion;
    state = {
      ...state,
      version: entry.battleVersion + 1,
      round: delta.round,
      activeUserId: delta.activeUserId,
      extraState: { ...state.extraState, preBattleGearModifiers: delta.gear },
      usersState: apply(state.usersState, delta.users, (row) => row.userId),
      usersEffects: apply(state.usersEffects, delta.effects, (row) => row.id),
      groundEffects: apply(state.groundEffects, delta.ground, (row) => row.id),
    };
    frames.push(state);
  }
  return frames;
};
