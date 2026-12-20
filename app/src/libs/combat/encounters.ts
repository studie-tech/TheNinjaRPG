import { nanoid } from "nanoid";
import { occupiesCombatTile, planCombatPlacements } from "@/libs/combat/footprint";
import { protectionOutcome, stillInBattle } from "@/libs/combat/inBattle";
import { getBattleSpawnLocations } from "@/libs/combat/participants";
import { applyEnemySkillEffectsToTargets } from "@/libs/combat/skillEffects";
import type {
  BattleUserState,
  CompleteBattle,
  ExtraState,
  UserEffect,
} from "@/libs/combat/types";
import { applyPoolAdjustmentsToBase, mergeExtraState } from "@/libs/combat/util";
import type { BossArrival, EncounterWave } from "@/validators/coop";

/**
 * Advance battle state in place once the preceding enemies and authored round delay are done.
 * Spawn only preloaded combatants and effects; return whether a wave was consumed, without I/O.
 */
export const advanceEncounterWave = (battle: CompleteBattle, ended = false) => {
  const state = battle.extraState.encounter;
  const next = state?.pendingWaves[0];
  if (!state || !next || ended || protectionOutcome(battle)) return false;
  if (battle.usersState.some((u) => u.direction === "right" && stillInBattle(u)))
    return false;
  if (battle.round < state.waveStartedRound + next.delayRounds) return false;
  // Defeated enemies remain as effect sources until the floor settles.
  const occupied = battle.usersState.filter((u) => stillInBattle(u));
  // A transforming enemy leaves no remains: its next form takes over its tile.
  const fallen = next.arrival
    ? battle.usersState.find(
        (u) => u.direction === "right" && !u.isSummon && !u.leftBattle,
      )
    : undefined;
  const locations = getBattleSpawnLocations(
    battle.width,
    battle.height,
    "right",
  ).filter((p) => !occupied.some((u) => u.longitude === p.x && u.latitude === p.y));
  // Moving teammates may occupy the enemy spawn zone; use other unoccupied cells as needed.
  for (let x = 0; x < battle.width; x++)
    for (let y = 0; y < battle.height; y++) {
      if (
        !occupied.some((u) => u.longitude === x && u.latitude === y) &&
        !locations.some((p) => p.x === x && p.y === y)
      )
        locations.push({ x, y });
    }
  if (
    fallen &&
    !occupied.some(
      (u) => u.longitude === fallen.longitude && u.latitude === fallen.latitude,
    )
  )
    locations.unshift({ x: fallen.longitude, y: fallen.latitude });
  const arrivals = next.users.filter((u) => !u.isSummonTemplate);
  const placements = planCombatPlacements(
    arrivals,
    arrivals.map(() => locations),
    occupied,
    battle,
  );
  // Teammates may fill the next form's footprint. Keep the pending wave intact and
  // let their turns continue until enough space opens instead of trapping the battle.
  if (!placements) return false;
  arrivals.forEach((u, index) => {
    const p = placements[index];
    if (!p) return;
    u.longitude = p.x;
    u.latitude = p.y;
    // A survival round must include the new attackers, even when alignment
    // advanced the round before spawning this wave. The marker tracks completed turns.
    u.round = battle.extraState.protection?.survivalRounds
      ? battle.round - 1
      : battle.round;
    u.updatedAt = new Date();
    battle.groundEffects = battle.groundEffects.filter(
      (e) => e.type !== "barrier" || !occupiesCombatTile(u, e.longitude, e.latitude),
    );
  });
  const existingUsers = battle.usersState;
  battle.usersEffects = [...battle.usersEffects, ...next.effects];
  // Turn scheduling walks usersState in descending initiative order.
  battle.usersState = [...existingUsers, ...next.users].sort(
    (a, b) => b.initiative - a.initiative,
  );
  // Apply opposing participants' battle-start enemy skills to newly arriving wave enemies.
  applyEnemySkillEffectsToTargets({
    creators: existingUsers,
    targets: arrivals,
    enemySkills: battle.extraState.enemySkills,
    usersState: battle.usersState,
    usersEffects: battle.usersEffects,
    groundEffects: battle.groundEffects,
    round: battle.round,
  });
  arrivals.forEach((u) => {
    applyPoolAdjustmentsToBase(u, battle.usersEffects);
  });
  // Apply arriving wave enemies' enemy skills to opposing existing participants.
  const effectsBeforeArrivalCreators = battle.usersEffects.length;
  applyEnemySkillEffectsToTargets({
    creators: arrivals,
    targets: existingUsers,
    enemySkills: battle.extraState.enemySkills,
    usersState: battle.usersState,
    usersEffects: battle.usersEffects,
    groundEffects: battle.groundEffects,
    round: battle.round,
  });
  if (battle.usersEffects.length > effectsBeforeArrivalCreators) {
    existingUsers.forEach((u) => {
      applyPoolAdjustmentsToBase(u, battle.usersEffects);
    });
  }
  state.pendingWaves.shift();
  state.wave += 1;
  state.waveStartedRound = battle.round;
  const [form] = arrivals;
  if (fallen && form && next.arrival) {
    fallen.leftBattle = true;
    form.transformation = {
      ...next.arrival,
      id: nanoid(),
      fromUserId: fallen.userId,
    };
  }
  return true;
};

