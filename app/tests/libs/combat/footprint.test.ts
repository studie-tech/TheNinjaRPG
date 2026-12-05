import { describe, expect, it, vi } from "bun:test";
import { getTargetUser, insertAction } from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import { advanceEncounterWave } from "@/libs/combat/encounters";
import {
  canPlaceCombatant,
  combatFootprintDistance,
  combatFootprintTiles,
  occupiesCombatTile,
  planCombatPlacements,
} from "@/libs/combat/footprint";
import { rollStartingGroundEffects } from "@/libs/combat/initiation";
import {
  allocateBattleSpawnLocations,
  getBattleSpawnLocations,
} from "@/libs/combat/participants";
import { applyEffects } from "@/libs/combat/process";
import { move, redirection } from "@/libs/combat/tags";
import { placeTutorialOpponentsNearby } from "@/libs/combat/tutorialPlacement";
import { getTutorialCombatTile } from "@/libs/combat/tutorialTile";
import { findUser, getAffectedTiles, getBattleGrid } from "@/libs/combat/util";
import {
  combatActorParts,
  combatFrameBounds,
} from "@/libs/rendering/scenes/combatActors";
import { shuffle } from "@/utils/array";
import { aleaUint32, secureRandomInt } from "@/utils/math";
import { insertAiSchema } from "@/validators/aiInput";
import { DamageTag, MoveTag, SummonTag, WoundTag } from "@/validators/combat";
import {
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
  makeEffect,
} from "../../setup/combat";
import { makeSummonTemplate } from "./helpers/summon";

const giant = (radius = 1, col = 6, row = 4) =>
  makeBattleUser("giant", {
    isAi: true,
    isOriginal: true,
    direction: "right",
    longitude: col,
    latitude: row,
    battleFootprintRadius: radius,
    effects: [],
    avatar: "https://example.com/giant.png",
  });
const fight = (radius = 1) =>
  makeCompleteBattle({
    width: 14,
    height: 10,
    round: 1,
    activeUserId: "hero",
    createdAt: new Date(0),
    usersState: [
      makeBattleUser("hero", {
        direction: "left",
        longitude: 3,
        latitude: 4,
        effects: [],
      }),
      giant(radius),
    ],
  });
const strike = (
  target: "OPPONENT" | "GROUND" = "OPPONENT",
  method: "SINGLE" | "AOE_SPIRAL_SHOOT" = "SINGLE",
  range = 10,
) =>
  makeCombatAction({
    id: "strike",
    target,
    method,
    range,
    effects: [
      DamageTag.parse({
        power: 100,
        calculation: "static",
        rounds: 0,
        friendlyFire: "ALL",
      }),
    ],
  });
const movement = () =>
  makeCombatAction({
    id: "move",
    target: "EMPTY_GROUND",
    range: 1,
    method: "SINGLE",
    effects: [MoveTag.parse({})],
  });

