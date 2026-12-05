import { expect, it } from "bun:test";
import {
  captureBattleReplayAction,
  createBattleReplayRecorder,
} from "@/libs/combat/replay";
import {
  replayActionActor,
  replayActionDetails,
  replayDamageModifiers,
  replayEffectScope,
  replayFighterEffects,
} from "@/libs/combat/replayView";
import {
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
  makeEffect,
} from "../../setup/combat";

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
  const groups = replayFighterEffects(battle, "hero");
  expect(groups.buffs.map((e) => e.id)).toEqual(["active", "instant"]);
  expect(groups.pending.map((e) => e.id)).toEqual(["delayed"]);
  expect(groups.debuffs).toEqual([]);
  expect(battle.usersEffects).toHaveLength(5);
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
  expect(replayDamageModifiers(battle, "hero")).toEqual({
    deals: { increase: 50, reduction: 5 },
    takes: { increase: 2, reduction: 40 },
  });
  expect(replayEffectScope(conditional)).toContain("Fire");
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
