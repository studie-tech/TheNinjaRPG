import { getDefaultBasicActions } from "@/libs/combat/actions";
import type { DmgConfig } from "@/libs/combat/constants";
import { addQuestStartingEffects } from "@/libs/combat/questEffects";
import { getBasicStrikeDamage } from "@/libs/combat/tutorialFirstFight";
import type { BattleUserState, ExtraState, UserEffect } from "@/libs/combat/types";
import { ActionEndTurn, getBackupRules } from "@/validators/ai";
import { DecreaseDamageTakenTag } from "@/validators/combat";
import type { CombatLesson, QuestTrackerType } from "@/validators/objectives";

/** Practice uses the normal action engine with a fixed pair of fighters and no inherited passives. */
export function prepareCombatLesson(
  lesson: CombatLesson,
  player: BattleUserState,
  opponent: BattleUserState,
  extraState: ExtraState,
  effects: UserEffect[],
  config: DmgConfig,
) {
  extraState.combatLesson = lesson;
  extraState.preBattleGearModifiers = {};
  effects.length = 0;
  for (const actor of [player, opponent]) {
    actor.rank = "GENIN";
    actor.level = 10;
    actor.offence = actor.defence = 100;
    actor.strength = actor.intelligence = actor.speed = actor.willpower = 100;
    actor.highestGenerals = ["strength"];
    actor.baseStatsForModifiers = undefined;
    actor._prevHealthAdj = actor._prevChakraAdj = actor._prevStaminaAdj = 0;
    actor.ninjutsuMastery = actor.taijutsuMastery = actor.genjutsuMastery = 0;
    actor.bukijutsuMastery = actor.bloodlineMastery = actor.sageMastery = 0;
    actor.maxHealth = actor.curHealth = 100;
    actor.maxStamina = actor.curStamina = 100;
    actor.maxChakra = actor.curChakra = 100;
    actor.actionPoints = 100;
    actor.jutsus = [];
    actor.items = [];
    actor.activeSkillIds = [];
    actor.enemySkillIds = [];
    actor.bloodlineId = null;
    actor.sageModeId = null;
    actor.sageModeActivated = false;
    actor.keystoneItemId = null;
    actor.keystoneName = null;
    actor.basicAttackJutsuId = null;
    actor.hasBasicAttackReplacement = false;
    actor.battleFootprintRadius = 0;
    actor.isAutoCombat = false;
    actor.hidden = false;
    actor.latitude = 2;
    actor.basicActions = Object.values(getDefaultBasicActions(actor)).map(({ id }) => ({
      id,
      lastUsedRound: -10,
    }));
  }
  player.initiative = 2;
  opponent.initiative = 1;
  player.longitude = 2;
  opponent.longitude = lesson === "Tinman" ? 3 : 4;
  opponent.username = lesson === "Tinman" ? "Tinman" : "Sparring partner";
  opponent.aiProfileId = "academy";
  extraState.aiProfiles.academy = {
    id: "academy",
    userId: opponent.controllerId,
    jutsuLoadoutId: null,
    includeDefaultRules: false,
    rules: [...getBackupRules(), { conditions: [], action: ActionEndTurn.parse({}) }],
  };
  // Size the lesson in strikes, even when the server's damage settings change.
  const strike = Math.max(
    1,
    getBasicStrikeDamage({
      player,
      target: opponent,
      usersEffects: effects,
      preBattleGearModifiers: {},
      config,
    }),
  );
  player.curHealth = player.maxHealth = Math.ceil(strike * 8);
  opponent.curHealth = opponent.maxHealth = Math.ceil(strike * 1.5);
  if (lesson === "Tinman") {
    addQuestStartingEffects(
      opponent,
      effects,
      [
        DecreaseDamageTakenTag.parse({
          power: 95,
          rounds: 20,
          calculation: "percentage",
        }),
      ],
      "academy-defense",
    );
  }
}

/** Only the originating goal can change. Abandoning a lesson leaves it ready for manual retry. */
export function settleCombatLesson(state: ExtraState, userId: string, won: boolean) {
  const source = state.questBattleSource;
  const trackers: QuestTrackerType[] | undefined = state.questData?.[userId];
  const tracker = trackers?.find((entry) => entry.id === source?.questId);
  const goal = tracker?.goals.find((entry) => entry.id === source?.objectiveId);
  if (!state.combatLesson || !source || !goal || goal.done || tracker?.party) return;
  goal.done = won;
  goal.recentlyDied = !won;
  return trackers;
}
