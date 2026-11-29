import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SB_CONTRACTS,
  SB_HEAT_LEVELS,
  SB_REGIONS,
  SB_TPS,
  SB_TRAINING,
  SB_TRAINING_INFO,
  sbNoTraining,
} from "@/libs/silentBlade/content";
import {
  type SbLevelRef,
  sbDailyPlan,
  sbElusivePlan,
  sbLevel,
  sbLevelKey,
} from "@/libs/silentBlade/level";
import { cellAt, floodSteps, isFree } from "@/libs/silentBlade/nav";
import {
  applySbAction,
  createSbRun,
  replaySb,
  sbStars,
  sbTargets,
  stepSb,
} from "@/libs/silentBlade/sim";
import { playSbBot } from "./bot";

const CAMPAIGN = SB_REGIONS.flatMap((region) =>
  Array.from({ length: SB_CONTRACTS }, (_, index) => ({
    kind: "contract" as const,
    region,
    index,
  })),
);

const HEAT = SB_REGIONS.flatMap((region) =>
  Array.from({ length: SB_HEAT_LEVELS }, (_, index) => ({
    kind: "heat" as const,
    region,
    heat: index + 1,
  })),
);

/** Six months of elusive contracts, a Monday apart. */
const ELUSIVE = Array.from({ length: 26 }, (_, week) => ({
  kind: "elusive" as const,
  week: new Date(Date.UTC(2026, 10, 30) + week * 7 * 86_400_000)
    .toISOString()
    .slice(0, 10),
}));

const mastered = () => {
  const levels = sbNoTraining();
  for (const id of SB_TRAINING) levels[id] = SB_TRAINING_INFO[id].max;
  return levels;
};

const wins = (
  refs: readonly SbLevelRef[],
  style: "skilled" | "casual" | "naive",
  training = sbNoTraining(),
) => refs.filter((ref) => playSbBot(ref, { style, training }).state.won).length;

