import { expect, it } from "bun:test";
import {
  resolveSpriteAppearance,
  withSpriteEquipment,
} from "@/libs/characterSprites/appearance";
import {
  availableUserActions,
  performBattleAction,
  userItemToAction,
} from "@/libs/combat/actions";
import {
  buildPlaybackFrames,
  createCombatPlaybackRecorder,
} from "@/libs/combat/playback";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import {
  makeBattleUser,
  makeBattleUserItem,
  makeBattleWithWeapon,
  makeCompleteBattle,
} from "../../setup/combat";

it("removes broken gear and preserves its attack cue through a batched end-turn", () => {
  const owned = makeBattleUserItem({ durability: 3 });
  const base = resolveSpriteAppearance({ attributes: ["Long Hair"] });
  const equipment = { [owned.id]: { slot: "HAND_1", profile: "katana", color: "red" } };
  const user = makeBattleUser("sprite-wearer", {
    longitude: 3,
    latitude: 3,
    items: [owned],
    spriteBaseAppearance: base,
    spriteEquipment: equipment,
    spriteAppearance: withSpriteEquipment(base, Object.values(equipment)),
    spriteAction: { id: "previous", animation: "slash", longitude: 4, latitude: 3 },
  });
  const enemy = makeBattleUser("sprite-opponent", { longitude: 4, latitude: 3 });
  const weaponState = makeBattleWithWeapon({
    item: { weaponType: "SWORD", slot: "HAND" },
  }).extraState;
  const battle = makeCompleteBattle({
    createdAt: new Date(0),
    width: 12,
    height: 10,
    round: 5,
    activeUserId: user.userId,
    usersState: [user, enemy],
    extraState: {
      items: weaponState.items,
      jutsus: {},
      bloodlines: {},
      villages: {},
      wars: {},
      clans: {},
    },
  });
  const previous = structuredClone(battle) as unknown as ReturnedBattle;
  const playback = createCombatPlaybackRecorder(battle);
  const action = userItemToAction(owned, user, battle);
  const { newBattle } = performBattleAction({
    battle,
    action,
    grid: getBattleGrid(1, battle),
    actorId: user.userId,
    longitude: 4,
    latitude: 3,
  });
  const wearer = newBattle.usersState.find((entry) => entry.userId === user.userId)!;
  expect(wearer.items[0]?.equipped).toBe("NONE");
  expect(wearer.spriteAppearance).toEqual(base);
  expect(wearer.spriteAction).toMatchObject({
    animation: "slash",
    longitude: 4,
    latitude: 3,
  });
  expect(wearer.spriteAction?.id).not.toBe("previous");
  playback.record(newBattle, 5, user.userId);
  const cue = wearer.spriteAction;
  const wait = availableUserActions(newBattle, user.userId, true, true).find(
    (action) => action.id === "wait",
  )!;
  const finished = performBattleAction({
    battle: newBattle,
    action: wait,
    grid: getBattleGrid(1, newBattle),
    actorId: user.userId,
    longitude: user.longitude,
    latitude: user.latitude,
  }).newBattle;
  expect(
    finished.usersState.find((entry) => entry.userId === user.userId)?.spriteAction,
  ).toEqual(cue);
  playback.record(finished, 6, user.userId);
  const next = { ...finished, playback: playback.steps } as unknown as ReturnedBattle;
  const [strike] = buildPlaybackFrames(previous, next);
  const outfit = (state?: ReturnedBattle) =>
    state?.usersState.find((u) => u.userId === user.userId)?.spriteAppearance;
  expect(outfit(strike?.windup)).toEqual(outfit(previous));
  expect(outfit(strike?.battle)).toEqual(base);
  expect(
    playback.steps[1]?.users.find((u) => u.userId === user.userId)?.spriteAppearance,
  ).toBeUndefined();
  expect(JSON.stringify(playback.steps)).not.toContain(owned.id);
});

it("shows a basic melee strike with the visible main hand for players, clones and equipped summons", () => {
  for (const [flags, costume, expected] of [
    [{ isAi: false }, false, "slash"],
    [{ isAi: true, isOriginal: false, isSummon: true }, false, "slash"],
    [{ isAi: true, isOriginal: true, isSummon: true }, true, "slash"],
    [{ isAi: true, isOriginal: true, isSummon: true }, false, "punch"],
  ] as const) {
    const user = makeBattleUser("armed", {
      ...flags,
      longitude: 3,
      latitude: 3,
      spriteAppearance: {
        version: 1,
        body: "male",
        ...(costume ? { npcOutfit: true as const } : {}),
        layers: [
          { slot: "HAND_2", profile: "shield", color: "black" },
          { slot: "HAND_1", profile: "streamered-leaf-spear", color: "black" },
        ],
      },
    });
    const enemy = makeBattleUser("target", { longitude: 4, latitude: 3 });
    const battle = makeCompleteBattle({
      createdAt: new Date(0),
      width: 12,
      height: 10,
      round: 5,
      activeUserId: user.userId,
      usersState: [user, enemy],
    });
    const action = availableUserActions(battle, user.userId, true, true).find(
      (a) => a.id === "basicAttack",
    );
    if (!action) throw new Error("Missing basic attack");
    const { newBattle } = performBattleAction({
      battle,
      action,
      grid: getBattleGrid(1, battle),
      actorId: user.userId,
      longitude: 4,
      latitude: 3,
    });
    expect(
      newBattle.usersState.find((u) => u.userId === user.userId)?.spriteAction
        ?.animation,
    ).toBe(expected);
  }
});
