import { describe, expect, it } from "bun:test";
import { createTravelCharacterBudget } from "@/libs/rendering/travelCharacterBudget";

describe("travel character budget", () => {
  it("starts a native crowd within the cold-pose budget and can earn capacity up to the ceiling", () => {
    const budget = createTravelCharacterBudget();
    expect(budget.limit).toBe(32);
    for (let now = 0; now < 150_000; now += 1000 / 60) budget.sample(now, true, 100);
    expect(budget.limit).toBe(100);
  });
  it("ignores intentional on-demand cadence and starts fresh continuous measurement", () => {
    const budget = createTravelCharacterBudget(100);
    for (let now = 0; now <= 440_000; now += 10_000)
      expect(budget.sample(now, false)).toBe(false);
    expect(budget.limit).toBe(100);
    for (let now = 450_000; now <= 452_100; now += 1000 / 30) budget.sample(now, true);
    expect(budget.limit).toBe(96);
  });
  it("starts at the crowd ceiling and grows only after sustained headroom following backoff", () => {
    const budget = createTravelCharacterBudget(100);
    expect(budget.limit).toBe(100);
    for (let now = 0; now < 2100; now += 1000 / 30) budget.sample(now);
    expect(budget.limit).toBe(96);
    for (let now = 2100; now < 9100; now += 1000 / 60) budget.sample(now);
    expect(budget.limit).toBe(96);
    for (let now = 9100; now < 40_000; now += 1000 / 60) budget.sample(now);
    expect(budget.limit).toBe(100);
  });
  it("keeps the crowd on an idle map paced at the ambient rate", () => {
    const budget = createTravelCharacterBudget(100);
    for (let now = 0; now < 20_000; now += 1000 / 30)
      budget.sample(now, true, 100, 1000 / 30);
    expect(budget.limit).toBe(100);
  });
  it("sheds bodies when ambient-paced frames run slow", () => {
    const budget = createTravelCharacterBudget(100);
    for (let now = 0; now < 2100; now += 60) budget.sample(now, true, 100, 1000 / 30);
    expect(budget.limit).toBe(96);
  });
  it("earns bodies only from windows presented at the full rate", () => {
    const budget = createTravelCharacterBudget(32);
    let now = 0;
    for (; now < 40_000; now += 1000 / 30) budget.sample(now, true, 100, 1000 / 30);
    expect(budget.limit).toBe(32);
    // Invalidated frames present promptly inside an ambient window; the window still is not full rate.
    for (; now < 80_000; now += 1000 / 60)
      budget.sample(now, true, 100, Math.floor(now / 500) % 2 ? 1000 / 30 : 1000 / 60);
    expect(budget.limit).toBe(32);
    for (; now < 90_000; now += 1000 / 60) budget.sample(now, true, 100);
    expect(budget.limit).toBe(36);
  });
  it("reduces a small crowd's body count in the first slow window", () => {
    const budget = createTravelCharacterBudget(100);
    for (let now = 0; now < 2100; now += 1000 / 30) budget.sample(now, true, 25);
    expect(budget.limit).toBe(21);
  });
  it.each([0, 1, 12])(
    "preserves capacity after slow demand %i before a healthy crowd arrives",
    (demand) => {
      const budget = createTravelCharacterBudget(100);
      let now = 0,
        changes = 0;
      for (; now < 2100; now += 1000 / 30)
        changes += Number(budget.sample(now, true, demand));
      expect(budget.limit).toBe(100);
      expect(changes).toBe(0);
      for (; now < 4200; now += 1000 / 60) budget.sample(now, true, 100);
      expect(budget.limit).toBe(100);
    },
  );
  it("reduces thirteen candidates to the minimum in the first slow window", () => {
    const budget = createTravelCharacterBudget(100);
    for (let now = 0; now < 2100; now += 1000 / 30) budget.sample(now, true, 13);
    expect(budget.limit).toBe(12);
  });
  it("resets healthy recovery progress when a sparse slow window cannot reduce bodies", () => {
    const budget = createTravelCharacterBudget(100);
    let now = 0;
    const sampleFrames = (count: number, interval: number, demand: number) => {
      for (let i = 0; i < count; i++) {
        now += interval;
        budget.sample(now, true, demand);
      }
    };
    budget.sample(now, true, 25);
    sampleFrames(50, 40, 25);
    expect(budget.limit).toBe(21);
    sampleFrames(375, 16, 25);
    expect(budget.limit).toBe(21);
    sampleFrames(50, 40, 1);
    expect(budget.limit).toBe(21);
    sampleFrames(125, 16, 25);
    expect(budget.limit).toBe(21);
    sampleFrames(375, 16, 25);
    expect(budget.limit).toBe(25);
  });
  it("does not increase a degraded limit when candidate demand grows", () => {
    const budget = createTravelCharacterBudget(100);
    let now = 0;
    for (; now < 2100; now += 1000 / 30) budget.sample(now, true, 25);
    expect(budget.limit).toBe(21);
    for (; now < 4200; now += 1000 / 30) budget.sample(now, true, 100);
    expect(budget.limit).toBe(17);
  });
  it("backs off quickly under sustained load and preserves a bounded minimum", () => {
    const budget = createTravelCharacterBudget(100);
    for (let now = 0; now < 2100; now += 1000 / 30) budget.sample(now);
    expect(budget.limit).toBe(96);
    for (let now = 2100; now < 100_000; now += 1000 / 30) budget.sample(now);
    expect(budget.limit).toBe(12);
  });
  it.each([250, 251, 300, 500])(
    "reduces the budget to its minimum with sustained %d ms frames",
    (interval) => {
      const budget = createTravelCharacterBudget(100);
      let changes = 0;
      for (let now = 0; now <= 60_000; now += interval)
        changes += Number(budget.sample(now));
      expect(budget.limit).toBe(12);
      expect(changes).toBe(22);
    },
  );
  it("backs off when slow frames vary across the long-gap boundary", () => {
    const budget = createTravelCharacterBudget(100);
    let now = 0;
    budget.sample(now);
    while (now < 100_000) {
      for (const interval of [200, 300, 250, 251, 500]) {
        now += interval;
        budget.sample(now);
      }
    }
    expect(budget.limit).toBe(12);
  });
  it.each([251, 500, 60_000])(
    "excludes an isolated %d ms gap and waits for fresh sustained load",
    (gap) => {
      const budget = createTravelCharacterBudget(100);
      let now = 0;
      budget.sample(now);
      for (let i = 0; i < 119; i++) {
        now += 16;
        budget.sample(now);
      }
      now += gap;
      expect(budget.sample(now)).toBe(false);
      for (let i = 0; i < 125; i++) {
        now += 16;
        budget.sample(now);
      }
      expect(budget.limit).toBe(100);
      for (let i = 0; i < 59; i++) {
        now += 34;
        budget.sample(now);
      }
      expect(budget.limit).toBe(96);
    },
  );
  it("requires four healthy windows to recover after severe load and a suspension", () => {
    const budget = createTravelCharacterBudget(100);
    let now = 0;
    for (; now <= 60_000; now += 500) budget.sample(now);
    expect(budget.limit).toBe(12);
    now += 60_000;
    budget.sample(now);
    for (let i = 0; i < 499; i++) {
      now += 16;
      budget.sample(now);
    }
    expect(budget.limit).toBe(12);
    now += 16;
    expect(budget.sample(now)).toBe(true);
    expect(budget.limit).toBe(16);
    for (let i = 0; i < 20_000; i++) {
      now += 16;
      budget.sample(now);
    }
    expect(budget.limit).toBe(100);
  });
  it("does not treat hidden-tab gaps or a short loading stall as sustained load", () => {
    const budget = createTravelCharacterBudget(100);
    budget.sample(0);
    budget.sample(60_000);
    for (let now = 60_017; now < 61_000; now += 1000 / 60) budget.sample(now);
    budget.sample(61_200);
    expect(budget.limit).toBe(100);
  });
});