describe("Silent Blade engine", () => {
  it("uses only exactly rounded arithmetic in everything the server replays", () => {
    for (const file of ["content.ts", "level.ts", "nav.ts", "sim.ts"]) {
      const source = readFileSync(
        join(import.meta.dirname, "../../../src/libs/silentBlade", file),
        "utf8",
      ).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect(source).not.toMatch(
        /Math\.(pow|exp|log|sin|cos|tan|atan2?|hypot|random|cbrt)\b|\*\*|Date\.now|performance\.now/,
      );
    }
  });

  it("builds every camp the same way every time", () => {
    for (const ref of CAMPAIGN.slice(0, 6)) {
      const first = sbLevel(ref);
      // The cache is bypassed by comparing against a fresh build of a copied key.
      const copy = JSON.parse(JSON.stringify({ ...first, nav: null }));
      expect(JSON.parse(JSON.stringify({ ...sbLevel(ref), nav: null }))).toEqual(copy);
    }
  });

  it("keeps its promises in every camp: a clear start and reachable outlaws", () => {
    for (const ref of [...CAMPAIGN, { kind: "daily" as const, day: "2026-11-29" }]) {
      const level = sbLevel(ref);
      const steps = floodSteps(
        level.nav,
        cellAt(level.nav, level.start.x, level.start.y),
      );
      expect(level.guards.some((guard) => guard.target)).toBe(true);
      for (const guard of level.guards) {
        expect((steps[cellAt(level.nav, guard.x, guard.y)] ?? -1) >= 0).toBe(true);
        const dx = guard.x - level.start.x,
          dy = guard.y - level.start.y;
        expect(dx * dx + dy * dy).toBeGreaterThan(guard.range * guard.range);
      }
      for (const pouch of level.pouches)
        expect(isFree(level.nav, cellAt(level.nav, pouch.x, pouch.y))).toBe(true);
    }
  });

  it("gives each region's last contract to its captain", () => {
    for (const region of SB_REGIONS) {
      const finale = sbLevel({ kind: "contract", region, index: SB_CONTRACTS - 1 });
      expect(
        finale.guards.some((guard) => guard.kind === "captain" && guard.target),
      ).toBe(true);
    }
  });

  it("replays a recorded log to the same contract", () => {
    for (const ref of [CAMPAIGN[0], CAMPAIGN[13], CAMPAIGN[30]]) {
      if (!ref) continue;
      const { state, log } = playSbBot(ref);
      const replayed = replaySb(
        { level: ref, training: sbNoTraining() },
        log,
        state.tick,
      );
      expect(replayed.won).toBe(state.won);
      expect(replayed.alarms).toBe(state.alarms);
      expect(replayed.takedowns).toBe(state.takedowns);
      expect(replayed.hero.x).toBe(state.hero.x);
      expect(replayed.hero.y).toBe(state.hero.y);
    }
  });

  it("refuses actions that do not apply", () => {
    const state = createSbRun({
      level: CAMPAIGN[0] ?? { kind: "daily", day: "2026-11-29" },
      training: sbNoTraining(),
    });
    expect(applySbAction(state, ["move", 16])).toBe(false);
    expect(applySbAction(state, ["move", 1.5])).toBe(false);
    expect(applySbAction(state, ["smoke"])).toBe(true);
    expect(applySbAction(state, ["smoke"])).toBe(false);
    expect(applySbAction(state, ["quit"])).toBe(true);
    expect(applySbAction(state, ["move", 2])).toBe(false);
  });

  it("lets a careful infiltrator clear every contract", () => {
    for (const ref of CAMPAIGN) {
      const { state } = playSbBot(ref, { style: "skilled" });
      expect({ key: sbLevelKey(ref), won: state.won }).toEqual({
        key: sbLevelKey(ref),
        won: true,
      });
      expect(sbStars(state)).toContain("cleared");
    }
  }, 30_000);

  it("catches an infiltrator who walks straight at the targets", () => {
    let won = 0;
    for (const ref of CAMPAIGN) if (playSbBot(ref, { style: "naive" }).state.won) won++;
    // Walking in blind clears a lucky camp or two, never the campaign.
    expect(won).toBeLessThanOrEqual(4);
  });

  it("ends the contract the moment the last target falls", () => {
    const ref = CAMPAIGN[0];
    if (!ref) return;
    const { state } = playSbBot(ref);
    expect(state.over).toBe(true);
    expect(sbTargets(state).left).toBe(0);
  });

  it("makes the Shadow Den help without carrying a careless infiltrator", () => {
    const maxed = sbNoTraining();
    for (const id of SB_TRAINING) maxed[id] = SB_TRAINING_INFO[id].max;
    let won = 0;
    for (const ref of CAMPAIGN)
      if (playSbBot(ref, { style: "naive", training: maxed }).state.won) won++;
    expect(won).toBeLessThan(CAMPAIGN.length / 2);
  });

  it("picks a daily contract from the day alone", () => {
    expect(sbDailyPlan("2026-11-29")).toEqual(sbDailyPlan("2026-11-29"));
    const regions = new Set(
      Array.from(
        { length: 14 },
        (_, day) => sbDailyPlan(`2026-12-${String(day + 1).padStart(2, "0")}`).region,
      ),
    );
    expect(regions.size).toBeGreaterThan(2);
  });

  it("lets a careful infiltrator clear every heat level, and heat bite a hasty one", () => {
    expect(wins(HEAT, "skilled")).toBe(HEAT.length);
    // Even with every technique mastered, a hasty infiltrator loses some of the hottest
    // camps, and walking straight in clears only the mildest.
    expect(wins(HEAT, "casual", mastered())).toBeLessThan(HEAT.length);
    expect(wins(HEAT, "naive", mastered())).toBeLessThanOrEqual(4);
  }, 30_000);

  it("lays each heat level's rules on its camp, one more at every level", () => {
    for (const ref of HEAT) {
      const level = sbLevel(ref);
      expect(level.modifiers).toHaveLength(ref.heat);
      expect(level.guards.some((guard) => guard.kind === "captain")).toBe(true);
    }
    const oneBreath = createSbRun({
      level: { kind: "heat", region: "akasumi", heat: 4 },
      training: mastered(),
    });
    expect(oneBreath.hero).toMatchObject({ maxHearts: 1, substitutions: 0 });
    const emptyPouch = createSbRun({
      level: { kind: "heat", region: "horizon", heat: 2 },
      training: mastered(),
    });
    expect(emptyPouch.hero.smokes).toBe(0);
    expect(applySbAction(emptyPouch, ["smoke"])).toBe(false);
  });

  it("fails a contract at dawn under the dawn deadline", () => {
    const state = createSbRun({
      level: { kind: "heat", region: "horizon", heat: 5 },
      training: sbNoTraining(),
    });
    const deadline = state.level.deadline;
    if (deadline === null) throw new Error("Horizon's fifth heat level has a deadline");
    while (!state.over) stepSb(state);
    expect(state.won).toBe(false);
    expect(state.tick).toBe(deadline * SB_TPS);
  });

  it("gives the week's elusive contract one target that flees at the first alarm", () => {
    expect(sbElusivePlan("2026-11-30")).toEqual(sbElusivePlan("2026-11-30"));
    for (const ref of ELUSIVE.slice(0, 6)) {
      const level = sbLevel(ref);
      expect(level.guards.filter((guard) => guard.target)).toEqual([
        expect.objectContaining({ kind: "captain" }),
      ]);
      expect(level.modifiers).toHaveLength(2);
    }
    // A careless infiltrator is seen; the first alarm ends the contract there.
    const runs = ELUSIVE.slice(0, 8).map(
      (ref) => playSbBot(ref, { style: "naive" }).state,
    );
    const spotted = runs.filter((state) => state.alarms > 0);
    expect(spotted.length).toBeGreaterThan(0);
    for (const state of spotted) expect(state).toMatchObject({ won: false, alarms: 1 });
  });

  it("lets a careful infiltrator take most elusive targets, never a careless one", () => {
    expect(wins(ELUSIVE, "skilled", mastered())).toBe(ELUSIVE.length);
    expect(wins(ELUSIVE, "casual", mastered())).toBeGreaterThanOrEqual(
      ELUSIVE.length * 0.7,
    );
    expect(wins(ELUSIVE, "naive", mastered())).toBeLessThanOrEqual(2);
  }, 30_000);

  it("stops a run that never ends at the time limit", () => {
    const state = createSbRun({
      level: CAMPAIGN[0] ?? { kind: "daily", day: "2026-11-29" },
      training: sbNoTraining(),
    });
    for (let tick = 0; tick < 601 * 20 && !state.over; tick++) stepSb(state);
    expect(state.over).toBe(true);
    expect(state.won).toBe(false);
  });
});
