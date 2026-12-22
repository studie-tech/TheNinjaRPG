import { DIFFUSE_MAX_PERCENTAGE } from "@/drizzle/constants";
import { creditDamageEnmity } from "./aggro";
import { applyFinalStandDamage, getPower } from "./tags";
import type { ActionEffect, BattleUserState, Consequence, UserEffect } from "./types";
import { creditDamageDealt, resolveDamageCreditUser } from "./util";

export type DiffusePacket = {
  targetId: string;
  attackerId: string;
  damage: number;
  /** Count this damage toward lethality while keeping the entire packet immediate. */
  bypassDiffuse?: boolean;
  reduction?: Consequence["damageReduction"];
  creditDamage: boolean;
  creditEnmity: boolean;
  creditConsume: boolean;
  creditSiphon: boolean;
  applyRemaining: (fraction: number) => void;
};

/** Split normally mitigated damage only when the hit is nonlethal before shields. */
export const deferDiffuseDamage = (
  packets: DiffusePacket[],
  effects: UserEffect[],
  users: BattleUserState[],
  round: number,
  messages: ActionEffect[],
) => {
  const incoming = new Map<string, number>();
  for (const packet of packets) {
    incoming.set(packet.targetId, (incoming.get(packet.targetId) ?? 0) + packet.damage);
  }
  for (const target of users) {
    const total = incoming.get(target.userId) ?? 0;
    if (total <= 0) continue;
    const eligible = packets.filter(
      (packet) =>
        packet.targetId === target.userId && packet.damage > 0 && !packet.bypassDiffuse,
    );
    if (!eligible.length) continue;
    // Overlapping Diffuse effects use the strongest percentage, never an additive 100% deferral.
    const effect = effects
      .filter((e) => e.type === "diffuse" && e.targetId === target.userId)
      .sort(
        (a, b) => getPower(b).power - getPower(a).power || a.id.localeCompare(b.id),
      )[0];
    if (effect?.type !== "diffuse") continue;
    if (total >= target.curHealth) {
      // Shields and absorption cannot make a lethal hit eligible for deferral.
      messages.push({
        txt: `${target.username}'s diffuse can't defer this hit (lethal after damage reduction, before shields)`,
        color: "blue",
        types: ["diffuse"],
      });
      continue;
    }
    const fraction =
      Math.min(DIFFUSE_MAX_PERCENTAGE, Math.max(0, getPower(effect).power)) / 100;
    if (fraction <= 0) continue;
    target.diffuseDamage ??= [];
    const debts = target.diffuseDamage;
    let deferred = 0;
    for (const packet of eligible) {
      const attacker = users.find((u) => u.userId === packet.attackerId);
      const attackerId = attacker
        ? resolveDamageCreditUser(users, attacker).userId
        : packet.attackerId;
      const enmityUserId = packet.creditEnmity ? packet.attackerId : undefined;
      const damage = packet.damage * fraction;
      deferred += damage;
      const existing = debts.find(
        (debt) =>
          debt.attackerId === attackerId &&
          debt.enmityUserId === enmityUserId &&
          debt.sourceUserId === packet.attackerId &&
          debt.remainingTurns === effect.delayRounds &&
          debt.lastAppliedRound === round &&
          debt.creditDamage === packet.creditDamage &&
          (debt.creditConsume ?? true) === packet.creditConsume &&
          (debt.creditSiphon ?? true) === packet.creditSiphon &&
          JSON.stringify(debt.reduction) === JSON.stringify(packet.reduction),
      );
      if (existing) existing.remainingDamage += damage;
      else
        debts.push({
          attackerId,
          enmityUserId,
          sourceUserId: packet.attackerId,
          reduction: packet.reduction,
          remainingDamage: damage,
          remainingTurns: effect.delayRounds,
          lastAppliedRound: round,
          creditDamage: packet.creditDamage,
          ...(packet.creditConsume ? {} : { creditConsume: false }),
          ...(packet.creditSiphon ? {} : { creditSiphon: false }),
        });
      packet.applyRemaining(1 - fraction);
    }
    messages.push({
      txt: `${target.username} diffuses ${deferred.toFixed(2)} damage over ${effect.delayRounds} turns`,
      color: "blue",
      types: ["diffuse"],
    });
  }
};

/** Debt ticks once per target round with current incoming reduction and Final Stand. */
export const repayDiffuseDamage = (
  users: BattleUserState[],
  effects: UserEffect[],
  actorId: string,
  round: number,
  messages: ActionEffect[],
  reduceDamage: (debt: NonNullable<BattleUserState["diffuseDamage"]>[number]) => number,
  onDamage?: (
    attackerId: string,
    targetId: string,
    damage: number,
    healthLost: number,
    creditUserId: string,
    creditConsume: boolean,
    creditSiphon: boolean,
  ) => void,
) => {
  const target = users.find((u) => u.userId === actorId);
  if (!target?.diffuseDamage?.length || target.curHealth <= 0) return;
  const enmityByDebt = new Map<string, { user: BattleUserState; healthLost: number }>();
  let totalDamage: number | undefined;
  for (const debt of target.diffuseDamage) {
    if (debt.lastAppliedRound >= round || debt.remainingTurns <= 0) continue;
    // Reduction recipes share generation only when ownership and repayment timing match.
    const enmityKey = JSON.stringify([
      debt.attackerId,
      debt.enmityUserId,
      debt.sourceUserId,
      debt.remainingTurns,
      debt.lastAppliedRound,
      debt.creditDamage,
    ]);
    const repayment = debt.remainingDamage / debt.remainingTurns;
    debt.remainingDamage -= repayment;
    debt.remainingTurns -= 1;
    debt.lastAppliedRound = round;
    const damage = applyFinalStandDamage(
      effects,
      target,
      repayment * reduceDamage(debt),
      messages,
    );
    const healthLost = Math.min(target.curHealth, damage);
    target.curHealth = Math.max(0, target.curHealth - damage);
    const attacker = users.find((u) => u.userId === debt.attackerId);
    if (attacker && debt.creditDamage) creditDamageDealt(attacker, target, damage);
    const enmityUser = users.find((u) => u.userId === debt.enmityUserId);
    if (enmityUser && healthLost > 0) {
      const previous = enmityByDebt.get(enmityKey);
      enmityByDebt.set(enmityKey, {
        user: enmityUser,
        healthLost: (previous?.healthLost ?? 0) + healthLost,
      });
    }
    onDamage?.(
      debt.sourceUserId,
      target.userId,
      damage,
      healthLost,
      debt.attackerId,
      debt.creditConsume ?? true,
      debt.creditSiphon ?? true,
    );
    totalDamage = (totalDamage ?? 0) + damage;
  }
  // Debts retain their individual credit and mitigation; the log reports one target total.
  if (totalDamage !== undefined) {
    messages.push({
      txt: `${target.username} takes ${totalDamage.toFixed(2)} diffuse damage`,
      color: "red",
      types: ["diffuse"],
      hp: { userId: target.userId, amount: -totalDamage },
    });
  }
  for (const { user, healthLost } of enmityByDebt.values()) {
    creditDamageEnmity(user, target, healthLost, effects);
  }
  target.diffuseDamage = target.diffuseDamage.filter((debt) => debt.remainingTurns > 0);
};
