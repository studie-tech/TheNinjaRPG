import { createHash, createHmac } from "node:crypto";
import { gzipSync } from "node:zlib";
import * as Sentry from "@sentry/nextjs";
import { PvpBattleTypes } from "@/drizzle/constants";
import type { Battle } from "@/drizzle/schema";
import { availableUserActions } from "@/libs/combat/actions";
import type { BattleEffect } from "@/libs/combat/types";
import { saveArchiveOpening } from "@/queries/pvpArchive";
import type { DrizzleClient } from "@/server/db";
import { HOUR_S, secondsFromDate } from "@/utils/time";

export const archiveSecret = () => {
  const key = process.env.PVP_ARCHIVE_SECRET;
  return process.env.UPLOADTHING_TOKEN && key && key.length >= 32 ? key : undefined;
};

export const fingerprint = (content: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(content ?? null))
    .digest("hex")
    .slice(0, 24);
export const pseudonym = (secret: string, id: string) =>
  createHmac("sha256", secret).update(id).digest("hex").slice(0, 32);

const tag = (e: BattleEffect) => ({
  type: e.type,
  source: e.fromType,
  power: "power" in e ? e.power : undefined,
  rounds: "rounds" in e ? e.rounds : undefined,
});

/** Allowlist mechanical attributes only. Never serialize a user row or catalog text. */
export const captureOpening = (battle: Battle, secret: string) => {
  const players = battle.usersState.filter(
    (u) => !u.isAi && !u.isSummon && !u.isSummonTemplate,
  );
  if (
    players.length < 2 ||
    !PvpBattleTypes.includes(battle.battleType) ||
    battle.battleType === "KAGE_AI"
  )
    return null;
  const { extraState: state } = battle;
  const key = (id: string) => pseudonym(secret, id);
  const versions: Record<string, string> = {};
  // The action resolver maintains injected cooldown rows. Resolve on an isolated copy.
  const copy = structuredClone(battle);
  return {
    schema: 1,
    battle: key(battle.id),
    mode: battle.battleType,
    startedAt: battle.createdAt,
    config: fingerprint(state.dmgConfig),
    versions,
    players: players.map((u) => {
      const bloodline = u.bloodlineId;
      if (bloodline) versions[bloodline] = fingerprint(state.bloodlines[bloodline]);
      return {
        id: key(u.userId),
        first: battle.activeUserId === u.userId,
        aggressor: u.isAggressor,
        level: u.level,
        rank: u.rank,
        original: state.balanceParticipants?.[u.userId],
        initiative: u.initiative,
        offence: u.offence,
        defence: u.defence,
        strength: u.strength,
        speed: u.speed,
        intelligence: u.intelligence,
        willpower: u.willpower,
        ninjutsu: u.ninjutsuMastery,
        genjutsu: u.genjutsuMastery,
        taijutsu: u.taijutsuMastery,
        bukijutsu: u.bukijutsuMastery,
        bloodlineMastery: u.bloodlineMastery,
        sageMastery: u.sageMastery,
        hp: u.curHealth,
        maxHp: u.maxHealth,
        cp: u.curChakra,
        maxCp: u.maxChakra,
        sp: u.curStamina,
        maxSp: u.maxStamina,
        bloodline,
        bloodrights: u.bloodright?.map(({ optionId, cost }) => ({ optionId, cost })),
        skills: u.activeSkillIds,
        gear: state.preBattleGearModifiers?.[u.userId],
        keystone: u.keystoneItemId,
        modifiers: battle.usersEffects.filter((e) => e.targetId === u.userId).map(tag),
        jutsu: u.jutsus
          .filter((j) => j.equipped || j.origin === "bloodline")
          .map((j) => {
            versions[j.jutsuId] = fingerprint(state.jutsus[j.jutsuId]);
            return {
              id: j.jutsuId,
              level: j.level,
              origin: j.origin,
              equipped: j.equipped,
            };
          }),
        items: u.items
          .filter((i) => i.equipped !== "NONE")
          .map((i) => {
            versions[i.itemId] = fingerprint(state.items[i.itemId]);
            return {
              id: i.itemId,
              level: i.level,
              slot: i.equipped,
              quantity: i.quantity,
              durability: i.durability,
              variant: i.activeVariantId,
              imbues: i.imbuementEffects?.map(tag),
              fortification: Object.values(i.fortification ?? {}).map(
                ({ type, level }) => ({ type, level }),
              ),
            };
          }),
        actions: availableUserActions(copy, u.userId, true, true).map((a) => a.id),
      };
    }),
  };
};
export type Opening = NonNullable<ReturnType<typeof captureOpening>>;

/** Analytics failures must never fail an admission or an already committed lobby change. */
export const recordOpening = async (
  client: DrizzleClient,
  battle: Battle,
  version: number,
) => {
  const secret = archiveSecret();
  if (!secret) return;
  try {
    const opening = captureOpening(battle, secret);
    if (!opening) return;
    const snapshot = gzipSync(JSON.stringify(opening));
    if (snapshot.length > 128 * 1024) throw new Error("Oversized battle");
    await saveArchiveOpening(client, {
      battleId: battle.id,
      version,
      snapshot,
      createdAt: battle.createdAt,
      dueAt: secondsFromDate(HOUR_S, battle.createdAt),
    });
  } catch {
    Sentry.captureMessage("PvP archive opening unavailable", "error");
  }
};
