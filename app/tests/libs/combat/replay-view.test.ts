import { expect, it } from "bun:test";
import {
  fighterDamageModifiers,
  fighterEffectScope,
  fighterEffects,
} from "@/libs/combat/fighterEffects";
import {
  captureBattleReplay,
  captureBattleReplayAction,
  createBattleReplayRecorder,
} from "@/libs/combat/replay";
import {
  replayActionActor,
  replayActionDetails,
  replayFieldBattle,
  replayTimelineEntries,
} from "@/libs/combat/replayView";
import {
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
  makeEffect,
} from "../../setup/combat";

it("keeps the settled winner standing and the defeated original as a tombstone without changing recorded state", () => {
  const winner = makeBattleUser("winner", {
    isOriginal: true,
    leftBattle: true,
    curHealth: 80,
  });
  const loser = makeBattleUser("loser", {
    isOriginal: true,
    leftBattle: true,
    curHealth: 0,
  });
  const excluded = [
    makeBattleUser("fled", { isOriginal: true, leftBattle: true, fledBattle: true }),
    makeBattleUser("old-form", {
      isOriginal: true,
      leftBattle: true,
      risesAgain: true,
    }),
    makeBattleUser("hidden", { isOriginal: true, leftBattle: true, hidden: true }),
    makeBattleUser("summon", { isOriginal: true, isSummon: true, leftBattle: true }),
  ];
  const battle = makeCompleteBattle({ usersState: [winner, loser, ...excluded] });
  const field = replayFieldBattle(battle);
  expect(
    field.usersState.slice(0, 2).map((user) => ({
      id: user.userId,
      left: user.leftBattle,
      health: user.curHealth,
    })),
  ).toEqual([
    { id: "winner", left: false, health: 80 },
    { id: "loser", left: false, health: 0 },
  ]);
  expect(field.usersState.slice(2)).toEqual(excluded);
  expect(battle.usersState.map((user) => user.leftBattle)).toEqual([
    true,
    true,
    true,
    true,
    true,
    true,
  ]);
  expect(replayFieldBattle(field)).toBe(field);
});

it("folds only a completed reward-only tail out of the action timeline while preserving the original log", () => {
  const start = {
    actionId: "start",
    appliedEffects: [],
    replay: {
      format: 2 as const,
      kind: "start" as const,
      state: captureBattleReplay(makeCompleteBattle()),
    },
  };
  const action = {
    actionId: "fireball",
    appliedEffects: [],
    replay: {
      format: 2 as const,
      kind: "step" as const,
      previousVersion: -1,
      users: { loser: { set: { curHealth: 0 } } },
    },
  };
  const cleanup = {
    actionId: "unknown",
    appliedEffects: [],
    replay: {
      format: 2 as const,
      kind: "step" as const,
      previousVersion: 1,
      complete: true,
      users: { loser: { set: { leftBattle: true } } },
    },
  };
  const entries = [start, action, cleanup];
  expect(replayTimelineEntries(entries)).toEqual([start, action]);
  expect(entries).toHaveLength(3);
  expect(entries[2]?.replay).toHaveProperty("complete", true);
  expect(
    replayTimelineEntries([
      start,
      action,
      { ...cleanup, replay: { ...cleanup.replay, complete: false } },
    ]),
  ).toHaveLength(3);
  for (const replay of [
    { ...cleanup.replay, fields: { round: 2 } },
    { ...cleanup.replay, users: { loser: { set: { curHealth: 0 } } } },
    { ...cleanup.replay, users: { loser: null } },
    { ...cleanup.replay, ground: { visual: null } },
  ])
    expect(replayTimelineEntries([start, action, { ...cleanup, replay }])).toHaveLength(
      3,
    );
});

it("keeps delayed, expired, sealed and instant effects distinct without reading future frames", () => {
  const active = makeEffect(
    "increasedamagegiven",
    { power: 20, calculation: "percentage", rounds: 2 },
    { id: "active", targetId: "hero", isNew: false, castThisRound: false },
  );
  const delayed = { ...active, id: "delayed", isNew: true, castThisRound: true };
  const instant = {
    ...delayed,
    id: "instant",
    fromType: "jutsu" as const,
    instant: true,
  };
  const expired = { ...active, id: "expired", rounds: 0 };
  const foe = { ...active, id: "foe", targetId: "foe" };
  const battle = makeCompleteBattle({
    usersState: [makeBattleUser("hero")],
    usersEffects: [active, delayed, instant, expired, foe],
  });
  const groups = fighterEffects(battle.usersEffects, "hero");
  expect(groups.active.buffs.map((e) => e.id)).toEqual(["active", "instant"]);
  expect(groups.pending.map((e) => e.id)).toEqual(["delayed"]);
  expect(groups.active.debuffs).toEqual([]);
  expect(battle.usersEffects).toHaveLength(5);
});