/** Preloaded combatants are private; clients receive only the current wave number. */
export type EncounterWaveState = {
  wave: number;
  waveStartedRound: number;
  pendingWaves: {
    users: BattleUserState[];
    effects: UserEffect[];
    delayRounds: number;
    arrival?: BossArrival;
  }[];
};

/**
 * Prepare future waves during initiation and merge their lookup data into the opening state.
 * Start independent summon reads together and merge the results in authored order.
 * Protection waves contribute to a shared summon source set. Other encounters keep all sources.
 * Combat actions later consume these snapshots without fetching enemies or their content.
 */
export const prepareEncounterWaves = async (
  waves: EncounterWave[],
  opening: PreparedEncounterWave,
  prepare: (wave: EncounterWave) => Promise<PreparedEncounterWave>,
  summonSourceIds?: ReadonlySet<string>,
): Promise<EncounterWaveState> => {
  const preparedWaves = await Promise.all(
    waves.slice(1).map(async (wave) => ({ wave, prepared: await prepare(wave) })),
  );

  // Later waves can summon earlier fighters. Capture sources before marking
  // transformations or adjusting pools so the copies retain their base state.
  captureEncounterSummonTemplates(
    opening.usersState,
    opening.userEffects,
    summonSourceIds,
  );
  const pendingWaves: EncounterWaveState["pendingWaves"] = [];
  let standing = opening.usersState;
  for (const { wave, prepared } of preparedWaves) {
    if (wave.arrival) {
      for (const user of standing)
        if (user.isAi && !user.isSummon && user.direction === "right")
          user.risesAgain = true;
    }
    standing = prepared.usersState;
    captureEncounterSummonTemplates(standing, prepared.userEffects, summonSourceIds);
    mergeExtraState(opening.extraState, prepared.extraState);
    // Gear modifiers belong to each combatant, outside the static catalog merge.
    opening.extraState.preBattleGearModifiers ??= {};
    Object.assign(
      opening.extraState.preBattleGearModifiers,
      prepared.extraState.preBattleGearModifiers,
    );
    standing.forEach((user) => {
      applyPoolAdjustmentsToBase(user, prepared.userEffects);
    });
    pendingWaves.push({
      users: prepared.usersState,
      effects: prepared.userEffects,
      delayRounds: wave.delayRounds,
      ...(wave.arrival ? { arrival: wave.arrival } : {}),
    });
  }
  return { wave: 1, waveStartedRound: 0, pendingWaves };
};

/** Keep pristine summon sources from every wave, before their pool adjustments. */
export const captureEncounterSummonTemplates = (
  usersState: BattleUserState[],
  userEffects: UserEffect[],
  summonSourceIds?: ReadonlySet<string>,
) => {
  if (summonSourceIds?.size === 0) return;
  // Summons use the first template per controller after a stable descending
  // initiative sort. Keep that source per wave before cloning users and effects.
  const sources = new Map<string, BattleUserState>();
  for (const user of usersState) {
    if (!user.isAi || user.isSummon) continue;
    if (summonSourceIds && !summonSourceIds.has(user.controllerId)) continue;
    const current = sources.get(user.controllerId);
    if (!current || user.initiative > current.initiative)
      sources.set(user.controllerId, user);
  }
  for (const source of sources.values()) {
    const template = {
      ...structuredClone(source),
      userId: nanoid(),
      isSummon: true,
      isSummonTemplate: true,
      curHealth: 0,
    };
    usersState.push(template);
    userEffects.push(
      ...userEffects
        .filter((e) => e.targetId === source.userId)
        .map((e) => ({
          ...structuredClone(e),
          id: nanoid(),
          targetId: template.userId,
          creatorId: e.creatorId === source.userId ? template.userId : e.creatorId,
        })),
    );
  }
};

/** Processed wave snapshot; preparation mutates its arrays to retain pristine summon templates. */
type PreparedEncounterWave = {
  usersState: BattleUserState[];
  userEffects: UserEffect[];
  extraState: ExtraState;
};
