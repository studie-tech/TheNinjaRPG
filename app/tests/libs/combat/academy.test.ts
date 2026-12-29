import { describe, expect, it } from "bun:test";
import { ID_ACADEMY_CINDER_FIELD } from "@/drizzle/constants";
import {
  resolveSpriteAppearance,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import { LEMU_APPEARANCE } from "@/libs/characterSprites/lemu";
import { prepareCombatLesson, settleCombatLesson } from "@/libs/combat/academy";
import { availableUserActions, performBattleAction } from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import { dmgConfig } from "@/libs/combat/constants";
import { CombatLessons, curriculum } from "@/libs/combat/curriculum";
import { currentLessonProgress } from "@/libs/combat/lessonActions";
import {
  feastRecoveryAttack,
  lessonConditions,
  lessonRetryReason,
} from "@/libs/combat/lessonGuidance";
import { maskBattle } from "@/libs/combat/masking";
import { expireGroundEffects } from "@/libs/combat/process";
import { calcBattleResult } from "@/libs/combat/settlement";
import { alignBattle, hasNoAvailableActions } from "@/libs/combat/turn";
import { getTutorialCombatTile } from "@/libs/combat/tutorialTile";
import type { BattleUserState, CompleteBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import { type CombatLesson, QuestTracker } from "@/validators/objectives";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";

function practice(
  lesson: CombatLesson,
  replay = false,
  appearance: Partial<BattleUserState> = {},
) {
  const player = makeBattleUser("player", {
    direction: "left",
    round: 0,
    level: 90,
    isAutoCombat: true,
    bloodlineId: "real",
    ...appearance,
  });
  const foe = makeBattleUser("foe", { direction: "right", isAi: true, round: 0 });
  const battle = makeCompleteBattle({
    width: 12,
    height: 8,
    usersState: [player, foe],
    usersEffects: [makeEffect("stun")],
    activeUserId: "player",
    round: 1,
    battleType: "QUEST",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    roundStartAt: new Date(),
    extraState: {
      dmgConfig,
      aiProfiles: {},
      questBattleSource: { questId: "one", objectiveId: "practice" },
      questData: {
        player: ["one", "two"].map((id) =>
          QuestTracker.parse({ id, goals: [{ id: "practice" }] }),
        ),
      },
    },
  });
  prepareCombatLesson(
    lesson,
    player,
    foe,
    battle.extraState,
    battle.usersEffects,
    dmgConfig,
    replay,
  );
  return battle;
}

function play(
  battle: CompleteBattle,
  id: string,
  longitude: number,
  latitude?: number,
) {
  const action = availableUserActions(battle, "player", true, true).find(
    (a) => a.id === id,
  );
  if (!action) throw new Error(`Missing ${id}`);
  return performBattleAction({
    battle,
    action,
    actorId: "player",
    longitude,
    latitude: latitude ?? battle.usersState[0]?.latitude ?? 2,
    grid: getBattleGrid(20, battle),
  }).newBattle;
}

/** Let Lemu reply so delayed effects activate and expire at real round boundaries. */
function nextRound(battle: CompleteBattle) {
  alignBattle(battle, [battle.round], "player");
  let current = battle;
  for (let i = 0; current.activeUserId === "foe" && i < 10; i++) {
    current = performAIaction(current, getBattleGrid(20, current), "foe").nextBattle;
    alignBattle(current, [current.round], "player");
  }
  expect(current.activeUserId).toBe("player");
  return current;
}

describe("Academy practice", () => {
  it("uses the practice outfit from the opening frame through the first move", () => {
    const base = resolveSpriteAppearance({
      gender: "Female",
      attributes: ["Short Hair"],
    });
    const star = { slot: "THROWN", profile: "shuriken", color: "black" } as const;
    const equipped = withSpriteEquipment(base, [star]);
    const look = {
      spriteBaseAppearance: base,
      spriteEquipment: { star },
      spriteAppearance: equipped,
    };
    for (const replay of [false, true]) {
      const battle = practice("First Spar", replay, look);
      expect(battle.usersState[0]?.spriteAppearance).toEqual(base);
      const next = play(battle, "move", 3);
      expect(next.usersState[0]?.spriteAppearance).toEqual(base);
      expect(next.usersState[1]?.spriteAppearance).toEqual(LEMU_APPEARANCE);
    }
    expect(equipped.layers).toContainEqual(star);
  });

  it("keeps a concealed student's public appearance throughout practice", () => {
    const base = resolveSpriteAppearance({ gender: "Male", attributes: [] });
    const visible = resolveSpriteAppearance({ gender: "Female", attributes: [] });
    for (const identity of [{ isMasked: true }, { username: "ANBU Member" }]) {
      const battle = practice("First Spar", false, {
        ...identity,
        spriteBaseAppearance: base,
        spriteEquipment: {},
        spriteAppearance: visible,
      });
      expect(battle.usersState[0]?.spriteAppearance).toEqual(visible);
      expect(play(battle, "move", 3).usersState[0]?.spriteAppearance).toEqual(visible);
    }
  });

  for (const key of CombatLessons) {
    it(`resolves the full ${key} exercise`, () => {
      let battle = practice(key);
      const plan = curriculum[key];
      expect(battle.usersState.find((u) => u.isAi)).toMatchObject({
        username: "Lemu",
        spriteAppearance: LEMU_APPEARANCE,
        spriteAnimations: {},
        battleFootprintRadius: 0,
      });
      const actions = availableUserActions(battle, "player", true, true);
      expect(new Set(actions.map((a) => a.image)).size).toBe(actions.length);
      if (plan.chapter !== "Genin") expect(plan.challenge).toBeTruthy();
      for (const [i, [id, explanation]] of plan.steps.entries()) {
        expect(explanation).toBeTruthy();
        const [me, foe] = battle.usersState;
        if (!me || !foe) throw new Error("Missing practice pair");

        if (me.actionPoints === 0 && plan.stanceFinish) {
          battle = nextRound(battle);
        } else if (me.actionPoints === 0) {
          battle.round++;
          me.actionPoints = 100;
        }
        if (key === "Supplies" && id === "basicAttack") foe.longitude = 3;
        const visible = maskBattle(battle, "player");
        expect(
          lessonRetryReason(
            key,
            i,
            battle.round,
            availableUserActions(visible, "player"),
            battle.usersState[0]?.actionPoints ?? 0,
          ),
        ).toBeUndefined();
        const action = availableUserActions(battle, "player", true, true).find(
          (a) => a.id === id,
        );
        if (!action) throw new Error(`Unavailable: ${id}`);
        const x =
          id === "move"
            ? key === "Recovery"
              ? 1
              : key === "Crossing"
                ? 8
                : 3
            : id === "replacementTechnique"
              ? 7
              : action.target === "SELF"
                ? me.longitude
                : foe.longitude;
        battle = play(battle, id, x);
        if (key === "Counters" && id === "wait") battle = nextRound(battle);
        expect(battle.extraState.lessonProgress?.step).toBe(i + 1);
      }
      expect(calcBattleResult(battle, "player")?.outcome).toBe("Won");
    });
  }
  it("marks a jump that still counts after walking before the barrier drill", () => {
    const battle = play(practice("Crossing"), "move", 3, 1);
    const view = maskBattle(battle, "player");
    const actions = availableUserActions(view, "player");
    const tile = getTutorialCombatTile({
      battle: view,
      userId: "player",
      reason: "move",
      action: actions.find((a) => a.id === "replacementTechnique"),
      actions,
      grid: getBattleGrid(20, view),
      timeDiff: 0,
    });
    if (!tile) throw new Error("Missing landing tile");
    const next = play(battle, "replacementTechnique", tile.col, tile.row);
    expect(next.extraState.lessonProgress?.step).toBe(1);
  });

  it.each(["Ground", "Attrition"] as const)(
    "anchors the %s fire to its original tile until expiry",
    (lesson) => {
      const battle = play(practice(lesson), "field", 3);
      const field = battle.groundEffects.find((e) => e.actionId === "field");
      if (!field) throw new Error("Missing Cinder Field");
      expect(field).toMatchObject({
        type: "damage",
        staticAssetPath: ID_ACADEMY_CINDER_FIELD,
        groundStyle: "DECAL",
        longitude: 3,
        latitude: 2,
        rounds: 3,
      });
      const foe = battle.usersState.find((user) => user.isAi);
      if (!foe) throw new Error("Missing sparring partner");
      foe.longitude = 4;
      const view = maskBattle(battle, "player");
      expect(view.extraState.textureAssets).toContain(ID_ACADEMY_CINDER_FIELD);
      expect(view.groundEffects[0]?.longitude).toBe(3);
      expect(lessonConditions(view, "player", "foe")).toEqual({
        tile: ["Cinder Field · 3 rounds"],
        player: [],
        foe: [],
      });
      field.rounds = 0;
      expireGroundEffects(battle, []);
      const expired = maskBattle(battle, "player");
      expect(expired.extraState.textureAssets).not.toContain(ID_ACADEMY_CINDER_FIELD);
      expect(lessonConditions(expired, "player", "foe").tile).toEqual([]);
    },
  );

  it("distinguishes the two fighters' effects and updates them after Cleanse and Clear", () => {
    const initial = practice("Removal");
    const statuses = (battle: CompleteBattle) =>
      lessonConditions(maskBattle(battle, "player"), "player", "foe");
    expect(statuses(initial)).toEqual({
      tile: [],
      player: ["Weakened · 5 rounds"],
      foe: ["Guard · 10 rounds"],
    });
    const cleansed = play(initial, "cleanse", 2);
    expect(statuses(cleansed).player).toEqual([]);
    expect(statuses(cleansed).foe).toEqual(["Guard · 10 rounds"]);
    expect(statuses(play(practice("Tinman"), "clear", 3)).foe).toEqual([]);
  });

  it("shows when Heal Prevent begins blocking Lemu's recovery", () => {
    const sealed = play(practice("Nanu"), "seal", 3);
    const foe = (battle: CompleteBattle) =>
      lessonConditions(maskBattle(battle, "player"), "player", "foe").foe;
    expect(foe(sealed)).toEqual(["Heal Prevent next round"]);
    const early = nextRound(play(play(sealed, "basicAttack", 3), "wait", 2));
    expect(early.usersState[1]?.curHealth).toBe(18);
    expect(foe(early)).toEqual(["Heal Prevent · 3 rounds"]);
    const hit = play(early, "basicAttack", 3);
    const remaining = hit.usersState[1]?.curHealth;
    expect(remaining).toBeLessThan(18);
    expect(nextRound(play(hit, "wait", 2)).usersState[1]?.curHealth).toBe(remaining);
  });

  it("distinguishes a delayed stance from an immediate attack boost", () => {
    const playerEffects = (battle: CompleteBattle) =>
      lessonConditions(maskBattle(battle, "player"), "player", "foe").player;
    expect(playerEffects(play(practice("Timing"), "offensiveStance", 2))).toEqual([
      "Attack boost next round",
    ]);
    expect(playerEffects(play(practice("Instant"), "flash", 2))).toEqual([
      "Attack boost · 2 rounds",
    ]);
  });

  it("accepts a boosted punch when spending all AP ended the setup turn", () => {
    let battle = play(practice("Timing"), "offensiveStance", 2);
    for (let i = 0; i < 8; i++) battle = play(battle, "move", i % 2 === 0 ? 1 : 2);
    expect(battle.usersState[0]?.actionPoints).toBe(0);
    const ready = nextRound(battle);
    expect(currentLessonProgress(maskBattle(ready, "player"), "player")?.step).toBe(2);
    expect(calcBattleResult(play(ready, "basicAttack", 3), "player")?.outcome).toBe(
      "Won",
    );
  });

  it.each(["Layering", "Offense"] as const)(
    "counts both effects after automatic turn end in %s",
    (key) => {
      let battle = practice(key);
      if (key === "Layering") battle = nextRound(play(battle, "wait", 2));
      battle = play(play(battle, "expose", 3), "offensiveStance", 2);
      for (let i = 0; i < 6; i++) battle = play(battle, "move", i % 2 === 0 ? 1 : 2);
      const ready = nextRound(battle);
      expect(currentLessonProgress(maskBattle(ready, "player"), "player")?.step).toBe(
        curriculum[key].steps.length - 1,
      );
      expect(calcBattleResult(play(ready, "basicAttack", 3), "player")?.outcome).toBe(
        "Won",
      );
    },
  );

  it("offers a retry only if a required cooldown outlasts the drill", () => {
    const early = play(practice("Removal"), "clear", 3);
    const actions = availableUserActions(maskBattle(early, "player"), "player");
    expect(lessonRetryReason("Removal", 0, early.round, actions, 80)).toContain(
      "Clear",
    );
    // A correctly used Clear also cools down, but only Basic Attack is left.
    const cleansed = play(practice("Removal"), "cleanse", 2);
    const ready = nextRound(play(cleansed, "wait", 2));
    const cleared = play(ready, "clear", 3);
    expect(
      lessonRetryReason(
        "Removal",
        3,
        cleared.round,
        availableUserActions(maskBattle(cleared, "player"), "player"),
        40,
      ),
    ).toBeUndefined();
  });

  it("explains why a live boost used before Clear cannot solve the sequence", () => {
    const early = play(practice("Sequence"), "flash", 2);
    const actions = availableUserActions(maskBattle(early, "player"), "player");
    expect(lessonRetryReason("Sequence", 0, early.round, actions, 80)).toContain(
      "too soon",
    );
    expect(lessonRetryReason("Sequence", 2, early.round, actions, 20)).toBeUndefined();
  });

  it("reserves the remaining turns and AP for puzzle steps", () => {
    const loadout = (key: CombatLesson) =>
      availableUserActions(maskBattle(practice(key), "player"), "player");
    const fighter = loadout("Tinman");
    expect(lessonRetryReason("Tinman", 0, 3, fighter, 80)).toBeUndefined();
    expect(lessonRetryReason("Tinman", 0, 3, fighter, 40)).toContain("Leave lesson");
    expect(lessonRetryReason("Tinman", 1, 3, fighter, 20, 3)).toContain("Leave lesson");
    expect(lessonRetryReason("Tinman", 1, 3, fighter, 40, 3)).toBeUndefined();
    const medic = loadout("Nanu");
    expect(lessonRetryReason("Nanu", 0, 2, medic, 100)).toContain("Leave lesson");
    expect(lessonRetryReason("Nanu", 2, 2, medic, 20)).toBeUndefined();
    expect(lessonRetryReason("Nanu", 2, 2, medic, 10)).toContain("Leave lesson");
    expect(lessonRetryReason("Nanu", 3, 3, medic, 100)).toContain("Leave lesson");
  });

  it("warns before handing a low-health student back to Lemu after Reflect", () => {
    const battle = play(practice("Patience"), "basicAttack", 3);
    const actions = availableUserActions(maskBattle(battle, "player"), "player");
    expect(lessonRetryReason("Patience", 0, 1, actions, 80)).toContain("knock you out");
  });

  it("uses Feast to survive both replies after an early Ember Fang", () => {
    let battle = play(play(practice("Conversion"), "ember", 3), "feast", 2);
    const recovery = () => {
      const actions = availableUserActions(maskBattle(battle, "player"), "player");
      const ember = actions.find((a) => a.id === "ember");
      if (!ember) throw new Error("Missing Ember Fang");
      return feastRecoveryAttack(
        ember,
        actions,
        battle.round,
        battle.usersState[0]?.actionPoints ?? 0,
        1,
      );
    };
    for (let turn = 1; turn <= 2; turn++) {
      expect(recovery()?.id).toBe("basicAttack");
      battle = play(battle, "basicAttack", 3);
      expect(recovery()).toBeUndefined();
      battle = nextRound(play(battle, "wait", 2));
    }
    expect(recovery()).toBeUndefined();
    expect(calcBattleResult(play(battle, "ember", 3), "player")?.outcome).toBe("Won");
  });

  it("leaves a turn for Reckless Strike when suggesting a counter retry", () => {
    const early = play(practice("Counters"), "mirror", 2);
    const late = play(nextRound(play(practice("Counters"), "wait", 2)), "mirror", 2);
    const actions = (battle: CompleteBattle) =>
      availableUserActions(maskBattle(battle, "player"), "player");
    expect(lessonRetryReason("Counters", 0, 1, actions(early), 80)).toBeUndefined();
    expect(lessonRetryReason("Counters", 0, 2, actions(late), 80)).toContain(
      "Mirror Guard",
    );
    expect(lessonRetryReason("Counters", 1, 3, actions(early), 10)).toContain(
      "Leave lesson",
    );
    expect(lessonRetryReason("Counters", 3, 4, actions(early), 10)).toContain(
      "Leave lesson",
    );
    expect(lessonRetryReason("Counters", 3, 4, actions(early), 20)).toBeUndefined();
  });

  it("gives Pool Drain a single duration in combat history", () => {
    const battle = play(practice("Attrition"), "field", 3);
    const action = availableUserActions(battle, "player", true, true).find(
      (a) => a.id === "drain",
    );
    if (!action) throw new Error("Missing Pool Drain");
    const { actionEffects } = performBattleAction({
      battle,
      action,
      actorId: "player",
      longitude: 3,
      latitude: battle.usersState[0]?.latitude ?? 2,
      grid: getBattleGrid(20, battle),
    });
    expect(
      actionEffects.some((e) =>
        e.txt.includes("Health this round and for the next 3 rounds"),
      ),
    ).toBe(true);
  });

  it("describes a self buff without an unresolved target in the timeline", () => {
    const battle = practice("Counters");
    const action = availableUserActions(battle, "player", true, true).find(
      (a) => a.id === "siphon",
    );
    if (!action) throw new Error("Missing Siphon");
    performBattleAction({
      battle,
      action,
      actorId: "player",
      longitude: 2,
      latitude: battle.usersState[0]?.latitude ?? 2,
      grid: getBattleGrid(20, battle),
    });
    expect(action.battleDescription).toContain("uses Siphon");
    expect(action.battleDescription).not.toContain("%target");
  });

  it("waits for a reflected hit even if the student already has a Siphon shield", () => {
    const first = nextRound(play(play(practice("Counters"), "siphon", 2), "wait", 2));
    const guarded = play(first, "mirror", 2);
    const handedOff = play(guarded, "wait", 2);
    expect(handedOff.extraState.lessonProgress?.step).toBe(2);
    const ready = nextRound(handedOff);
    expect(ready.extraState.lessonProgress?.step).toBe(3);
    expect(calcBattleResult(play(ready, "strike", 3), "player")?.outcome).toBe("Won");
  });

  it("counts a reflected attack when Mirror Guard spends the last AP", () => {
    const prepared = play(practice("Counters"), "siphon", 2);
    const player = prepared.usersState[0];
    if (!player) throw new Error("Missing student");
    player.actionPoints = 20;
    const guarded = play(prepared, "mirror", 2);
    expect(guarded.extraState.lessonProgress?.step).toBe(2);
    expect(nextRound(guarded).extraState.lessonProgress?.step).toBe(3);
  });

  it("advances to the counter when Heavy Guard spends the last AP", () => {
    const cleared = play(practice("Defense"), "clear", 3);
    const prepared = play(cleared, "defensiveStance", 2);
    const guarded = play(prepared, "guard", 2);
    expect(guarded.usersState[0]?.actionPoints).toBe(0);
    const ready = nextRound(guarded);
    expect(ready.extraState.lessonProgress?.step).toBe(3);
    expect(calcBattleResult(play(ready, "basicAttack", 3), "player")?.outcome).toBe(
      "Won",
    );
  });

  it("recognizes the opening Clear when the student spent the first turn moving", () => {
    let battle = practice("Layering");
    for (let i = 0; i < 10; i++) battle = play(battle, "move", i % 2 === 0 ? 1 : 2);
    const cleared = nextRound(battle);
    expect(currentLessonProgress(maskBattle(cleared, "player"), "player")?.step).toBe(
      1,
    );
    expect(play(cleared, "expose", 3).extraState.lessonProgress?.step).toBe(2);
  });

  it("does not award the overlap exercise for Expose alone after Clear", () => {
    const cleared = nextRound(play(practice("Layering"), "wait", 2));
    const prepared = play(play(cleared, "expose", 3), "offensiveStance", 2);
    const ready = nextRound(play(prepared, "wait", 2));
    const late = nextRound(play(ready, "wait", 2));
    expect(calcBattleResult(play(late, "basicAttack", 3), "player")).toBeNull();
  });

  it.each(["Timing", "Prevention"] as const)(
    "requires an active boost and allows another stance after expiry in %s",
    (key) => {
      const start = practice(key);
      const prepared = key === "Prevention" ? play(start, "ward", 2) : start;
      const stance = play(prepared, "offensiveStance", 2);
      const ready = nextRound(play(stance, "wait", 2));
      const late = nextRound(play(ready, "wait", 2));
      expect(currentLessonProgress(maskBattle(late, "player"), "player")?.step).toBe(
        key === "Prevention" ? 1 : 0,
      );
      const miss = play(late, "basicAttack", 3);
      expect(calcBattleResult(miss, "player")).toBeNull();
      const retry = play(miss, "offensiveStance", 2);
      const last = nextRound(play(retry, "wait", 2));
      expect(last.round).toBe(4);
      expect(calcBattleResult(play(last, "basicAttack", 3), "player")?.outcome).toBe(
        "Won",
      );
    },
  );

  it("does not award a knockout that skipped the lesson or exceeded its limit", () => {
    const battle = practice("Nanu");
    const rival = battle.usersState.find((u) => u.isAi);
    if (!rival) throw new Error("Missing rival");
    rival.curHealth = 0;
    expect(calcBattleResult(battle, "player")?.outcome).toBe("Lost");
    const late = practice("Instant");
    late.round = curriculum.Instant.rounds + 1;
    late.extraState.lessonProgress = { step: curriculum.Instant.steps.length };
    expect(calcBattleResult(late, "player")?.outcome).toBe("Lost");
  });
  it("explains missed fields and wrong counters without advancing", () => {
    const missed = play(practice("Ground"), "field", 4);
    expect(missed.extraState.lessonProgress).toMatchObject({
      step: 0,
      feedback: expect.stringContaining("tile"),
    });
    const wrong = play(practice("Tinman"), "cleanse", 2);
    expect(wrong.extraState.lessonProgress).toMatchObject({
      step: 0,
      feedback: expect.stringContaining("Cleanse"),
    });
    expect(calcBattleResult(wrong, "player")).toBeNull();
  });
  it("explains an early tonic when the remaining sequence requires it", () => {
    const start = practice("Purify");
    expect(
      availableUserActions(start, "player").find((a) => a.id === "tonic"),
    ).toMatchObject({
      cooldown: 0,
      quantity: 1,
      description: expect.stringContaining("One dose"),
    });
    const early = play(start, "tonic", 2);
    expect(
      lessonRetryReason(
        "Purify",
        0,
        early.round,
        availableUserActions(early, "player"),
        80,
      ),
    ).toContain("only tonic");
  });
  it("spends a borrowed tonic once and restores the practice loadout on retry", () => {
    const start = practice("Supplies");
    const before = start.usersState[0]?.curHealth ?? 0;
    const healed = play(start, "tonic", 2);
    expect(healed.usersState[0]?.curHealth).toBeGreaterThan(before);
    expect(availableUserActions(healed, "player").some((a) => a.id === "tonic")).toBe(
      false,
    );
    expect(
      availableUserActions(practice("Supplies"), "player").some(
        (a) => a.id === "tonic",
      ),
    ).toBe(true);
    const wave = play(healed, "wave", 4);
    expect(
      availableUserActions(wave, "player", true, true).some((a) => a.id === "wave"),
    ).toBe(false);
    expect(wave.usersState[0]?.curChakra).toBe(0);
  });
  it("switches Raccoon's reply from attack to healing and then defense", () => {
    const battle = practice("Raccoon");
    const effects = (round: number) => {
      battle.round = round;
      return availableUserActions(battle, "foe")
        .find((a) => a.id === "basicAttack")
        ?.effects.map((t) => t.type);
    };
    expect(effects(1)).toEqual(["damage"]);
    expect(effects(2)).toEqual(["damage", "heal"]);
    expect(effects(3)).toEqual(["damage", "decreasedamagetaken"]);
  });
  it("preserves retry positions and varies the approach on a completed counter puzzle", () => {
    const retry = practice("Tinman");
    expect(retry.usersState[1]?.longitude).toBe(3);
    const replay = practice("Tinman", true);
    expect(replay.usersState[1]?.longitude).toBe(4);
    const closed = play(replay, "move", 3);
    expect(closed.extraState.lessonProgress?.step).toBe(0);
    expect(closed.extraState.lessonProgress?.feedback).toBeUndefined();
    const waited = nextRound(play(structuredClone(closed), "wait", 3));
    expect(waited.extraState.lessonProgress?.feedback).toBeUndefined();
    expect(
      calcBattleResult(play(play(closed, "clear", 4), "basicAttack", 4), "player")
        ?.outcome,
    ).toBe("Won");
  });
  it("keeps the spar manual, preserves the opponent for a reply and allows defense", () => {
    let battle = practice("First Spar");
    expect(battle.usersState[0]).toMatchObject({
      level: 10,
      isAutoCombat: false,
      bloodlineId: null,
      items: [],
      jutsus: [],
    });
    expect(battle.usersEffects).toHaveLength(0);
    battle = play(battle, "move", 3);
    battle = play(battle, "basicAttack", 4);
    expect(battle.usersState[1]?.curHealth).toBeGreaterThan(0);
    battle = play(battle, "defensiveStance", 3);
    battle = play(battle, "wait", 3);
    expect(hasNoAvailableActions(battle, "player")).toBe(true);
    battle.activeUserId = "foe";
    const reply = performAIaction(battle, getBattleGrid(20, battle), "foe").nextBattle;
    expect(reply.usersState.find((u) => u.isAi)?.spriteAction?.animation).toBeTruthy();
    expect(reply.usersState[0]!.curHealth).toBeLessThan(reply.usersState[0]!.maxHealth);
  });
  it("rewards removing Tinman's defense before striking", () => {
    const defended = play(practice("Tinman"), "basicAttack", 3);
    const cleared = play(play(practice("Tinman"), "clear", 3), "basicAttack", 3);
    expect(cleared.usersState[1]!.curHealth).toBeLessThan(
      defended.usersState[1]!.curHealth,
    );
  });
  it("allows a guaranteed exit and leaves a retry, with no credit for other quests", () => {
    const battle = play(practice("Tinman"), "flee", 2);
    expect(battle.usersState[0]?.fledBattle).toBe(true);
    const trackers = settleCombatLesson(battle.extraState, "player", false);
    expect(trackers?.[0]?.goals[0]).toMatchObject({ recentlyDied: true, done: false });
    expect(trackers?.[1]?.goals[0]).toMatchObject({ recentlyDied: false, done: false });
  });
  it("credits only the originating objective once", () => {
    const { extraState } = practice("First Spar");
    expect(settleCombatLesson(extraState, "other", true)).toBeUndefined();
    const trackers = settleCombatLesson(extraState, "player", true);
    expect(trackers?.[0]?.goals[0]?.done).toBe(true);
    expect(trackers?.[1]?.goals[0]?.done).toBe(false);
    expect(settleCombatLesson(extraState, "player", true)).toBeUndefined();
  });
});
