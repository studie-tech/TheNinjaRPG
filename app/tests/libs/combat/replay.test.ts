import { describe, expect, it, vi } from "bun:test";
import { type Clan, clan, type Village, village } from "@/drizzle/schema";
import {
  resolveSpriteAppearance,
  resolveSpriteEquipment,
  withCapturedSpriteEquipment,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { availableUserActions, performBattleAction } from "@/libs/combat/actions";
import { getPotencyDisplayScopes } from "@/libs/combat/potency";
import type { BattleReplayRecord } from "@/libs/combat/replay";
import {
  captureBattleReplay,
  createBattleReplayRecorder,
  rebuildBattleReplay,
} from "@/libs/combat/replay";
import { cleanse, clear } from "@/libs/combat/tags";
import {
  createEmptyExtraState,
  getBattleGrid,
  getEffectiveMaxPool,
  isEffectActive,
} from "@/libs/combat/util";
import { createCombatMaxPoolCache } from "@/libs/rendering/combatMaxPools";
import {
  makeBattleUser,
  makeBattleUserItem,
  makeCompleteBattle,
  makeEffect,
  tableDefaults,
} from "../../setup/combat";

const setup = () =>
  makeCompleteBattle({
    version: 1,
    round: 1,
    width: 13,
    height: 9,
    background: "default",
    createdAt: new Date(),
    updatedAt: new Date(),
    roundStartAt: new Date(),
    activeUserId: "hero",
    extraState: createEmptyExtraState(),
    usersState: [
      makeBattleUser("hero", { curHealth: 73, maxHealth: 100, longitude: 3 }),
      makeBattleUser("foe", { curHealth: 100 }),
    ],
  });
const entry = (battleVersion: number, replay: BattleReplayRecord | null) => ({
  battleVersion,
  battleRound: 1,
  replay,
});

/** Exercise the JSON persistence boundary, including omitted undefined properties. */
const stored = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it.each(["unchanged", "unequipped", "consumed"])(
  "records only visible wardrobe changes after a turn with %s gear",
  (change) => {
    const battle = setup();
    const hero = battle.usersState[0];
    const foe = battle.usersState[1];
    if (!hero || !foe) throw new Error("Missing combatant");
    const items = [
      {
        ...makeBattleUserItem({ id: "hat", itemId: "hood", equipped: "HEAD" }),
        item: {
          id: "hood",
          slot: "HEAD",
          characterProfile: "hood",
          characterColor: "blue" as const,
        },
      },
      {
        ...makeBattleUserItem({ id: "coat", itemId: "robe", equipped: "CHEST" }),
        item: {
          id: "robe",
          slot: "CHEST",
          characterProfile: "robe",
          characterColor: "red" as const,
        },
      },
    ];
    const base = resolveSpriteAppearance({
      gender: "Female",
      attributes: ["Short Hair"],
    });
    foe.items = items;
    foe.spriteBaseAppearance = base;
    foe.spriteEquipment = resolveSpriteEquipment(items);
    const dressed = withSpriteEquipment(base, Object.values(foe.spriteEquipment));
    expect(withCapturedSpriteEquipment(base, items, foe.spriteEquipment)).toEqual(
      dressed,
    );
    const coat = foe.spriteEquipment.coat;
    if (!coat) throw new Error("Missing robe");
    foe.spriteAppearance = dressed;
    const start = captureBattleReplay(battle);
    const recorder = createBattleReplayRecorder(battle);
    const hat = foe.items[0];
    if (!hat) throw new Error("Missing hood");
    if (change === "unequipped") hat.equipped = "NONE";
    if (change === "consumed") hat.quantity = 0;
    const expected =
      change === "unchanged" ? dressed : withSpriteEquipment(base, [coat]);
    const wait = availableUserActions(battle, hero.userId, true, true).find(
      (action) => action.id === "wait",
    );
    if (!wait) throw new Error("Missing end turn");
    const next = performBattleAction({
      battle,
      actorId: hero.userId,
      action: wait,
      longitude: hero.longitude,
      latitude: hero.latitude,
      grid: getBattleGrid(20, battle),
    }).newBattle;
    const step = stored(recorder.record(next, 1));
    if (step?.kind !== "step") throw new Error("Missing step");
    expect(step.users?.foe?.set?.spriteAppearance).toEqual(
      change === "unchanged" ? undefined : expected,
    );
    expect(next.usersState[1]?.spriteAppearance).toEqual(expected);
    const frames = rebuildBattleReplay(
      stored([entry(-1, { format: 2, kind: "start", state: start }), entry(1, step)]),
    );
    expect(frames?.[0]?.usersState[1]?.spriteAppearance).toEqual(dressed);
    expect(frames?.[1]?.usersState[1]?.spriteAppearance).toEqual(expected);
    expect(frames?.[1]?.usersState[1]).not.toHaveProperty("spriteEquipment");
    expect(frames?.[1]?.usersState[1]).not.toHaveProperty("spriteBaseAppearance");
  },
);

it("freezes timed buffs per saved frame and records expiry between action requests", () => {
  const at = Date.now();
  let now = at;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  try {
    const battle = setup();
    // PvP lobbies start in the future; this is independent of the recorded clock.
    battle.updatedAt = new Date(at + 180000);
    battle.extraState.replayCapturedAt = at;
    battle.usersEffects = [
      makeEffect(
        "increasestat",
        { power: 20, powerPerLevel: 0, rounds: undefined },
        {
          id: "meal",
          targetId: "hero",
          fromType: "item",
          timedBuffExpiresAt: at + 60000,
        },
      ),
      makeEffect(
        "increasemaxpools",
        {
          power: 20,
          calculation: "percentage",
          poolsAffected: ["Health"],
          rounds: undefined,
        },
        {
          id: "raid",
          targetId: "hero",
          fromType: "item",
          timedBuffExpiresAt: at + 60000,
        },
      ),
      makeEffect(
        "increasestat",
        { power: 50, rounds: undefined },
        {
          id: "expired",
          targetId: "hero",
          fromType: "item",
          timedBuffExpiresAt: at - 1,
        },
      ),
    ];
    const start = entry(-1, {
      format: 2,
      kind: "start",
      state: captureBattleReplay(battle),
    });
    const recorder = createBattleReplayRecorder(battle);
    battle.usersState[0]!.curHealth = 50;
    const first = entry(1, recorder.record(battle, 1));
    now = at + 90000;
    recorder.finish(battle, false);
    expect(battle.extraState.replayCapturedAt).toBe(at);

    // A new request loads the saved battle after the real buff deadline.
    now = at + 120000;
    // Lobby readiness can save updatedAt without recording another frame.
    battle.updatedAt = new Date(now);
    const nextRecorder = createBattleReplayRecorder(battle);
    const expired = entry(2, nextRecorder.record(battle, 2));
    nextRecorder.finish(battle, true);
    expect(battle.extraState.replayCapturedAt).toBe(now);
    expect(stored(expired.replay)).toEqual({
      format: 2,
      kind: "step",
      previousVersion: 1,
      complete: true,
      effects: {
        meal: { set: { rounds: 0 } },
        raid: { set: { rounds: 0 } },
      },
    });
    const persisted = stored([start, first, expired]);
    const getMaxPools = createCombatMaxPoolCache();
    for (now of [at - 120000, at, at + 86400000]) {
      const frames = rebuildBattleReplay(persisted)!;
      expect(frames.map((frame) => frame.usersEffects.map(isEffectActive))).toEqual([
        [true, true, false],
        [true, true, false],
        [false, false, false],
      ]);
      for (const [index, frame] of frames.entries()) {
        const user = frame.usersState[0]!;
        const max = index < 2 ? 120 : 100;
        expect(getEffectiveMaxPool(user, frame.usersEffects, "Health")).toBe(max);
        expect(getMaxPools(user, frame, frame.usersEffects).health).toBe(max);
      }
    }
    expect(battle.usersEffects[0]!.timedBuffExpiresAt).toBe(at + 60000);
    expect(battle.usersEffects[0]!.rounds).toBeUndefined();
    expect(JSON.stringify(persisted)).not.toContain("timedBuffExpiresAt");
    expect(JSON.stringify(persisted)).not.toContain("replayCapturedAt");
    expect(stored(first.replay)).toEqual({
      format: 2,
      kind: "step",
      previousVersion: -1,
      users: { hero: { set: { curHealth: 50 } } },
    });
  } finally {
    clock.mockRestore();
  }
});

it("keeps timed meal potency additive and distinct after replay capture", () => {
  const at = Date.now();
  const battle = setup();
  battle.usersEffects = [
    makeEffect(
      "increasepotency",
      { power: 5, rounds: undefined, affectedTag: ["damage"] },
      { id: "skill", targetId: "hero", fromType: "skill" },
    ),
    ...[2, 3].map((power, i) =>
      makeEffect(
        "increasepotency",
        { power, rounds: undefined, affectedTag: ["damage"] },
        {
          id: `meal-${i}`,
          targetId: "hero",
          fromType: "item",
          timedBuffExpiresAt: at + 60000,
        },
      ),
    ),
  ];
  const live = getPotencyDisplayScopes(battle.usersEffects, "hero");
  expect(live[0]?.power).toBe(10);
  const captured = stored(captureBattleReplay(battle, at));
  expect(getPotencyDisplayScopes(captured.usersEffects, "hero")).toEqual(live);
  expect(captured.usersEffects.filter((effect) => effect.isTimedBuff)).toHaveLength(2);
});

it("stores only changed properties and omits unchanged battle and gear fields", () => {
  const battle = setup();
  battle.usersEffects = [
    makeEffect("shield", { power: 100, rounds: 3 }, { id: "shield", targetId: "hero" }),
  ];
  const state = captureBattleReplay(battle);
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[0]!.curHealth = 0;
  battle.usersEffects[0]!.rounds = 2;
  const record = stored(recorder.record(battle, 1));
  expect(record).toEqual({
    format: 2,
    kind: "step",
    previousVersion: -1,
    users: { hero: { set: { curHealth: 0 } } },
    effects: { shield: { set: { rounds: 2 } } },
  });
  const frames = rebuildBattleReplay(
    stored([entry(-1, { format: 2, kind: "start", state }), entry(1, record)]),
  );
  expect(frames?.[1]?.usersState[0]?.curHealth).toBe(0);
  expect(frames?.[1]?.usersEffects[0]?.power).toBe(100);
  expect(frames?.[1]?.usersEffects[0]?.rounds).toBe(2);
  expect(frames?.[0]?.usersState[0]?.curHealth).toBe(73);
  expect(stored(recorder.record(battle, 2))).toEqual({
    format: 2,
    kind: "step",
    previousVersion: 1,
  });
});

it("preserves clearing, nulls, false and empty nested values through saved JSON", () => {
  const battle = setup();
  const hero = battle.usersState[0]!;
  hero.spriteAction = { id: "strike", animation: "slash", longitude: 4, latitude: 3 };
  hero.spriteAnimations = {
    attack: {
      id: "sheet",
      name: "Attack",
      url: "https://example.com/sheet.png",
      smallUrl: null,
      columns: 1,
      rows: 1,
      frameCount: 1,
      fps: 1,
      facing: "left",
    },
  };
  hero.isAutoCombat = true;
  const state = captureBattleReplay(battle);
  const recorder = createBattleReplayRecorder(battle);
  hero.spriteAction = undefined;
  hero.isAutoCombat = false;
  hero.spriteAnimations = {};
  battle.activeUserId = null;
  const first = recorder.record(battle, 1);
  hero.spriteAction = { id: "next", animation: "slash", longitude: 2, latitude: 2 };
  const second = recorder.record(battle, 2);
  const frames = rebuildBattleReplay(
    stored([
      entry(-1, { format: 2, kind: "start", state }),
      entry(1, first),
      entry(2, second),
    ]),
  );
  expect(first).toMatchObject({
    fields: { activeUserId: null },
    users: { hero: { set: { isAutoCombat: false }, unset: ["spriteAction"] } },
  });
  expect(frames?.[0]?.usersState[0]?.spriteAction?.id).toBe("strike");
  expect(frames?.[1]?.usersState[0]?.spriteAction).toBeUndefined();
  expect(frames?.[1]?.usersState[0]?.isAutoCombat).toBe(false);
  expect(frames?.[1]?.usersState[0]?.spriteAnimations).toEqual({});
  expect(frames?.[1]?.activeUserId).toBeNull();
  expect(frames?.[2]?.usersState[0]?.spriteAction?.id).toBe("next");
});

it("patches individual gear totals and removes departed fighters' gear", () => {
  const battle = setup();
  const gear = {
    incDamageGivenFromGear: 12,
    incDamageTakenFromGear: 0,
    drTakenFromGear: 8,
    drGivenFromGear: 0,
    incDamageGivenFromKeystone: 3,
    incDamageTakenFromKeystone: 0,
    drTakenFromKeystone: 2,
    drGivenFromKeystone: 0,
  };
  battle.extraState.preBattleGearModifiers = { hero: { ...gear }, foe: { ...gear } };
  const state = captureBattleReplay(battle);
  const recorder = createBattleReplayRecorder(battle);
  battle.extraState.preBattleGearModifiers.hero!.drTakenFromGear = 0;
  battle.usersState.pop();
  const record = stored(recorder.record(battle, 1));
  expect(record).toMatchObject({
    gear: { hero: { set: { drTakenFromGear: 0 } }, foe: null },
    users: { foe: null },
  });
  const frames = rebuildBattleReplay(
    stored([entry(-1, { format: 2, kind: "start", state }), entry(1, record)]),
  );
  expect(frames?.[1]?.extraState.preBattleGearModifiers?.hero).toEqual({
    ...gear,
    drTakenFromGear: 0,
  });
  expect(frames?.[1]?.extraState.preBattleGearModifiers?.foe).toBeUndefined();
  expect(frames?.[0]?.extraState.preBattleGearModifiers?.foe).toEqual(gear);
});

it("persists public catalog changes only while their fighters are visible", () => {
  const battle = setup();
  Object.assign(battle.usersState[0]!, { villageId: "home", clanId: "home-clan" });
  battle.extraState.villages = {
    home: { ...(tableDefaults(village) as Village), id: "home", hexColor: "#123456" },
    wave: { ...(tableDefaults(village) as Village), id: "wave", hexColor: "#abcdef" },
  };
  battle.extraState.clans = {
    "home-clan": {
      ...(tableDefaults(clan) as Clan),
      id: "home-clan",
      image: "home.png",
    },
    "wave-clan": {
      ...(tableDefaults(clan) as Clan),
      id: "wave-clan",
      image: "wave.png",
    },
  };
  const start = entry(-1, {
    format: 2,
    kind: "start",
    state: captureBattleReplay(battle),
  });
  expect(start.replay).toMatchObject({
    state: {
      extraState: {
        villages: { home: { id: "home", hexColor: "#123456" } },
        clans: { "home-clan": { id: "home-clan", image: "home.png" } },
      },
    },
  });
  expect(JSON.stringify(start)).not.toContain("wave");
  const recorder = createBattleReplayRecorder(battle);
  const arrival = entry(1, recorder.record(battle, 1));
  battle.usersState.push(
    makeBattleUser("wave-fighter", { villageId: "wave", clanId: "wave-clan" }),
  );
  battle.extraState.villages.home!.hexColor = "#654321";
  battle.extraState.clans["home-clan"]!.image = "changed.png";
  recorder.finish(battle, false);
  const nextRecorder = createBattleReplayRecorder(battle);
  battle.usersState.pop();
  const departure = entry(2, nextRecorder.record(battle, 2));
  const frames = rebuildBattleReplay(stored([start, arrival, departure]))!;
  expect(frames[1]?.extraState.villages).toEqual({
    home: { id: "home", hexColor: "#654321" },
    wave: { id: "wave", hexColor: "#abcdef" },
  });
  expect(frames[1]?.extraState.clans).toEqual({
    "home-clan": { id: "home-clan", image: "changed.png" },
    "wave-clan": { id: "wave-clan", image: "wave.png" },
  });
  expect(frames[2]?.extraState.villages).toEqual({
    home: { id: "home", hexColor: "#654321" },
  });
  expect(frames[2]?.extraState.clans).toEqual({
    "home-clan": { id: "home-clan", image: "changed.png" },
  });
  expect(frames[0]?.extraState.villages).toEqual({
    home: { id: "home", hexColor: "#123456" },
  });
  expect(frames[0]?.extraState.clans).toEqual({
    "home-clan": { id: "home-clan", image: "home.png" },
  });
});

it("drops provisional changes reverted before settlement and preserves unchanged references", () => {
  const battle = setup();
  const state = captureBattleReplay(battle);
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[0]!.curHealth = 1;
  const record = recorder.record(battle, 1);
  battle.usersState[0]!.curHealth = 73;
  recorder.finish(battle, false);
  expect(stored(record)).toEqual({ format: 2, kind: "step", previousVersion: -1 });
  const frames = rebuildBattleReplay([
    entry(-1, { format: 2, kind: "start", state }),
    entry(1, stored(record)),
  ]);
  expect(frames?.[1]?.usersState).toBe(frames?.[0]?.usersState);
  expect(frames?.[1]?.extraState).toBe(frames?.[0]?.extraState);
});

describe("saved battle replay", () => {
  it("preserves starting current HP, positions and passives without exposing private state", () => {
    const battle = setup();
    battle.usersEffects = [
      makeEffect(
        "increasedamagegiven",
        { power: 10, rounds: 10 },
        {
          targetId: "hero",
          creatorId: "hero",
          fromType: "armor",
          actionId: "private-item",
          highestGenerals: ["strength"],
        },
      ),
    ];
    const snapshot = captureBattleReplay(battle);
    expect(snapshot.usersState[0]?.curHealth).toBe(73);
    expect(snapshot.usersState[0]?.longitude).toBe(3);
    expect(snapshot.usersState[0]?.maxHealth).toBe(100);
    expect(snapshot.usersState[0]?.jutsus).toBeUndefined();
    expect(snapshot.usersState[0]?.highestGenerals).toBeUndefined();
    expect(snapshot.usersEffects[0]?.highestGenerals).toBeUndefined();
    expect(snapshot.usersEffects[0]?.actionId).not.toBe("private-item");
    expect(snapshot.extraState.jutsus).toEqual({});
    expect(snapshot.extraState.aiProfiles).toEqual({});
  });

  it("reproduces actual Clear and Cleanse state, preserving village effects and prior frames", () => {
    const battle = setup();
    battle.usersEffects = [
      makeEffect(
        "increasedamagegiven",
        { power: 20, rounds: 5 },
        { id: "buff", targetId: "hero", fromType: "jutsu" },
      ),
      makeEffect("stun", { rounds: 2 }, { id: "stun", targetId: "hero" }),
      makeEffect(
        "decreasedamagetaken",
        { power: 5, rounds: 5 },
        { id: "village", targetId: "hero", fromType: "village" },
      ),
    ];
    const start: BattleReplayRecord = {
      format: 2,
      kind: "start",
      state: captureBattleReplay(battle),
    };
    const recorder = createBattleReplayRecorder(battle);
    const target = battle.usersState[0]!;
    clear(
      makeEffect("clear", { power: 100 }, { targetId: "hero", isNew: true }),
      battle.usersEffects,
      target,
    );
    const cleared = recorder.record(battle, 1);
    cleanse(
      makeEffect("cleanse", { power: 100 }, { targetId: "hero", isNew: true }),
      battle.usersEffects,
      target,
    );
    const cleansed = recorder.record(battle, 2);
    const frames = rebuildBattleReplay([
      entry(2, cleansed),
      entry(-1, start),
      entry(1, cleared),
    ])!;
    expect(frames).toHaveLength(3);
    expect(frames[0]?.usersEffects.map((effect) => effect.rounds)).toEqual([5, 2, 5]);
    expect(frames[1]?.usersEffects.map((effect) => effect.rounds)).toEqual([0, 2, 5]);
    expect(frames[2]?.usersEffects.map((effect) => effect.rounds)).toEqual([0, 0, 5]);
  });

  it("records mutable shield power, durations, summon arrival/removal and knockout exactly", () => {
    const battle = setup();
    battle.usersEffects = [
      makeEffect("shield", { power: 100, rounds: 3 }, { targetId: "hero" }),
    ];
    const start: BattleReplayRecord = {
      format: 2,
      kind: "start",
      state: captureBattleReplay(battle),
    };
    const recorder = createBattleReplayRecorder(battle);
    battle.usersEffects[0]!.power = 25;
    battle.usersEffects[0]!.rounds = 2;
    battle.usersState.push(
      makeBattleUser("summon", { isSummon: true, controllerId: "hero" }),
    );
    battle.usersState[0]!.longitude = 7;
    const first = recorder.record(battle, 1);
    battle.usersEffects = [];
    battle.usersState = battle.usersState.filter((user) => user.userId !== "summon");
    battle.usersState[0]!.curHealth = 0;
    const second = recorder.record(battle, 2);
    const frames = rebuildBattleReplay([
      entry(-1, start),
      entry(1, first),
      entry(2, second),
    ])!;
    expect(frames[0]?.usersEffects[0]?.power).toBe(100);
    expect(frames[1]?.usersEffects[0]?.power).toBe(25);
    expect(frames[1]?.usersEffects[0]?.rounds).toBe(2);
    expect(frames[1]?.usersState).toHaveLength(3);
    expect(frames[2]?.usersState).toHaveLength(2);
    expect(frames[2]?.usersState[0]?.curHealth).toBe(0);
    expect(frames[2]?.usersEffects).toEqual([]);
    expect(frames[1]?.usersState[0]?.curHealth).toBe(73);
  });

  it("refuses legacy, expired, missing and unsupported recordings", () => {
    expect(rebuildBattleReplay([])).toBeNull();
    expect(rebuildBattleReplay([entry(1, null)])).toBeNull();
    const start: BattleReplayRecord = {
      format: 2,
      kind: "start",
      state: captureBattleReplay(setup()),
    };
    expect(rebuildBattleReplay([entry(-1, start), entry(1, null)])).toBeNull();
    expect(
      rebuildBattleReplay([
        entry(-1, { ...start, format: 1 } as unknown as BattleReplayRecord),
      ]),
    ).toBeNull();
  });
});

it("stores and replays numeric gear totals without private loadouts", () => {
  const battle = setup();
  battle.extraState.preBattleGearModifiers = {
    hero: {
      incDamageGivenFromGear: 12,
      incDamageTakenFromGear: 0,
      drTakenFromGear: 8,
      drGivenFromGear: 0,
      incDamageGivenFromKeystone: 3,
      incDamageTakenFromKeystone: 0,
      drTakenFromKeystone: 2,
      drGivenFromKeystone: 0,
    },
  };
  const state = captureBattleReplay(battle);
  const recorder = createBattleReplayRecorder(battle);
  battle.extraState.preBattleGearModifiers.hero!.incDamageGivenFromGear = 20;
  const frames = rebuildBattleReplay([
    entry(-1, { format: 2, kind: "start", state }),
    entry(1, recorder.record(battle, 1)),
  ]);
  expect(
    frames?.[0]?.extraState.preBattleGearModifiers?.hero?.incDamageGivenFromGear,
  ).toBe(12);
  expect(
    frames?.[1]?.extraState.preBattleGearModifiers?.hero?.incDamageGivenFromGear,
  ).toBe(20);
});

it("rejects a missing whole action and marks a saved prefix as incomplete", () => {
  const battle = setup();
  const start = entry(-1, {
    format: 2,
    kind: "start",
    state: captureBattleReplay(battle),
  });
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[0]!.curHealth = 50;
  const first = entry(1, recorder.record(battle, 1));
  battle.usersState[0]!.curHealth = 0;
  const second = entry(2, recorder.record(battle, 2));
  recorder.finish(battle, true);
  expect(rebuildBattleReplay([start, second])).toBeNull();
  expect(first.replay).toMatchObject({ kind: "step", previousVersion: -1 });
  expect(
    first.replay && "complete" in first.replay ? first.replay.complete : false,
  ).not.toBe(true);
  expect(second.replay).toMatchObject({ kind: "step", complete: true });
});

it("finishes the final action with ordinary wave arrivals and expired visuals", () => {
  const battle = setup();
  battle.groundEffects = [makeEffect("visual", {}, { id: "old-visual" })];
  const start = entry(-1, {
    format: 2,
    kind: "start",
    state: captureBattleReplay(battle),
  });
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[1]!.curHealth = 0;
  const action = entry(1, recorder.record(battle, 1));
  battle.usersState.push(makeBattleUser("next-wave", { curHealth: 200 }));
  battle.usersEffects.push(
    makeEffect(
      "increasedamagegiven",
      { power: 15, rounds: 5 },
      { targetId: "next-wave", id: "next-passive" },
    ),
  );
  battle.groundEffects = [];
  recorder.finish(battle, false);
  const frames = rebuildBattleReplay([start, action]);
  expect(frames?.[1]?.usersState.map((user) => user.userId)).toEqual([
    "hero",
    "foe",
    "next-wave",
  ]);
  expect(frames?.[1]?.usersEffects.map((effect) => effect.id)).toEqual([
    "next-passive",
  ]);
  expect(frames?.[1]?.groundEffects).toEqual([]);
  expect(frames?.[0]?.usersState).toHaveLength(2);
});

it("records only visible hit numbers in log order, including overkill", () => {
  const battle = setup();
  const recorder = createBattleReplayRecorder(battle);
  battle.usersState[0]!.hidden = true;
  battle.usersState[1]!.curHealth = 0;
  const action = { name: "Flame", type: "jutsu" as const, image: "", apCost: 80 };
  const lines = ["hero", "foe", "absent", "foe"].map((userId, index) => ({
    txt: "Damage",
    color: "red" as const,
    hp: { userId, amount: index === 3 ? -4.02 : -120.7 },
  }));
  const step = recorder.record(battle, 1, action, lines);
  recorder.finish(battle, true);
  expect(stored(step)).toMatchObject({
    complete: true,
    hits: [
      { userId: "foe", amount: -121 },
      { userId: "foe", amount: -4 },
    ],
  });
  expect(stored(recorder.record(battle, 2, undefined, lines))).not.toHaveProperty(
    "hits",
  );
});
