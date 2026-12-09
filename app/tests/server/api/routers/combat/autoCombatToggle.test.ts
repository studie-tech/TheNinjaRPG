import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import { eq } from "drizzle-orm";
import {
  AutoBattleTypes,
  type BattleType,
  ManualStartBattleTypes,
} from "@/drizzle/constants";
import { battle, userData } from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import * as combatQueries from "@/queries/combat";
import { combatRouter } from "@/server/api/routers/combat";
import { afterTasks } from "../../../../setup/after";
import { makeCompleteBattle, makeUser } from "../../../../setup/combat";
import { deferred } from "../../../../setup/deferred";
import { insertUsers } from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  resolverOf,
} from "../../../../setup/testDatabase";

const USER = "auto-toggle-player";
const BATTLE = "auto-toggle-battle";

describeWithDatabase("battle AI control preference scope", () => {
  let trigger: ReturnType<typeof vi.spyOn>;
  beforeEach(async () => {
    // Exercise the procedure middleware without requiring external Redis in SQL tests.
    stubRateLimitTransport();
    await resetTables(battle, userData);
    trigger = vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  const seed = async (battleType: BattleType, preference: boolean) => {
    const db = await getTestDatabase();
    await insertUsers([
      { userId: USER, username: USER, defaultAutoCombat: preference },
    ]);
    const row = makeCompleteBattle({
      id: BATTLE,
      battleType,
      width: 13,
      height: 9,
      background: "default",
      usersState: [
        makeUser({ userId: USER, controllerId: USER, isAi: false }),
        makeUser({
          userId: "summon",
          controllerId: USER,
          isSummon: true,
          isPiloted: true,
        }),
      ],
      usersEffects: [],
      groundEffects: [],
      extraState: {},
    });
    await db.insert(battle).values(row);
    return { db, caller: await callerFor(combatRouter, USER) };
  };

  it.each(ManualStartBattleTypes.filter((type) => !AutoBattleTypes.includes(type)))(
    "keeps %s handovers local to the battle, including repeated requests",
    async (battleType) => {
      const { db, caller } = await seed(battleType, false);
      for (const enabled of [true, true, false, false]) {
        expect(
          await caller.toggleAutoCombat({ battleId: BATTLE, enabled }),
        ).toMatchObject({ success: true, userPatch: {}, preferenceSaveFailed: false });
        const saved = (await db.query.battle.findFirst({
          where: eq(battle.id, BATTLE),
        }))!;
        expect(saved.usersState.every((user) => !!user.isAutoCombat === enabled)).toBe(
          true,
        );
        const profile = (await db.query.userData.findFirst({
          where: eq(userData.userId, USER),
        }))!;
        expect(profile.defaultAutoCombat).toBe(false);
        expect(profile.defaultPvpAutoCombat).toBe(false);
      }
    },
  );

  it.each(ManualStartBattleTypes.filter((type) => !AutoBattleTypes.includes(type)))(
    "saves a %s handover as the PvP default only when asked",
    async (battleType) => {
      const { db, caller } = await seed(battleType, false);
      for (const enabled of [true, false]) {
        expect(
          await caller.toggleAutoCombat({
            battleId: BATTLE,
            enabled,
            rememberPvpDefault: true,
          }),
        ).toMatchObject({
          success: true,
          userPatch: { defaultPvpAutoCombat: enabled },
        });
        const profile = (await db.query.userData.findFirst({
          where: eq(userData.userId, USER),
        }))!;
        expect(profile.defaultPvpAutoCombat).toBe(enabled);
        expect(profile.defaultAutoCombat).toBe(false);
      }
    },
  );

  it("keeps a handover whose preference save fails, without a profile patch", async () => {
    const { db, caller } = await seed("COMBAT", false);
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("");
    vi.spyOn(combatQueries, "updateUserDataForRememberPreference").mockImplementation(
      () => Promise.reject(new Error("write failed")) as never,
    );
    const response = await caller.toggleAutoCombat({
      battleId: BATTLE,
      enabled: true,
      rememberPvpDefault: true,
    });
    expect(response).toMatchObject({ success: true, preferenceSaveFailed: true });
    expect(response.message).toContain(
      "Your auto combat default could not be saved; set it in battle settings",
    );
    expect("userPatch" in response && response.userPatch).toBeFalsy();
    const saved = (await db.query.battle.findFirst({ where: eq(battle.id, BATTLE) }))!;
    expect(saved.usersState.every((user) => !!user.isAutoCombat)).toBe(true);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("ignores a PvP default request in battles that remember the non-PvP default", async () => {
    const { db, caller } = await seed("ARENA", false);
    expect(
      await caller.toggleAutoCombat({
        battleId: BATTLE,
        enabled: true,
        rememberPvpDefault: true,
      }),
    ).toMatchObject({
      success: true,
      userPatch: { defaultAutoCombat: true },
      preferenceSaveFailed: false,
    });
    const profile = (await db.query.userData.findFirst({
      where: eq(userData.userId, USER),
    }))!;
    expect(profile.defaultPvpAutoCombat).toBe(false);
  });

  it("does not turn off the PvE default when taking back a PvP fight", async () => {
    const { db, caller } = await seed("COMBAT", true);
    await caller.toggleAutoCombat({ battleId: BATTLE, enabled: true });
    await caller.toggleAutoCombat({ battleId: BATTLE, enabled: false });
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, USER) }))!
        .defaultAutoCombat,
    ).toBe(true);
  });

  it("saves the arena preference before responding, including repeated requests", async () => {
    const { db } = await seed("ARENA", false);
    const toggle = resolverOf(combatRouter.toggleAutoCombat);
    for (const enabled of [true, true, false, false]) {
      // Read the preference before HTTP after-tasks run, as the next battle request does.
      const response = await afterTasks.run([], () =>
        toggle({
          ctx: { drizzle: db, userId: USER },
          input: { battleId: BATTLE, enabled },
        }),
      );
      expect(response).toMatchObject({
        success: true,
        userPatch: { defaultAutoCombat: enabled },
      });
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, USER) }))!
          .defaultAutoCombat,
      ).toBe(enabled);
    }
  });

  it("returns the saved battle and announces a version that only older clients refetch", async () => {
    const { caller } = await seed("ARENA", false);
    const enabled = await caller.toggleAutoCombat({ battleId: BATTLE, enabled: true });
    const disabled = await caller.toggleAutoCombat({
      battleId: BATTLE,
      enabled: false,
    });
    const announced = trigger.mock.calls.map(
      ([channel, , data]: unknown[]) =>
        [channel, (data as { version: number }).version] as const,
    );
    const enabledVersion = "battle" in enabled ? enabled.battle.version : NaN;
    const disabledVersion = "battle" in disabled ? disabled.battle.version : NaN;
    expect(disabledVersion).toBe(enabledVersion + 1);
    // A handover reads the battle again; taking control back applies the returned one.
    expect(announced).toEqual([
      [BATTLE, enabledVersion + 1],
      [BATTLE, disabledVersion],
    ]);
  });

  it("keeps the deferred broadcast alive until delivery finishes", async () => {
    const { db } = await seed("COMBAT", false);
    const { promise: delivery, resolve: finish } = deferred<void>();
    trigger.mockReturnValue(delivery);
    const tasks: (() => unknown)[] = [];
    const response = await afterTasks.run(tasks, () =>
      resolverOf(combatRouter.toggleAutoCombat)({
        ctx: { drizzle: db, userId: USER },
        input: { battleId: BATTLE, enabled: true },
      }),
    );
    expect(response.success).toBe(true);
    expect(trigger).not.toHaveBeenCalled();
    expect(tasks).toHaveLength(1);
    const task = tasks[0]!();
    finish();
    expect(task).toBe(delivery);
    await task;
  });

  it("keeps always-AI battles locked without changing the PvE preference", async () => {
    const { db, caller } = await seed("KAGE_AI", false);
    expect(
      (await caller.toggleAutoCombat({ battleId: BATTLE, enabled: true })).success,
    ).toBe(false);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, USER) }))!
        .defaultAutoCombat,
    ).toBe(false);
  });

  it("rejects changes from someone outside the battle without changing their preference", async () => {
    const { db } = await seed("COMBAT", false);
    await insertUsers([
      { userId: "outsider", username: "outsider", defaultAutoCombat: false },
    ]);
    const caller = await callerFor(combatRouter, "outsider");
    expect(
      (await caller.toggleAutoCombat({ battleId: BATTLE, enabled: true })).success,
    ).toBe(false);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "outsider") }))!
        .defaultAutoCombat,
    ).toBe(false);
  });
});
