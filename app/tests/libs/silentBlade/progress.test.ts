import { describe, expect, it } from "bun:test";
import { SB_REPEAT_SHARE, sbStarMarks } from "@/libs/silentBlade/content";
import {
  buySbTraining,
  latestSbProgress,
  parseSbProgress,
  SB_EMPTY_PROGRESS,
  type SbRunResult,
  sbContractOpen,
  sbElusiveTaken,
  sbHeatCleared,
  sbHeatOpen,
  sbNextContract,
  settleSbRun,
  writeSbProgress,
} from "@/libs/silentBlade/progress";

const clear = (key: string, overrides: Partial<SbRunResult> = {}): SbRunResult => ({
  key,
  starMarks: sbStarMarks(0),
  won: true,
  stars: ["cleared", "ghost", "swift"],
  seconds: 20,
  takedowns: 2,
  alarms: 0,
  pouchMarks: 4,
  ...overrides,
});

describe("Silent Blade progress", () => {
  it("opens contracts one after another and regions after their captain", () => {
    let progress = SB_EMPTY_PROGRESS;
    expect(sbContractOpen(progress, "horizon", 0)).toBe(true);
    expect(sbContractOpen(progress, "horizon", 1)).toBe(false);
    expect(sbContractOpen(progress, "akasumi", 0)).toBe(false);
    for (let index = 0; index < 8; index++)
      progress = settleSbRun(progress, clear(`horizon-${index}`)).progress;
    expect(sbContractOpen(progress, "akasumi", 0)).toBe(true);
    expect(sbNextContract(progress)).toEqual({ region: "akasumi", index: 0 });
  });

  it("names the region a captain's fall opens", () => {
    let progress = SB_EMPTY_PROGRESS;
    for (let index = 0; index < 7; index++)
      progress = settleSbRun(progress, clear(`horizon-${index}`)).progress;
    expect(settleSbRun(progress, clear("horizon-7")).unlocked).toBe("akasumi");
  });

  it("pays each star in full once, and a quarter on replays", () => {
    const first = settleSbRun(
      SB_EMPTY_PROGRESS,
      clear("horizon-0", { stars: ["cleared"] }),
    );
    expect(first.marks).toBe(sbStarMarks(0) + 4);
    const second = settleSbRun(first.progress, clear("horizon-0"));
    expect(second.marks).toBe(
      Math.floor(sbStarMarks(0) * SB_REPEAT_SHARE) +
        2 * sbStarMarks(0) +
        Math.floor(4 * SB_REPEAT_SHARE),
    );
    expect(second.progress.contracts["horizon-0"]?.stars).toEqual([
      "cleared",
      "ghost",
      "swift",
    ]);
  });

  it("pays nothing for a failed contract and keeps the record", () => {
    const won = settleSbRun(SB_EMPTY_PROGRESS, clear("horizon-0", { seconds: 30 }));
    const lost = settleSbRun(
      won.progress,
      clear("horizon-0", { won: false, stars: [] }),
    );
    expect(lost.marks).toBe(0);
    expect(lost.progress.contracts["horizon-0"]?.seconds).toBe(30);
  });

  it("keeps the quickest clear and only today's daily record", () => {
    let progress = settleSbRun(SB_EMPTY_PROGRESS, clear("daily-2026-11-28")).progress;
    progress = settleSbRun(
      progress,
      clear("daily-2026-11-29", { seconds: 40 }),
    ).progress;
    progress = settleSbRun(
      progress,
      clear("daily-2026-11-29", { seconds: 25 }),
    ).progress;
    expect(Object.keys(progress.contracts)).toEqual(["daily-2026-11-29"]);
    expect(progress.contracts["daily-2026-11-29"]?.seconds).toBe(25);
  });

  it("buys techniques with banked marks only", () => {
    expect(buySbTraining(SB_EMPTY_PROGRESS, "swiftness")).toBeNull();
    const rich = { ...SB_EMPTY_PROGRESS, marks: 10_000 };
    const bought = buySbTraining(rich, "swiftness");
    expect(bought?.training.swiftness).toBe(1);
    expect(bought?.marks).toBeLessThan(10_000);
  });

  it("reads stored progress defensively", () => {
    expect(parseSbProgress("not json")).toEqual(SB_EMPTY_PROGRESS);
    const parsed = parseSbProgress(
      JSON.stringify({
        marks: 12.7,
        training: { swiftness: 99, unknown: 3 },
        contracts: {
          "horizon-0": { stars: ["cleared", "bogus"], seconds: 12 },
          "elsewhere-9": { stars: ["cleared"] },
          "heat-mei-5": { stars: ["cleared"], seconds: 40 },
          "heat-mei-6": { stars: ["cleared"], seconds: 40 },
          "elusive-2026-11-23": { stars: ["cleared"], seconds: 30 },
        },
        elusiveTally: 2.5,
        elusiveWeek: "not a week",
      }),
    );
    expect(parsed.marks).toBe(12);
    expect(parsed.training.swiftness).toBe(4);
    expect(Object.keys(parsed.contracts)).toEqual([
      "horizon-0",
      "heat-mei-5",
      "elusive-2026-11-23",
    ]);
    expect(parsed.contracts["horizon-0"]?.stars).toEqual(["cleared"]);
    expect(parsed).toMatchObject({ elusiveTally: 2, elusiveWeek: null });
  });

  it("opens a region's heat levels after its captain, one after another", () => {
    let progress = SB_EMPTY_PROGRESS;
    for (let index = 0; index < 7; index++)
      progress = settleSbRun(progress, clear(`horizon-${index}`)).progress;
    expect(sbHeatOpen(progress, "horizon", 1)).toBe(false);
    progress = settleSbRun(progress, clear("horizon-7")).progress;
    expect(sbHeatOpen(progress, "horizon", 1)).toBe(true);
    expect(sbHeatOpen(progress, "horizon", 2)).toBe(false);
    expect(sbHeatOpen(progress, "akasumi", 1)).toBe(false);
    progress = settleSbRun(progress, clear("heat-horizon-1")).progress;
    expect(sbHeatOpen(progress, "horizon", 2)).toBe(true);
    expect(sbHeatCleared(progress, "horizon")).toBe(1);
    // A failed heat run opens nothing.
    progress = settleSbRun(
      progress,
      clear("heat-horizon-2", { won: false, stars: [] }),
    ).progress;
    expect(sbHeatOpen(progress, "horizon", 3)).toBe(false);
  });

  it("counts elusive targets and keeps only the latest week's record", () => {
    let progress = SB_EMPTY_PROGRESS;
    progress = settleSbRun(progress, clear("elusive-2026-11-23")).progress;
    progress = settleSbRun(progress, clear("daily-2026-11-29")).progress;
    progress = settleSbRun(
      progress,
      clear("elusive-2026-11-30", { won: false, stars: [] }),
    ).progress;
    expect(progress.elusiveTally).toBe(1);
    expect(Object.keys(progress.contracts).sort()).toEqual([
      "daily-2026-11-29",
      "elusive-2026-11-23",
    ]);
    progress = settleSbRun(progress, clear("elusive-2026-12-07")).progress;
    expect(progress.elusiveTally).toBe(2);
    expect(Object.keys(progress.contracts).sort()).toEqual([
      "daily-2026-11-29",
      "elusive-2026-12-07",
    ]);
  });

  it("spends the elusive attempt for the week it was taken in", () => {
    const sunday = new Date("2026-11-29T23:59:00.000Z");
    const monday = new Date("2026-11-30T00:00:01.000Z");
    expect(sbElusiveTaken(null, sunday)).toBe(false);
    expect(sbElusiveTaken(new Date("2026-11-24T10:00:00.000Z"), sunday)).toBe(true);
    expect(sbElusiveTaken(new Date("2026-11-24T10:00:00.000Z"), monday)).toBe(false);
  });

  it("builds a guest's change on what another tab saved, not on this tab's copy", () => {
    const stale = settleSbRun(SB_EMPTY_PROGRESS, clear("horizon-0")).progress;
    window.localStorage.clear();
    expect(latestSbProgress(stale)).toBe(stale);
    // Another tab cleared the daily contract after this tab last read its progress.
    const saved = settleSbRun(stale, clear("daily-2026-11-29")).progress;
    writeSbProgress(saved);
    const latest = latestSbProgress(stale);
    expect(Object.keys(latest.contracts).sort()).toEqual([
      "daily-2026-11-29",
      "horizon-0",
    ]);
    window.localStorage.clear();
  });
});
