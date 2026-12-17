import type { BattleAction } from "@/drizzle/schema";
import { maskBattleEffects, maskUsersState } from "@/libs/combat/masking";
import { loggedHealth } from "@/libs/combat/playback";
import type {
  ActionEffect,
  CombatAction,
  CompleteBattle,
  GroundEffect,
  LoggedHealth,
  PreBattleGearModifiers,
  ReturnedBattle,
  ReturnedUserState,
  UserEffect,
} from "@/libs/combat/types";
import { createEmptyExtraState } from "@/libs/combat/util";

type Fields<T> = { set?: Partial<T>; unset?: (keyof T)[] };
type Rows<T> = Record<string, Fields<T> | null>;
/** Public, versioned recording stored with the expiring battle action log. */
export type BattleReplayRecord =
  | { format: 2; kind: "start"; state: ReturnedBattle }
  | {
      format: 2;
      kind: "step";
      previousVersion: number;
      complete?: boolean;
      action?: BattleReplayAction;
      hits?: LoggedHealth[];
      fields?: Partial<Pick<ReturnedBattle, "round" | "activeUserId">>;
      gear?: Rows<PreBattleGearModifiers>;
      villages?: Rows<ReturnedBattle["extraState"]["villages"][string]>;
      clans?: Rows<ReturnedBattle["extraState"]["clans"][string]>;
      users?: Rows<ReturnedUserState>;
      effects?: Rows<UserEffect>;
      ground?: Rows<GroundEffect>;
    };

export type BattleReplayAction = Pick<CombatAction, "name" | "image" | "type"> & {
  apCost: number;
};

/** Record only the action actually performed, excluding hidden actions and actors. */
export const captureBattleReplayAction = (
  action: CombatAction,
  apCost: number,
  actorHidden = false,
): BattleReplayAction | undefined =>
  action.hidden || action.data?.hidden || actorHidden
    ? undefined
    : { name: action.name, image: action.image, type: action.type, apCost };

/** Capture only public rendering state, never loadouts, stats, quests or future waves. */
export const captureBattleReplay = (
  battle: CompleteBattle,
  capturedAt = Date.now(),
): ReturnedBattle => {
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
    usersEffects: maskBattleEffects(battle.usersEffects, battle, "").map((effect) => {
      if (!effect.timedBuffExpiresAt) return effect;
      // Playback uses the captured lifetime, independent of the viewer's clock.
      const { timedBuffExpiresAt, ...fields } = effect;
      const recorded = { ...fields, isTimedBuff: true };
      return timedBuffExpiresAt <= capturedAt ? { ...recorded, rounds: 0 } : recorded;
    }),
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

/** Saved JSON needs explicit removals; unlike live deltas it cannot recover from a canonical read. */
const changedFields = <T extends object>(before: T | undefined, after: T) => {
  const set = Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) =>
        value !== undefined &&
        JSON.stringify(value) !== JSON.stringify(before?.[key as keyof T]),
    ),
  ) as Partial<T>;
  const unset = (Object.keys(before ?? {}) as (keyof T)[]).filter(
    (key) => before?.[key] !== undefined && after[key] === undefined,
  );
  return Object.keys(set).length || unset.length
    ? {
        ...(Object.keys(set).length ? { set } : {}),
        ...(unset.length ? { unset } : {}),
      }
    : undefined;
};

/** Store full fields only for arrivals, changed fields for updates, and null for removed rows. */
const changes = <T extends object>(before: Map<string, T>, after: Map<string, T>) => {
  const rows = Object.create(null) as Rows<T>;
  for (const [id, row] of after) {
    const fields = changedFields(before.get(id), row);
    if (fields) rows[id] = fields;
  }
  for (const id of before.keys()) {
    if (!after.has(id)) rows[id] = null;
  }
  return Object.keys(rows).length ? rows : undefined;
};

/** Copy changed rows while sharing unchanged values with earlier replay frames. */
const apply = <T extends object>(before: Map<string, T>, delta: Rows<T> = {}) => {
  for (const [id, fields] of Object.entries(delta)) {
    if (fields === null) before.delete(id);
    else {
      const row = { ...before.get(id), ...fields.set } as T;
      for (const key of fields.unset ?? []) delete row[key];
      before.set(id, row);
    }
  }
  return before;
};

