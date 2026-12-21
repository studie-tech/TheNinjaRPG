import { IMG_URL_ASSISTANT } from "@/drizzle/constants";
import { LEMU_APPEARANCE } from "@/libs/characterSprites/lemu";
import { getDefaultBasicActions } from "@/libs/combat/actions";
import type { DmgConfig } from "@/libs/combat/constants";
import { addQuestStartingEffects } from "@/libs/combat/questEffects";
import { getBasicStrikeDamage } from "@/libs/combat/tutorialFirstFight";
import type { BattleUserState, ExtraState, UserEffect } from "@/libs/combat/types";
import { ActionEndTurn, getBackupRules } from "@/validators/ai";
import type { CombatLesson, QuestTrackerType } from "@/validators/objectives";
import { curriculum } from "./curriculum";
import { LESSON_CHAKRA_COST, lessonTag as tag } from "./lessonActions";

/** Practice uses the normal action engine with a fixed pair of fighters and no inherited passives. */
export function prepareCombatLesson(
  lesson: CombatLesson,
  player: BattleUserState,
  opponent: BattleUserState,
  extraState: ExtraState,
  effects: UserEffect[],
  config: DmgConfig,
  replay = false,
) {
  extraState.combatLesson = lesson;
  extraState.preBattleGearModifiers = {};
  effects.length = 0;
  // The practice loadout has no equipment, even before the first move.
  if (
    player.spriteBaseAppearance &&
    !player.isMasked &&
    player.username !== "ANBU Member"
  )
    player.spriteAppearance = player.spriteBaseAppearance;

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
    actor.spriteEquipment = undefined;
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
    actor.latitude = lesson === "Recovery" ? 3 : 2;
    actor.basicActions = Object.values(getDefaultBasicActions(actor)).map(({ id }) => ({
      id,
      lastUsedRound: -10,
    }));
  }
  player.initiative = 2;
  const plan = curriculum[lesson];
  opponent.initiative = plan.second ? 3 : 1;
  player.longitude = 2;
  // Replays of the named counter puzzles add a positioning cost. A failed quest
  // attempt always restarts with the same spacing and full practice loadout.
  const approach = replay && plan.replayApproach;
  opponent.longitude = player.longitude + (approach ? 2 : (plan.distance ?? 1));
  opponent.username = "Lemu";
  opponent.avatar = opponent.avatarLight = IMG_URL_ASSISTANT;
  opponent.spriteAppearance = LEMU_APPEARANCE;
  opponent.spriteAnimations = {};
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
  player.maxHealth = Math.ceil(strike * 8);
  player.curHealth = plan.startingHealthInHits
    ? Math.ceil(strike * plan.startingHealthInHits)
    : player.maxHealth;
  if (lesson === "Supplies") player.curChakra = LESSON_CHAKRA_COST;
  opponent.curHealth = opponent.maxHealth = Math.ceil(
    strike *
      (lesson === "Tinman"
        ? 0.85
        : lesson === "Offense"
          ? 1.25
          : plan.knockout
            ? 1.5
            : 10),
  );
  const rival = (...tags: Parameters<typeof addQuestStartingEffects>[2]) =>
    addQuestStartingEffects(opponent, effects, tags, "academy-rival");
  const student = (...tags: Parameters<typeof addQuestStartingEffects>[2]) =>
    addQuestStartingEffects(player, effects, tags, "academy-training");
  if (["Tinman", "Removal", "Sequence", "Pierce"].includes(lesson))
    rival(tag("decreasedamagetaken", 95, 10));
  if (lesson === "Removal" || lesson === "Purify")
    student(tag("decreasedamagegiven", 90, 5));
  if (lesson === "Defense") rival(tag("increasedamagegiven", 950, 3));
  if (lesson === "Layering") student(tag("increasedamagegiven", 50));
  if (lesson === "Interruption" || lesson === "Prevention")
    rival(tag("stunprevent", 100, lesson === "Interruption" ? 1 : 4));
  if (lesson === "Dauntless") rival(tag("reflect", 100), tag("absorb", 75));
  if (lesson === "Patience") rival(tag("reflect", 200));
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