it("separates recorded passive sources from casts regardless of duration", () => {
  const base = makeEffect(
    "increaseheal",
    { power: 20, calculation: "percentage", rounds: 30 },
    { targetId: "hero", isNew: false, castThisRound: false },
  );
  const passiveSources = [
    "armor",
    "accessory",
    "keystone",
    "bloodline",
    "skill",
    "village",
    "ranked",
    "elementalMastery",
  ] as const;
  const activeSources = [
    "jutsu",
    "item",
    "basic",
    "sageMode",
    "sageModeAfter",
    "quest",
    undefined,
  ] as const;
  const effects = [
    ...passiveSources.map((fromType, index) => ({
      ...base,
      id: fromType,
      fromType,
      rounds: index ? 1 : 30,
    })),
    ...activeSources.map((fromType) => ({
      ...base,
      id: fromType ?? "unknown",
      fromType,
    })),
    { ...base, id: "expired", fromType: "armor" as const, rounds: 0 },
    { ...base, id: "foe", targetId: "foe" },
    makeEffect(
      "visual",
      { rounds: 30 },
      { id: "visual", targetId: "hero", fromType: "armor", isNew: false },
    ),
    { ...base, id: "pending-passive", fromType: "armor" as const, isNew: true },
    makeEffect(
      "decreaseheal",
      { rounds: 2 },
      {
        id: "passive-debuff",
        targetId: "hero",
        fromType: "bloodline",
        isNew: false,
        castThisRound: false,
      },
    ),
    makeEffect(
      "clearprevent",
      { rounds: 2 },
      {
        id: "passive-other",
        targetId: "hero",
        fromType: "armor",
        isNew: false,
        castThisRound: false,
      },
    ),
  ];
  const battle = makeCompleteBattle({ usersEffects: effects });
  const groups = fighterEffects(battle.usersEffects, "hero");
  expect(groups.passive.buffs.map(({ id }) => id)).toEqual(
    passiveSources.filter((type) => type !== "skill"),
  );
  expect(groups.passive.skills.map(({ id }) => id)).toEqual(["skill"]);
  expect(groups.active.buffs.map(({ id }) => id)).toEqual(
    activeSources.map((source) => source ?? "unknown"),
  );
  expect(groups.passive.debuffs.map(({ id }) => id)).toEqual(["passive-debuff"]);
  expect(groups.passive.other.map(({ id }) => id)).toEqual(["passive-other"]);
  expect(groups.pending.map(({ id }) => id)).toEqual(["pending-passive"]);
  expect(battle.usersEffects).toBe(effects);
});

it("totals active percentage points with frozen gear and preserves conditional scopes", () => {
  const effect = (
    id: string,
    type: "increasedamagegiven" | "decreasedamagetaken",
    power: number,
  ) =>
    makeEffect(
      type,
      { power, calculation: "percentage", rounds: 2 },
      { id, targetId: "hero", isNew: false, castThisRound: false },
    );
  const given = effect("given", "increasedamagegiven", 25);
  const conditional = { ...given, id: "fire", elements: ["Fire" as const], power: 10 };
  const sealed = { ...given, id: "sealed", fromType: "bloodline" as const, power: 90 };
  const seal = makeEffect(
    "seal",
    { rounds: 2 },
    { id: "seal", targetId: "hero", isNew: false, castThisRound: false },
  );
  const battle = makeCompleteBattle({
    usersEffects: [
      given,
      conditional,
      sealed,
      seal,
      effect("taken", "decreasedamagetaken", 30),
      { ...given, id: "pending", isNew: true, power: 80 },
      { ...given, id: "expired", rounds: 0, power: 80 },
    ],
  });
  battle.extraState.preBattleGearModifiers = {
    hero: {
      incDamageGivenFromGear: 12,
      incDamageGivenFromKeystone: 3,
      drGivenFromGear: 5,
      drGivenFromKeystone: 0,
      incDamageTakenFromGear: 0,
      incDamageTakenFromKeystone: 2,
      drTakenFromGear: 10,
      drTakenFromKeystone: 0,
    },
  };
  expect(
    fighterDamageModifiers(
      battle.usersEffects.filter((effect) => effect.targetId === "hero"),
      battle.extraState.preBattleGearModifiers?.hero,
    ),
  ).toEqual({
    deals: { increase: 50, reduction: 5 },
    takes: { increase: 2, reduction: 40 },
  });
  expect(fighterEffectScope(conditional)).toContain("Fire");
});

