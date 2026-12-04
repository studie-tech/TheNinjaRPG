import { GROUND_EFFECT_TAG_TYPES } from "@/libs/combat/constants";
import { stillInBattle } from "@/libs/combat/inBattle";
import { checkFriendlyFire } from "@/libs/combat/process";
import { isClone } from "@/libs/combat/summon";
import { realizePassiveEffect, realizeTag } from "@/libs/combat/tags";
import type {
  BattleUserState,
  ExtraState,
  GroundEffect,
  UserEffect,
} from "@/libs/combat/types";
import { isEffectActive } from "@/libs/combat/util";

/** AI combatants marked immune ignore enemy-targeted Skill Tree effects. */
export const isImmuneToSkillTree = (
  target: Pick<BattleUserState, "isAi" | "isSkillTreeImmune">,
) => Boolean(target.isAi && target.isSkillTreeImmune);

/** Whether `skillId` already has an active Skill Tree effect on `target`. */
export const hasActiveEnemySkillOnTarget = (
  skillId: string,
  target: Pick<BattleUserState, "userId" | "longitude" | "latitude">,
  usersEffects: UserEffect[],
  groundEffects: GroundEffect[],
) =>
  usersEffects.some(
    (e) =>
      e.fromType === "skill" &&
      e.actionId === skillId &&
      e.targetId === target.userId &&
      (e.isNew || isEffectActive(e)),
  ) ||
  groundEffects.some(
    (e) =>
      e.fromType === "skill" &&
      e.actionId === skillId &&
      e.longitude === target.longitude &&
      e.latitude === target.latitude &&
      (e.isNew || isEffectActive(e)),
  );

/**
 * Apply opposing participants' enemy-targeted Skill Tree passives once per
 * `(targetId, skillId)` pair, skipping immune AIs. Creators are ordered by
 * level descending (then userId) so multi-combat deduplication is deterministic.
 */
export const applyEnemySkillEffectsToTargets = (props: {
  creators: BattleUserState[];
  targets: BattleUserState[];
  enemySkills: ExtraState["enemySkills"];
  usersState: BattleUserState[];
  usersEffects: UserEffect[];
  groundEffects: GroundEffect[];
  round?: number;
}) => {
  const {
    creators,
    targets,
    enemySkills,
    usersState,
    usersEffects,
    groundEffects,
    round = 0,
  } = props;
  if (!enemySkills || Object.keys(enemySkills).length === 0) return;

  const orderedCreators = creators
    .filter(
      (u) =>
        !u.isSummonTemplate && stillInBattle(u) && (u.enemySkillIds?.length ?? 0) > 0,
    )
    .sort((a, b) => b.level - a.level || a.userId.localeCompare(b.userId));
  if (orderedCreators.length === 0) return;

  for (const target of targets) {
    if (target.isSummonTemplate || !stillInBattle(target)) continue;
    if (isImmuneToSkillTree(target)) continue;

    for (const creator of orderedCreators) {
      if (creator.direction === target.direction) continue;
      for (const skillId of creator.enemySkillIds ?? []) {
        const tags = enemySkills[skillId];
        if (!tags || tags.length === 0) continue;
        if (hasActiveEnemySkillOnTarget(skillId, target, usersEffects, groundEffects)) {
          continue;
        }
        for (const tag of tags) {
          // Passives have no empty-ground movement destination; clones cannot clone again.
          if (tag.type === "move" || (tag.type === "clone" && isClone(creator)))
            continue;
          if (GROUND_EFFECT_TAG_TYPES.has(tag.type)) {
            const realized = realizeTag({
              tag: structuredClone(tag) as GroundEffect,
              user: creator,
              actionId: skillId,
              level: creator.level,
              round: Math.max(1, round),
            });
            realized.fromType = "skill";
            realized.longitude = target.longitude;
            realized.latitude = target.latitude;
            if (checkFriendlyFire(realized, target, usersState)) {
              groundEffects.push(realized);
            }
          } else {
            const realized = realizePassiveEffect({
              tag: structuredClone(tag) as UserEffect,
              user: creator,
              actionId: skillId,
              level: creator.level,
              targetId: target.userId,
              fromType: "skill",
            });
            if (checkFriendlyFire(realized, target, usersState)) {
              usersEffects.push(realized);
            }
          }
        }
      }
    }
  }
};