// These scenarios use the same insertion and resolution functions as human and AI turns.
describe("AI battlefield footprints", () => {
  it.each([4, 5])("uses full 1/7/19-cell hexagons in column %s", (col) => {
    for (const [radius, count] of [
      [0, 1],
      [1, 7],
      [2, 19],
    ])
      expect(combatFootprintTiles(giant(radius, col))).toHaveLength(count!);
    expect(
      combatFootprintTiles({
        longitude: col,
        latitude: 4,
        isAi: false,
        battleFootprintRadius: 2,
      }),
    ).toHaveLength(1);
    expect(
      combatFootprintTiles({ longitude: col, latitude: 4, isAi: true }),
    ).toHaveLength(1);
  });

  it("validates staff radius as a bounded integer", () => {
    const schema = insertAiSchema.shape.battleFootprintRadius;
    for (const value of [-1, 0.5, 3, "oops"])
      expect(schema.safeParse(value).success).toBe(false);
    expect(schema.parse("2")).toBe(2);
    expect(schema.parse(undefined)).toBe(0);
  });

  it("resolves outer occupied cells for every character target category", () => {
    const battle = fight();
    const boss = battle.usersState[1]!;
    const tile = getBattleGrid(1, battle).getHex({ col: 5, row: 4 })!;
    expect(findUser(battle.usersState, tile.col, tile.row)).toBe(boss);
    for (const target of ["OPPONENT", "CHARACTER", "OTHER_USER"] as const)
      expect(getTargetUser(battle.usersState, target, tile, "hero")).toBe(boss);
    expect(getTargetUser(battle.usersState, "ALLY", tile, "hero")).toBeUndefined();
    expect(getTargetUser(battle.usersState, "SELF", tile, "giant")).toBe(boss);
    boss.fledBattle = true;
    expect(findUser(battle.usersState, tile.col, tile.row)).toBeUndefined();
  });

  it.each(["OPPONENT", "GROUND"] as const)(
    "applies one %s AoE hit per tag, rather than one per occupied cell",
    (target) => {
      const baseline = fight(2);
      insertAction({
        battle: baseline,
        grid: getBattleGrid(1, baseline),
        action: strike(target),
        actorId: "hero",
        longitude: 5,
        latitude: 4,
      });
      const once =
        5000 -
        applyEffects(baseline, "hero").newBattle.usersState.find(
          (user) => user.userId === "giant",
        )!.curHealth;
      const battle = fight(2);
      const action = strike(target, "AOE_SPIRAL_SHOOT");
      action.effects.push(structuredClone(action.effects[0]!));
      expect(
        insertAction({
          battle,
          grid: getBattleGrid(1, battle),
          action,
          actorId: "hero",
          longitude: 5,
          latitude: 4,
        }),
      ).toBe(true);
      const { newBattle } = applyEffects(battle, "hero");
      expect(
        newBattle.usersState.find((user) => user.userId === "giant")?.curHealth,
      ).toBe(5000 - 2 * once);
    },
  );

  it.each([0, 1, 2])(
    "excludes the caster's full radius-%s footprint from spiral previews and damage",
    (radius) => {
      for (const methodSize of [undefined, { x: 1, y: 1 }]) {
        const battle = fight(radius);
        const [hero, boss] = battle.usersState;
        hero!.longitude = boss!.longitude - radius - 1;
        const grid = getBattleGrid(1, battle);
        const action = { ...strike("GROUND", "AOE_SPIRAL_SHOOT", 1), methodSize };
        const preview = getAffectedTiles({
          a: grid.getHex({ col: boss!.longitude, row: boss!.latitude })!,
          b: grid.getHex({ col: hero!.longitude, row: hero!.latitude })!,
          action,
          grid,
          users: battle.usersState,
          ground: [],
          userId: "giant",
          preview: true,
        });
        expect(preview.green.size).toBeGreaterThan(0);
        for (const tile of preview.green)
          expect(occupiesCombatTile(boss!, tile.col, tile.row)).toBe(false);
        expect(
          insertAction({
            battle,
            grid,
            action,
            actorId: "giant",
            longitude: hero!.longitude,
            latitude: hero!.latitude,
          }),
        ).toBe(true);
        for (const effect of battle.groundEffects)
          expect(occupiesCombatTile(boss!, effect.longitude, effect.latitude)).toBe(
            false,
          );
        const { newBattle } = applyEffects(battle, "giant");
        expect(
          newBattle.usersState.find((user) => user.userId === "giant")?.curHealth,
        ).toBe(5000);
        expect(
          newBattle.usersState.find((user) => user.userId === "hero")?.curHealth,
        ).toBeLessThan(5000);
      }
    },
  );

  it.each([1, 2])("preserves explicit SELF spiral tags for radius %s", (radius) => {
    const battle = fight(radius);
    const action = strike("GROUND", "AOE_SPIRAL_SHOOT");
    action.effects.push(
      DamageTag.parse({
        target: "SELF",
        power: 100,
        calculation: "static",
        rounds: 0,
        friendlyFire: "ALL",
      }),
    );
    expect(
      insertAction({
        battle,
        grid: getBattleGrid(1, battle),
        action,
        actorId: "giant",
        longitude: 3,
        latitude: 4,
      }),
    ).toBe(true);
    expect(
      battle.usersEffects.filter(
        (effect) => effect.type === "damage" && effect.targetId === "giant",
      ),
    ).toHaveLength(1);
    expect(
      applyEffects(battle, "giant").newBattle.usersState.find(
        (user) => user.userId === "giant",
      )?.curHealth,
    ).toBe(4920);
  });

  it("accepts and damages a target at the edge while its center is out of range", () => {
    const battle = fight(2);
    expect(
      insertAction({
        battle,
        grid: getBattleGrid(1, battle),
        action: strike("OPPONENT", "SINGLE", 1),
        actorId: "hero",
        longitude: 4,
        latitude: 4,
      }),
    ).toBe(true);
    expect(
      applyEffects(battle, "hero").newBattle.usersState.find(
        (user) => user.userId === "giant",
      )?.curHealth,
    ).toBeLessThan(5000);
  });

  it("allows a one-step large AI move even though the destination lies in its own footprint", () => {
    const battle = fight();
    expect(
      insertAction({
        battle,
        grid: getBattleGrid(1, battle),
        action: movement(),
        actorId: "giant",
        longitude: 7,
        latitude: 4,
      }),
    ).toBe(true);
    const moved = applyEffects(battle, "giant").newBattle.usersState.find(
      (user) => user.userId === "giant",
    )!;
    expect(moved.longitude).toBe(7);
    expect(combatFootprintTiles(moved)).toHaveLength(7);
  });

  it("rejects movement when only an outer cell would overlap another fighter, barrier, or field edge", () => {
    const battle = fight();
    const boss = battle.usersState[1]!;
    const blocker = makeBattleUser("blocker", { longitude: 8, latitude: 4 });
    expect(canPlaceCombatant(boss, 7, 4, [boss, blocker], [], battle)).toBe(false);
    expect(
      canPlaceCombatant(
        boss,
        7,
        4,
        [boss],
        [{ type: "barrier", longitude: 8, latitude: 4 }],
        battle,
      ),
    ).toBe(false);
    expect(canPlaceCombatant(boss, 0, 4, [boss], [], battle)).toBe(false);
    const effect = {
      ...makeEffect("move"),
      longitude: 7,
      latitude: 4,
      creatorId: boss.userId,
    };
    move(effect, [], [boss, blocker], [], battle);
    expect(boss.longitude).toBe(6);
  });

  it("never scatters a starting barrier within an AI footprint", () => {
    const boss = giant(2);
    for (const effect of rollStartingGroundEffects(
      [{ id: "rock", type: "STATIC" }],
      { width: 14, height: 10 },
      [boss],
    ))
      expect(occupiesCombatTile(boss, effect.longitude, effect.latitude)).toBe(false);
  });

  it("backtracks to fit two huge AIs and reserves depleted admission participants", () => {
    const users = [giant(2), { ...giant(2), userId: "second", curHealth: 0 }];
    const candidates = [
      [
        { x: 8, y: 4 },
        { x: 8, y: 2 },
      ],
      [{ x: 8, y: 7 }],
    ];
    expect(
      planCombatPlacements(users, candidates, [], { width: 12, height: 10 }),
    ).toEqual([
      { x: 8, y: 2 },
      { x: 8, y: 7 },
    ]);
    for (let run = 0; run < 10; run++) {
      const placements = allocateBattleSpawnLocations(users, () => "right", 12, 10);
      const a = {
        ...users[0]!,
        longitude: placements.get(0)!.x,
        latitude: placements.get(0)!.y,
      };
      const b = {
        ...users[1]!,
        longitude: placements.get(1)!.x,
        latitude: placements.get(1)!.y,
      };
      expect(combatFootprintDistance(a, b)).toBeGreaterThan(0);
    }
  });

  it("fits a crowded mixed-size roster under a blocked-last-fighter shuffle", () => {
    const users = [0, 0, 0, 1, 1, 0, 2, 2].map((radius, index) => ({
      ...giant(radius),
      userId: `arrival-${index}`,
    }));
    const side = (index: number) => (index < 5 ? "left" : "right");
    let draw = 1;
    const source = vi
      .spyOn(crypto, "getRandomValues")
      .mockImplementation((array: Uint32Array) => {
        array[0] = aleaUint32(draw++);
        return array;
      });
    try {
      const candidates = users.map((_, index) =>
        shuffle(getBattleSpawnLocations(12, 10, side(index)), secureRandomInt),
      );
      draw = 1;
      const allocated = allocateBattleSpawnLocations(users, side, 12, 10);
      const planned = planCombatPlacements(users, candidates, [], {
        width: 12,
        height: 10,
      });
      expect(planned).toBeDefined();
      expect([...allocated.values()]).toEqual(planned!);
      const placed = users.map((user, index) => ({
        ...user,
        longitude: allocated.get(index)!.x,
        latitude: allocated.get(index)!.y,
      }));
      for (const [index, user] of placed.entries()) {
        expect(candidates[index]).toContainEqual(allocated.get(index));
        expect(
          canPlaceCombatant(user, user.longitude, user.latitude, placed, [], {
            width: 12,
            height: 10,
          }),
        ).toBe(true);
      }
    } finally {
      source.mockRestore();
    }
  });

  it("counts forward checks within the placement work limit", () => {
    let checks = 0;
    const blocked = {
      get x() {
        checks++;
        return -1;
      },
      y: 1,
    };
    const users = [0, 1, 2].map((index) => ({
      ...giant(0),
      userId: `arrival-${index}`,
    }));
    expect(
      planCombatPlacements(
        users,
        [
          [{ x: 1, y: 1 }],
          [{ x: 2, y: 1 }],
          Array.from({ length: 20_001 }, () => blocked),
        ],
        [],
        { width: 12, height: 10 },
      ),
    ).toBeUndefined();
    expect(checks).toBeLessThan(20_000);
  });

  it("keeps a cramped next wave pending without mutating its fighters, then spawns once space opens", () => {
    const boss = giant(2);
    const blockers = Array.from({ length: 10 }, (_, index) =>
      makeBattleUser(`blocker-${index}`, {
        direction: "left",
        longitude: index % 5,
        latitude: Math.floor(index / 5) * 3,
      }),
    );
    const battle = makeCompleteBattle({
      width: 5,
      height: 5,
      usersState: blockers,
      extraState: {
        encounter: {
          wave: 1,
          waveStartedRound: 0,
          pendingWaves: [{ users: [boss], effects: [], delayRounds: 0 }],
        },
      },
    });
    expect(advanceEncounterWave(battle)).toBe(false);
    expect(boss.longitude).toBe(6);
    expect(battle.extraState.encounter?.pendingWaves).toHaveLength(1);
    battle.usersState = [];
    expect(advanceEncounterWave(battle)).toBe(true);
    expect(
      combatFootprintTiles(boss).every(
        ({ col, row }) => col >= 0 && col < 5 && row >= 0 && row < 5,
      ),
    ).toBe(true);
  });

  it("relocates a large summon to a complete free footprint and prevents overlap with its caster", () => {
    const battle = fight();
    battle.usersState = [
      battle.usersState[0]!,
      {
        ...makeSummonTemplate("large", "Large summon"),
        battleFootprintRadius: 2,
        effects: [],
      },
    ];
    const action = makeCombatAction({
      target: "EMPTY_GROUND",
      range: 10,
      effects: [SummonTag.parse({ aiId: "large", aiHp: 500, rounds: 3, power: 100 })],
    });
    expect(
      insertAction({
        battle,
        grid: getBattleGrid(1, battle),
        action,
        actorId: "hero",
        longitude: 4,
        latitude: 4,
      }),
    ).toBe(true);
    const spawned = applyEffects(battle, "hero").newBattle.usersState.find(
      (user) => user.summonSourceId === "large",
    )!;
    expect(combatFootprintTiles(spawned)).toHaveLength(19);
    expect(combatFootprintDistance(spawned, battle.usersState[0]!)).toBeGreaterThan(0);
  });

  it("pulls large targets only as far as their complete footprint fits", () => {
    const battle = fight();
    const [hero, boss] = battle.usersState;
    redirection(
      battle,
      makeEffect(
        "redirection",
        { power: 10, direction: "pull", rounds: 0 },
        { creatorId: "hero", targetId: "giant", isNew: true, castThisRound: true },
      ),
      [],
      hero!,
      boss!,
      battle.usersState,
      [],
    );
    expect(combatFootprintDistance(hero!, boss!)).toBe(1);
  });

  it("scales portraits and clones while keeping their feet planted", () => {
    const battle = fight();
    const tile = getBattleGrid(1, battle).getHex({ col: 6, row: 4 })!;
    for (const isOriginal of [true, false]) {
      const normal = combatActorParts({ ...giant(0), isOriginal }, tile, battle).find(
        (part) => ["aiAvatar", "avatar"].includes(part.kind),
      )!;
      const large = combatActorParts({ ...giant(1), isOriginal }, tile, battle).find(
        (part) => part.kind === normal.kind,
      )!;
      expect(large.size).toBeCloseTo(normal.size * 3);
      expect(large.y - large.size / 2).toBeCloseTo(normal.y - normal.size / 2);
    }
  });

  it("preserves tutorial distance and points its attack lesson at an occupied edge tile", () => {
    const battle = fight(2);
    placeTutorialOpponentsNearby(
      battle.usersState,
      ["hero"],
      battle.width,
      battle.height,
    );
    const [hero, boss] = battle.usersState;
    expect(combatFootprintDistance(hero!, boss!)).toBe(2);
    const tile = getTutorialCombatTile({
      battle,
      userId: "hero",
      reason: "attack",
      action: strike(),
      actions: [strike()],
      grid: getBattleGrid(1, battle),
      timeDiff: 0,
    });
    expect(tile).not.toBeNull();
    expect(occupiesCombatTile(boss!, tile!.col, tile!.row)).toBe(true);
  });
  it("moves a large AI toward an opponent using its saved default rules", () => {
    const battle = fight(1);
    battle.usersState[0]!.longitude = 1;
    battle.usersState[1]!.aiProfileId = "profile";
    battle.extraState.aiProfiles ??= {};
    battle.extraState.aiProfiles.profile = {
      id: "profile",
      userId: "giant",
      jutsuLoadoutId: null,
      includeDefaultRules: true,
      rules: [],
    };
    const before = combatFootprintDistance(
      battle.usersState[0]!,
      battle.usersState[1]!,
    );
    const result = performAIaction(battle, getBattleGrid(1, battle), "giant");
    const moved = result.nextBattle.usersState.find((user) => user.userId === "giant")!;
    expect(result.nextActionId).toBe("move");
    expect(moved.curHealth).toBeGreaterThan(0);
    expect(
      combatFootprintDistance(result.nextBattle.usersState[0]!, moved),
    ).toBeLessThan(before);
  });

  it("lets AI basic attacks hit a huge opponent from the edge", () => {
    const battle = fight(2);
    battle.usersState[0]!.isAi = true;
    battle.usersState[0]!.aiProfileId = "profile";
    battle.extraState.aiProfiles ??= {};
    battle.extraState.aiProfiles.profile = {
      id: "profile",
      userId: "giant",
      jutsuLoadoutId: null,
      includeDefaultRules: true,
      rules: [],
    };
    const result = performAIaction(battle, getBattleGrid(1, battle), "hero");
    expect(result.nextActionId).toBe("basicAttack");
    expect(
      result.nextBattle.usersState.find((user) => user.userId === "giant")!.curHealth,
    ).toBeLessThan(5000);
  });

  it("keeps ground Wound payloads independent for different fighters", () => {
    const battle = fight(1);
    battle.usersState.push(
      makeBattleUser("second", {
        longitude: 10,
        latitude: 4,
        direction: "right",
        effects: [],
      }),
    );
    battle.usersEffects.push(
      makeEffect(
        "decreasedamagetaken",
        { power: 50, calculation: "percentage", rounds: 5 },
        { targetId: "second", creatorId: "second", isNew: false, castThisRound: false },
      ),
    );
    const action = strike("GROUND", "AOE_SPIRAL_SHOOT");
    action.effects.push(WoundTag.parse({ power: 25, rounds: 3, friendlyFire: "ALL" }));
    expect(
      insertAction({
        battle,
        grid: getBattleGrid(1, battle),
        action,
        actorId: "hero",
        longitude: 5,
        latitude: 4,
      }),
    ).toBe(true);
    const woundId = battle.groundEffects.find((effect) => effect.type === "wound")!
      .footprintEffectId!;
    battle.extraState.groundEffectTimeTrackers = {
      [woundId]: {
        giant: { originalDamage: 100 },
        second: { originalDamage: 50 },
      },
    };
    const result = applyEffects(battle, "hero").newBattle;
    const trackers = result.extraState.groundEffectTimeTrackers![woundId]!;
    expect(trackers.giant!.originalDamage).toBeGreaterThan(0);
    expect(trackers.second!.originalDamage).toBeGreaterThan(0);
    expect(trackers.second!.originalDamage).toBeLessThan(
      trackers.giant!.originalDamage!,
    );
  });
  it("frames oversized artwork and its meters at every field edge", () => {
    const battle = fight(2),
      grid = getBattleGrid(1, battle, { x: -0.5, y: -0.5 });
    const normal = combatFrameBounds(
      { ...battle, usersState: [{ ...giant(0) }] },
      grid,
      20,
      15,
    );
    expect(normal).toEqual({ minX: 0, minY: 0, maxX: 20, maxY: 15, minimumZoom: 1 });
    for (const [col, row] of [
      [2, 2],
      [9, 2],
      [2, 7],
      [9, 7],
    ] as const) {
      const actor = giant(2, col, row);
      const tile = grid.getHex({ col, row })!;
      const bounds = combatFrameBounds(
        { ...battle, usersState: [actor] },
        grid,
        20,
        15,
      );
      const art = combatActorParts(actor, tile, battle).find(
        (part) => part.kind === "aiAvatar",
      )!;
      expect(bounds.maxY).toBeGreaterThan(-tile.center.y + art.y + art.size / 2);
      expect(bounds.maxX).toBeGreaterThan(-tile.center.x + art.x + art.size / 2);
      expect(bounds.minimumZoom).toBeLessThanOrEqual(1);
    }
  });
});