it("archives only the performed public action and retains its exact AP cost through settlement", () => {
  const action = makeCombatAction({
    name: "Frozen flame",
    image: "https://example.com/flame.png",
    actionCostPerc: 20,
  });
  const publicAction = captureBattleReplayAction(action, 35);
  expect(publicAction).toEqual({
    name: action.name,
    image: action.image,
    type: action.type,
    apCost: 35,
  });
  expect(Object.keys(publicAction!)).toEqual(["name", "image", "type", "apCost"]);
  expect(captureBattleReplayAction({ ...action, hidden: true }, 35)).toBeUndefined();
  expect(captureBattleReplayAction(action, 35, true)).toBeUndefined();
  for (const type of ["jutsu", "item"] as const) {
    expect(
      captureBattleReplayAction(
        { ...action, type, data: { hidden: true } as NonNullable<typeof action.data> },
        35,
      ),
    ).toBeUndefined();
  }
  const battle = makeCompleteBattle();
  const recorder = createBattleReplayRecorder(battle);
  const record = recorder.record(battle, 1, publicAction);
  action.name = "Changed content";
  recorder.finish(battle, true);
  expect(record.kind === "step" && record.action?.name).toBe("Frozen flame");
  expect(
    replayActionDetails({
      actionId: action.id,
      description: "Cast",
      replay: JSON.parse(JSON.stringify(record)),
    }).apCost,
  ).toBe(35);
});

it("uses public historical text without inventing an AP cost or requiring private loadouts", () => {
  expect(
    replayActionDetails({
      actionId: "missing",
      description: "<b>Old action</b>. It is now Rival's turn.",
      replay: null,
    }),
  ).toEqual({ name: "Old action", image: undefined, apCost: undefined });
  expect(
    replayActionDetails({
      actionId: "basicAttack",
      description: "Strike",
      replay: null,
    }).image,
  ).toBeTruthy();
});

it("resolves missing historical art from the public catalog without replacing recorded metadata or inventing AP", () => {
  const legacy = {
    actionId: "missing",
    description: "Legacy cast",
    replay: null,
    actionImage: "https://example.com/public.png",
  };
  expect(replayActionDetails(legacy)).toEqual({
    name: "Legacy cast",
    image: legacy.actionImage,
    apCost: undefined,
  });
  const action = {
    name: "Recorded cast",
    image: "https://example.com/recorded.png",
    type: "jutsu" as const,
    apCost: 17,
  };
  expect(
    replayActionDetails({
      ...legacy,
      replay: { format: 2, kind: "step", previousVersion: 0, action },
    }),
  ).toEqual(action);
});

it("separates a historical action name from its public cast description while preserving colons in names", () => {
  expect(
    replayActionDetails(
      {
        actionId: "missing",
        description:
          "Godstorm Mantle: Tempest: <b>Hero</b> channels lightning. It is now Rival's turn.",
        replay: null,
      },
      "Hero",
    ),
  ).toEqual({ name: "Godstorm Mantle: Tempest", image: undefined, apCost: undefined });
});

it("keeps actor-independent item descriptions out of historical action names", () => {
  const entry = {
    actionId: "smoke-bomb",
    description:
      "Elite Smoke Bomb: A blast of smoke covers the battlefield, obscuring everyone inside. on D4. It is now Rival's turn.",
    replay: null,
  };
  for (const actor of ["Zak", undefined]) {
    expect(replayActionDetails(entry, actor).name).toBe("Elite Smoke Bomb");
  }
});

it("keeps a removed action owner's public identity while respecting a currently hidden fighter", () => {
  const actor = makeBattleUser("summon", {
    username: "Recorded summon",
    isSummon: true,
  });
  const before = makeCompleteBattle({ usersState: [actor] });
  const after = { ...before, usersState: [] };
  expect(replayActionActor(after, before, actor.userId)?.username).toBe(
    "Recorded summon",
  );
  expect(
    replayActionActor(
      { ...after, usersState: [{ ...actor, hidden: true }] },
      before,
      actor.userId,
    ),
  ).toBeUndefined();
});

it("classifies a resolved casting-round seal as current while other delayed effects wait", () => {
  const seal = makeEffect(
    "seal",
    { rounds: 2 },
    { id: "resolved-seal", targetId: "hero", isNew: false, castThisRound: true },
  );
  const delayed = makeEffect(
    "increasedamagetaken",
    { power: 20, rounds: 2 },
    { id: "delayed", targetId: "hero", isNew: false, castThisRound: true },
  );
  const freshSeal = { ...seal, id: "unresolved-seal", isNew: true };
  const groups = fighterEffects([seal, delayed, freshSeal], "hero");
  expect(groups.active.debuffs.map(({ id }) => id)).toEqual(["resolved-seal"]);
  expect(groups.pending.map(({ id }) => id)).toEqual(["delayed", "unresolved-seal"]);
});

it("retains hidden flags at the public capture boundary", () => {
  const battle = makeCompleteBattle({
    usersState: [makeBattleUser("secret", { hidden: true })],
  });
  expect(captureBattleReplay(battle).usersState[0]?.hidden).toBe(true);
});