/** Record exact public state changes while combat is already processing in memory. */
export const createBattleReplayRecorder = (battle: CompleteBattle) => {
  // Lobby writes also change updatedAt; only the recorded capture time is a baseline.
  let previous = captureBattleReplay(battle, battle.extraState.replayCapturedAt);
  let previousVersion = battle.extraState.replayVersion ?? -1;
  let last:
    | {
        record: Extract<BattleReplayRecord, { kind: "step" }>;
        before: ReturnedBattle;
        capturedAt: number;
      }
    | undefined;
  const delta = (before: ReturnedBattle, next: ReturnedBattle) => ({
    fields: changedFields(
      { round: before.round, activeUserId: before.activeUserId },
      { round: next.round, activeUserId: next.activeUserId },
    )?.set,
    gear: changes(
      new Map(Object.entries(before.extraState.preBattleGearModifiers ?? {})),
      new Map(Object.entries(next.extraState.preBattleGearModifiers ?? {})),
    ),
    villages: changes(
      new Map(Object.entries(before.extraState.villages)),
      new Map(Object.entries(next.extraState.villages)),
    ),
    clans: changes(
      new Map(Object.entries(before.extraState.clans)),
      new Map(Object.entries(next.extraState.clans)),
    ),
    users: changes(
      new Map(before.usersState.map((row) => [row.userId, row])),
      new Map(next.usersState.map((row) => [row.userId, row])),
    ),
    effects: changes(
      new Map(before.usersEffects.map((row) => [row.id, row])),
      new Map(next.usersEffects.map((row) => [row.id, row])),
    ),
    ground: changes(
      new Map(before.groundEffects.map((row) => [row.id, row])),
      new Map(next.groundEffects.map((row) => [row.id, row])),
    ),
  });
  return {
    record: (
      state: CompleteBattle,
      version = previousVersion + 1,
      action?: BattleReplayAction,
      lines?: ActionEffect[],
    ): BattleReplayRecord => {
      const capturedAt = Date.now();
      const next = captureBattleReplay(state, capturedAt);
      // A capped health pool cannot recover overkill or separate simultaneous hits.
      // Keep only whole points for fighters visible on both sides of the action.
      const hits =
        action && lines
          ? loggedHealth(lines).flatMap(({ userId, amount }) => {
              const points = Math.round(amount);
              const visible = (user: ReturnedUserState) =>
                user.userId === userId && !user.hidden;
              return points &&
                previous.usersState.some(visible) &&
                next.usersState.some(visible)
                ? [{ userId, amount: points }]
                : [];
            })
          : [];
      const record: Extract<BattleReplayRecord, { kind: "step" }> = {
        format: 2,
        kind: "step",
        previousVersion,
        ...(action ? { action } : {}),
        ...(hits.length ? { hits } : {}),
        ...delta(previous, next),
      };
      last = { record, before: previous, capturedAt };
      previous = next;
      previousVersion = version;
      state.extraState.replayVersion = version;
      state.extraState.replayCapturedAt = capturedAt;
      return record;
    },
    /** Include wave arrivals, visual expiry and settlement performed after the final action. */
    finish: (state: CompleteBattle, complete: boolean) => {
      if (last)
        // The battle CAS already saved this action's capture time before settlement.
        Object.assign(
          last.record,
          delta(last.before, captureBattleReplay(state, last.capturedAt)),
          { complete: complete || undefined },
        );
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
  if (start?.format !== 2 || start.kind !== "start") return null;
  let state = start.state;
  const frames = [state];
  let previousVersion = ordered[0]!.battleVersion;
  for (const entry of ordered.slice(1)) {
    const delta = entry.replay;
    // Never invent state across missing records or a recording format we cannot read.
    if (
      delta?.format !== 2 ||
      delta.kind !== "step" ||
      delta.previousVersion !== previousVersion
    )
      return null;
    previousVersion = entry.battleVersion;
    state = {
      ...state,
      version: entry.battleVersion + 1,
      ...delta.fields,
      extraState:
        delta.gear || delta.villages || delta.clans
          ? {
              ...state.extraState,
              preBattleGearModifiers: delta.gear
                ? Object.fromEntries(
                    apply(
                      new Map(
                        Object.entries(state.extraState.preBattleGearModifiers ?? {}),
                      ),
                      delta.gear,
                    ),
                  )
                : state.extraState.preBattleGearModifiers,
              villages: delta.villages
                ? Object.fromEntries(
                    apply(
                      new Map(Object.entries(state.extraState.villages)),
                      delta.villages,
                    ),
                  )
                : state.extraState.villages,
              clans: delta.clans
                ? Object.fromEntries(
                    apply(new Map(Object.entries(state.extraState.clans)), delta.clans),
                  )
                : state.extraState.clans,
            }
          : state.extraState,
      usersState: delta.users
        ? [
            ...apply(
              new Map(state.usersState.map((row) => [row.userId, row])),
              delta.users,
            ).values(),
          ]
        : state.usersState,
      usersEffects: delta.effects
        ? [
            ...apply(
              new Map(state.usersEffects.map((row) => [row.id, row])),
              delta.effects,
            ).values(),
          ]
        : state.usersEffects,
      groundEffects: delta.ground
        ? [
            ...apply(
              new Map(state.groundEffects.map((row) => [row.id, row])),
              delta.ground,
            ).values(),
          ]
        : state.groundEffects,
    };
    frames.push(state);
  }
  return frames;
};
