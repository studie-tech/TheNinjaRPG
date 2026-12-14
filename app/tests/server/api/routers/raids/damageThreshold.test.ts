import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { raidsRouter } from "@/server/api/routers/raids";
import { IncreaseStatTag } from "@/validators/combat";
import { ObjectiveReward } from "@/validators/rewards";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import { resetServerModuleStubs, stubProfile } from "../../../../setup/serverModules";
import { callerForDatabase } from "../../../../setup/testDatabase";

/** Threshold effects become passive user buffs at battle start, so they carry no tile. */
const coordinateEffect = IncreaseStatTag.parse({ target: "COORDINATES" });
const rewards = ObjectiveReward.parse({});

const makeCaller = (storedReputation = 0) => {
  const values = vi.fn().mockResolvedValue({ rowsAffected: 1 });
  const where = vi.fn().mockResolvedValue({ rowsAffected: 1 });
  const set = vi.fn(() => ({ where }));
  const database = {
    query: {
      quest: { findFirst: vi.fn().mockResolvedValue({ id: "raid-quest" }) },
      raidDamageThreshold: {
        findFirst: vi.fn().mockResolvedValue({
          id: "threshold",
          rewards: ObjectiveReward.parse({ reward_reputation: storedReputation }),
        }),
      },
    },
    insert: vi.fn(() => ({ values })),
    update: vi.fn(() => ({ set })),
  };
  return {
    caller: callerForDatabase(raidsRouter, "threshold-editor", database as never),
    database,
    values,
    set,
  };
};

describe("raid damage threshold effects", () => {
  beforeEach(() => {
    stubProfile("fetchUser", async () => ({ role: "OWNER" }));
    stubRateLimitTransport({
      unexpectedRequestMessage: "Unexpected HTTP request in raid threshold tests",
    });
  });
  afterEach(() => {
    resetServerModuleStubs();
    vi.restoreAllMocks();
  });

  it("rejects coordinate-targeted effects on create", async () => {
    const { caller, database } = makeCaller();
    await expect(
      caller.createDamageThreshold({
        questId: "raid-quest",
        damageRequired: 100,
        rewards,
        effects: [coordinateEffect],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(database.insert).not.toHaveBeenCalled();
    expect(
      await caller.createDamageThreshold({
        questId: "raid-quest",
        damageRequired: 100,
        rewards,
        effects: [IncreaseStatTag.parse({})],
      }),
    ).toMatchObject({ success: true });
  });

  it("rejects coordinate-targeted effects on update", async () => {
    const { caller, database } = makeCaller();
    await expect(
      caller.updateDamageThreshold({
        thresholdId: "threshold",
        damageRequired: 100,
        sortOrder: 0,
        rewards,
        effects: [coordinateEffect],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(database.update).not.toHaveBeenCalled();
  });
});

describe("raid damage threshold reputation", () => {
  beforeEach(() => {
    stubRateLimitTransport({
      unexpectedRequestMessage: "Unexpected HTTP request in raid threshold tests",
    });
  });
  afterEach(() => {
    resetServerModuleStubs();
    vi.restoreAllMocks();
  });

  const repRewards = (amount: number) =>
    ObjectiveReward.parse({ reward_reputation: amount });
  const savedReputation = (mock: ReturnType<typeof vi.fn>) => {
    const [saved] = mock.mock.calls[0] as [{ rewards: { reward_reputation: number } }];
    return saved.rewards.reward_reputation;
  };

  it("saves no reputation on thresholds content staff create", async () => {
    stubProfile("fetchUser", async () => ({ role: "CONTENT" }));
    const { caller, values } = makeCaller();
    const result = await caller.createDamageThreshold({
      questId: "raid-quest",
      damageRequired: 100,
      rewards: repRewards(50),
    });
    expect(result).toMatchObject({ success: true });
    expect(savedReputation(values)).toBe(0);
  });

  it("keeps a threshold's stored reputation when content staff edit it", async () => {
    stubProfile("fetchUser", async () => ({ role: "CONTENT" }));
    const { caller, set } = makeCaller(10);
    const result = await caller.updateDamageThreshold({
      thresholdId: "threshold",
      damageRequired: 200,
      sortOrder: 0,
      rewards: repRewards(500),
    });
    expect(result).toMatchObject({ success: true });
    expect(savedReputation(set)).toBe(10);
  });

  it("lets reputation admins author threshold reputation", async () => {
    stubProfile("fetchUser", async () => ({ role: "OWNER" }));
    const { caller, values, set } = makeCaller(10);
    await caller.createDamageThreshold({
      questId: "raid-quest",
      damageRequired: 100,
      rewards: repRewards(50),
    });
    await caller.updateDamageThreshold({
      thresholdId: "threshold",
      damageRequired: 200,
      sortOrder: 0,
      rewards: repRewards(500),
    });
    expect(savedReputation(values)).toBe(50);
    expect(savedReputation(set)).toBe(500);
  });
});
