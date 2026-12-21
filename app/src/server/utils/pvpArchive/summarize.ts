import { gunzipSync } from "node:zlib";
import type { pvpArchiveOpening } from "@/drizzle/schema";
import { type archiveHistory, archiveSteps } from "@/queries/pvpArchive";
import type { DrizzleClient } from "@/server/db";
import { HOUR_S, secondsFromDate } from "@/utils/time";
import { fingerprint, type Opening } from "./snapshot";

type History = Awaited<ReturnType<typeof archiveHistory>>;
type Step = Awaited<ReturnType<typeof archiveSteps>>[number];

const timeline = (steps: Step[], players: Opening["players"], version: number) => {
  const index = (id: string) => players.findIndex((p) => p.id === id);
  const pools = players.map(({ hp, cp, sp }) => ({ hp, cp, sp }));
  let previous = -1;
  let loadout = -1;
  const events = [];
  let complete = false;
  for (const step of steps) {
    const r = step.replay;
    if (
      complete ||
      r?.kind !== "step" ||
      r.previousVersion !== previous ||
      step.version <= previous
    )
      return;
    previous = step.version;
    complete = !!r.complete;
    if (step.action === "loadout") loadout = previous;
    // A replay step can combine direct damage, healing and end-of-round effects.
    const changes = [];
    for (const [id, delta] of Object.entries(r.users ?? {})) {
      const i = index(id);
      const before = pools[i];
      const next = delta?.set;
      if (!before || !next) continue;
      const after = {
        hp: next.curHealth ?? before.hp,
        cp: next.curChakra ?? before.cp,
        sp: next.curStamina ?? before.sp,
      };
      if (after.hp !== before.hp || after.cp !== before.cp || after.sp !== before.sp) {
        changes.push({ player: i, before, after, hpDelta: after.hp - before.hp });
        pools[i] = after;
      }
    }
    const targets = new Set(
      changes.filter((c) => c.hpDelta !== 0).map((c) => c.player),
    );
    for (const effect of Object.values(r.effects ?? {})) {
      const id = effect?.set?.targetId;
      if (id && index(id) >= 0) targets.add(index(id));
    }
    events.push({
      version: previous,
      round: step.round,
      at: step.at,
      actor: index(step.actor),
      action: step.action,
      type: r.action?.type,
      ap: r.action?.apCost,
      affected: [...targets],
      changes,
    });
  }
  if (loadout === version && events.length) return { events, complete };
};

/**
 * Only consume a continuous replay with the corresponding private loadout. A settled replay
 * is final. A loser who never returns leaves the final step unsettled until the daily
 * cleanup deletes the battle; once it is gone and its last step is an hour old, no
 * further step can arrive, so the recorded timeline is archived as abandoned.
 */
export const summarize = async (
  db: DrizzleClient,
  row: typeof pvpArchiveOpening.$inferSelect,
  history: History,
  live: Set<string>,
  now: Date,
) => {
  const opening = JSON.parse(gunzipSync(row.snapshot).toString()) as Opening;
  if (opening.battle !== fingerprint(row.battleId))
    throw new Error("Archive battle mismatch");
  const outcomes = new Map<string, string>();
  for (const h of history) {
    if (h.battleId !== row.battleId) continue;
    if (h.a) outcomes.set(h.attacker, h.a);
    if (h.d) outcomes.set(h.defender, h.d);
  }
  const players = opening.players.map((p) => ({
    ...p,
    outcome: outcomes.get(p.id) ?? null,
  }));
  if (!players.some((p) => p.outcome)) return;
  const steps: Step[] = [];
  for (let page = 0; page < 10; page++) {
    const part = await archiveSteps(db, row.battleId, steps.at(-1)?.version ?? -1);
    steps.push(...part);
    if (part.length < 50) break;
  }
  const replay = timeline(steps, players, row.version);
  if (!replay) return;
  const { events, complete } = replay;
  const endedAt = events.at(-1)?.at;
  if (
    !complete &&
    (live.has(row.battleId) || !endedAt || endedAt > secondsFromDate(-HOUR_S, now))
  )
    return;
  return {
    ...opening,
    players,
    events,
    endedAt,
    ...(complete ? {} : { abandoned: true }),
  };
};
export type ArchivedBattle = NonNullable<Awaited<ReturnType<typeof summarize>>>;
