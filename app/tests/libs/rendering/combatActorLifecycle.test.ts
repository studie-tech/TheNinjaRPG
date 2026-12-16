import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  Assets,
  BufferImageSource,
  Container,
  type Graphics,
  type Sprite,
  Texture,
} from "pixi.js";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import { acquireAnimationTexture } from "@/libs/rendering/animationTextures";
import * as characterAnimation from "@/libs/rendering/characterAnimation";
import * as maskedTextures from "@/libs/rendering/maskedTextures";
import * as characters from "@/libs/rendering/primitives/character";
import type { GameRenderer } from "@/libs/rendering/runtime";
import { createCombatActors } from "@/libs/rendering/scenes/combatActors";
import type { SpriteAppearance } from "@/validators/characterSprites";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";
import { customCharacterCatalog as characterCatalog } from "../../setup/customCharacters";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
let sequence = 0;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(Assets, "load").mockImplementation(
    async () =>
      new Texture({
        source: new BufferImageSource({
          resource: new Uint8Array(4),
          width: 4096,
          height: 4096,
        }),
      }),
  );
  vi.spyOn(Assets, "unload").mockResolvedValue(undefined);
  vi.spyOn(maskedTextures, "acquireMaskedTexture").mockImplementation(() => ({
    resource: Promise.resolve(Texture.WHITE),
    release() {},
  }));
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});
const setup = async (isAi = true, spriteAppearance?: SpriteAppearance) => {
  const owned = new Set<() => void>(),
    stage = new Container();
  const game = {
    characterCatalog,
    own: (cleanup: () => void) => owned.add(cleanup),
    disown: (cleanup: () => void) => owned.delete(cleanup),
    isDisposed: () => false,
    invalidate: () => {},
    signal: new AbortController().signal,
  } as unknown as GameRenderer;
  cleanups.push(() => {
    stage.destroy({ children: true, texture: false, textureSource: false });
    for (const cleanup of owned) cleanup();
  });
  const user = makeBattleUser("actor", {
    longitude: 3,
    latitude: 1,
    avatar: `https://example.com/actor-${sequence++}.png`,
    isAi,
    isOriginal: true,
    spriteAppearance,
  });
  const battle = makeCompleteBattle({
    usersState: [user],
    usersEffects: [],
    width: 12,
    height: 10,
  }) as unknown as ReturnedBattle;
  const grid = getBattleGrid(40, battle, { x: -20, y: -20 });
  const step = vi.fn(),
    actors = createCombatActors(game, grid, step);
  stage.addChild(actors.container);
  actors.sync({ battle });
  await actors.ready();
  const root = actors.container.children[0]!;
  const selection = root.getChildByLabel("combat-selection") as Graphics;
  const hover = root.getChildByLabel("combat-hover") as Graphics;
  const threat = root.getChildByLabel("combat-aggro") as Container;
  const highest = threat.getChildByLabel("combat-aggro-highest") as Graphics;
  const health = root.getChildByLabel("combat-health") as Container;
  return {
    actors,
    root,
    selection,
    hover,
    threat,
    highest,
    health,
    user,
    battle,
    grid,
    owned,
    step,
  };
};

describe("combat actor reconciliation", () => {
  it.each([
    {
      name: "suppresses the initial snapshot cue",
      initialEventId: "initial",
      updates: [],
      acting: false,
    },
    {
      name: "plays an ordinary cue received during loading",
      initialEventId: undefined,
      updates: [{ id: "ordinary", settle: false }],
      acting: true,
    },
    {
      name: "suppresses a seek destination received during loading",
      initialEventId: undefined,
      updates: [{ id: "seek", settle: true }],
      acting: false,
    },
    {
      name: "plays an ordinary cue after a seek during loading",
      initialEventId: undefined,
      updates: [
        { id: "seek", settle: true },
        { id: "ordinary", settle: false },
      ],
      acting: true,
    },
    {
      name: "replays the first cue after seeking before it during loading",
      initialEventId: "first",
      updates: [
        { id: undefined, settle: true },
        { id: "first", settle: false },
      ],
      acting: true,
    },
  ])("$name when portrait artwork is pending", async (testCase) => {
    const artwork = deferred<Texture>();
    const texture = new Texture({
      source: new BufferImageSource({
        resource: new Uint8Array(256 * 128 * 4),
        width: 256,
        height: 128,
      }),
    });
    vi.spyOn(Assets, "load").mockImplementation(async (input) =>
      JSON.stringify(input).includes("held-actor") ? artwork.promise : texture,
    );
    const createAnimation = vi.spyOn(characterAnimation, "createCharacterAnimation");
    const owned = new Set<() => void>(),
      stage = new Container();
    const game = {
      own: (cleanup: () => void) => owned.add(cleanup),
      disown: (cleanup: () => void) => owned.delete(cleanup),
      isDisposed: () => false,
      invalidate: () => {},
      signal: new AbortController().signal,
      visualEffects: { spriteAnimations: true },
      renderer: {
        resolution: 1,
        gl: { MAX_TEXTURE_SIZE: 1, getParameter: () => 4096 },
      },
    } as unknown as GameRenderer;
    cleanups.push(() => {
      stage.destroy({ children: true, texture: false, textureSource: false });
      for (const cleanup of owned) cleanup();
    });
    const user = makeBattleUser("actor", {
      longitude: 3,
      latitude: 1,
      avatar: `https://example.com/held-actor-${sequence++}.png`,
      isAi: true,
      isOriginal: true,
      spriteAnimations: {
        slash: {
          id: `slash-${sequence}`,
          name: "slash",
          url: `https://example.com/slash-${sequence}.png`,
          smallUrl: null,
          columns: 2,
          rows: 1,
          frameCount: 2,
          fps: 4,
          facing: "left",
        },
      },
      spriteAnimationEvent: testCase.initialEventId
        ? { id: testCase.initialEventId, actionKey: "slash" }
        : undefined,
    });
    const battle = makeCompleteBattle({
      usersState: [user],
      usersEffects: [],
      width: 12,
      height: 10,
    }) as unknown as ReturnedBattle;
    const actors = createCombatActors(
      game,
      getBattleGrid(40, battle, { x: -20, y: -20 }),
      () => {},
    );
    stage.addChild(actors.container);
    actors.sync({ battle });
    for (const update of testCase.updates) {
      user.spriteAnimationEvent = update.id
        ? { id: update.id, actionKey: "slash" }
        : undefined;
      actors.sync({ battle });
      if (update.settle) actors.snap(true);
    }
    expect(createAnimation).not.toHaveBeenCalled();
    artwork.resolve(texture);
    await actors.ready();
    const frame = (now: number) =>
      actors.animate({ now, delta: 1 / 60, reducedMotion: false }, "viewer", undefined);
    frame(1000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    frame(1016);
    expect(createAnimation).toHaveBeenCalledTimes(1);
    const animation = createAnimation.mock.results[0]!.value as ReturnType<
      typeof characterAnimation.createCharacterAnimation
    >;
    expect(animation.isActing()).toBe(testCase.acting);
  });

  it("replays the first strike after seeking to a snapshot without a cue", async () => {
    const { actors, user, battle } = await setup(false, resolveSpriteAppearance({}));
    const initial = structuredClone(battle);
    const cue = {
      id: "first-strike",
      animation: "slash",
      longitude: 4,
      latitude: 1,
    } as const;
    const frame = (now: number) =>
      actors.animate({ now, delta: 1 / 60, reducedMotion: false }, "viewer", undefined);
    user.spriteAction = cue;
    actors.sync({ battle });
    frame(1000);
    expect(actors.cue(user.userId, cue.id)).toBe(0);
    expect(actors.isAnimating()).toBe(true);

    actors.sync({ battle: initial });
    actors.snap(true);
    frame(1100);
    expect(actors.isAnimating()).toBe(false);

    actors.sync({ battle });
    frame(1200);
    expect(actors.cue(user.userId, cue.id)).toBe(0);
    expect(actors.isAnimating()).toBe(true);
    frame(1300);
    expect(actors.cue(user.userId, cue.id)).toBeGreaterThan(0);
    expect(actors.cue(user.userId, cue.id)).toBeLessThan(1);

    actors.snap(true);
    actors.sync({ battle });
    frame(1400);
    expect(actors.cue(user.userId, cue.id)).toBe(1);
    expect(actors.isAnimating()).toBe(false);
  });

  it("settles a seek's health trail and reaction, including knockout and revival", async () => {
    const { actors, user, battle, root, health } = await setup(
      false,
      resolveSpriteAppearance({}),
    );
    const frame = (now: number) =>
      actors.animate({ now, delta: 1 / 60, reducedMotion: false }, "viewer", undefined);
    frame(1000);
    user.curHealth /= 2;
    actors.sync({ battle });
    actors.react(user.userId, { x: 1, y: 0 }, "heavy");
    frame(1070);
    expect(health.visible).toBe(true);
    actors.snap(true);
    frame(1080);
    expect(health.visible).toBe(false);
    const art = root.getChildByLabel("combat-art")!;
    expect(art.position).toMatchObject({ x: 0, y: 0 });
    expect(art.tint).toBe(0xffffff);
    user.curHealth = 0;
    actors.sync({ battle });
    await actors.ready();
    actors.snap(true);
    frame(1100);
    expect(actors.isAnimating()).toBe(false);
    user.curHealth = user.maxHealth;
    actors.sync({ battle });
    await actors.ready();
    actors.snap(true);
    frame(1200);
    expect(actors.headPosition(user.userId)).toBeDefined();
    expect(actors.isAnimating()).toBe(false);
  });

  it("frees idle animation sheets when a battle starts with sprite animation off", async () => {
    const lease = acquireAnimationTexture({
      id: "idle",
      name: "idle",
      url: "https://animation-off.test/idle.png",
      smallUrl: null,
      columns: 4,
      rows: 1,
      frameCount: 4,
      fps: 8,
      facing: "left",
    });
    await lease?.resource.catch(() => {});
    lease?.release();
    const unload = vi.spyOn(Assets, "unload").mockResolvedValue(undefined);
    // The scene's visual effects leave sprite animation off.
    const { actors, user } = await setup();
    actors.animate(
      { now: 1000, delta: 1 / 60, reducedMotion: false },
      user.userId,
      undefined,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(unload).toHaveBeenCalledWith(
      expect.stringContaining("https://animation-off.test/idle.png"),
    );
  });

  it.each([
    [4, 8],
    [12, 8],
  ])(
    "preserves a %s by %s AI silhouette without stretching its contact plane",
    async (width, height) => {
      const texture = new Texture({
        source: new BufferImageSource({
          resource: new Uint8Array(width * height * 4),
          width,
          height,
        }),
      });
      vi.spyOn(Assets, "load").mockImplementation(async () => texture);
      cleanups.push(() => texture.destroy(true));
      const { root, selection, hover } = await setup();
      const figure = root
        .getChildByLabel("combat-art")!
        .children[0]!.getChildByLabel("aiAvatar") as Sprite;
      expect(Math.abs(figure.scale.x)).toBeCloseTo(Math.abs(figure.scale.y));
      expect(figure.width / figure.height).toBeCloseTo(width / height);
      const footY = figure.y + figure.scale.y * height * (1 - figure.anchor.y);
      for (const marker of [root.children[0]!, selection, hover])
        expect(marker.y).toBeCloseTo(footY);
    },
  );
  it("anchors padded AI contacts and selection to the visible footer when facing changes", async () => {
    const pixels = new Uint8Array(8 * 8 * 4);
    for (let y = 1; y < 6; y++)
      for (let x = 1; x < 4; x++) pixels[(y * 8 + x) * 4 + 3] = 255;
    const texture = new Texture({
      source: new BufferImageSource({ resource: pixels, width: 8, height: 8 }),
    });
    vi.spyOn(Assets, "load").mockImplementation(async () => texture);
    cleanups.push(() => texture.destroy(true));
    const { actors, root, selection, hover, user, battle } = await setup();
    const enemy = makeBattleUser("enemy", {
      longitude: 2,
      latitude: 1,
      direction: user.direction === "left" ? "right" : "left",
    });
    battle.usersState.push(enemy);
    for (const longitude of [2, 4]) {
      enemy.longitude = longitude;
      actors.sync({ battle });
      await actors.ready();
      const figure = root
        .getChildByLabel("combat-art")!
        .children[0]!.getChildByLabel("aiAvatar") as Sprite;
      const footX =
        figure.x + figure.scale.x * figure.texture.orig.width * (0.5 - figure.anchor.x);
      const footY =
        figure.y + figure.scale.y * figure.texture.orig.height * (1 - figure.anchor.y);
      for (const marker of [root.children[0]!, selection, hover]) {
        expect(marker.x).toBeCloseTo(footX);
        expect(marker.y).toBeCloseTo(footY);
      }
      expect(footY).toBeGreaterThan(figure.y - Math.abs(figure.scale.y) * 4);
      expect(Math.sign(figure.scale.x)).toBe(longitude === 2 ? 1 : -1);
    }
  });
  it("interpolates position across snapshots without recreating the actor or mutating pools", async () => {
    const { actors, root, user, battle } = await setup();
    const pools = [user.curHealth, user.maxHealth];
    user.longitude = 4;
    actors.sync({ battle });
    const before = { x: root.x, y: root.y };
    expect(
      actors.animate(
        { now: 1000, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      ),
    ).toBe(true);
    expect(actors.container.children[0]).toBe(root);
    expect({ x: root.x, y: root.y }).not.toEqual(before);
    expect([user.curHealth, user.maxHealth]).toEqual(pools);
    actors.animate(
      { now: 1017, delta: 1 / 60, reducedMotion: true },
      user.userId,
      undefined,
    );
    expect(
      actors.animate(
        { now: 1034, delta: 0, reducedMotion: true },
        user.userId,
        undefined,
      ),
    ).toBe(false);
  });
  it("returns to the completed tile when a snapshot changes target mid-step", async () => {
    const { actors, root, user, battle, step } = await setup();
    const start = root.position.clone();
    user.longitude = 4;
    actors.sync({ battle });
    actors.animate(
      { now: 1000, delta: 1 / 60, reducedMotion: false },
      user.userId,
      undefined,
    );
    expect(root.position).not.toEqual(start);
    user.longitude = 3;
    actors.sync({ battle });
    for (let tick = 0; tick < 60; tick++)
      actors.animate(
        { now: 1017 + (tick * 1000) / 60, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      );
    expect(root.position).toEqual(start);
    expect(step).not.toHaveBeenCalled();
    expect(
      actors.animate(
        { now: 3000, delta: 0, reducedMotion: false },
        user.userId,
        undefined,
      ),
    ).toBe(false);
  });
  it("keeps a hidden move silent", async () => {
    const { actors, user, battle, step } = await setup();
    user.hidden = true;
    user.longitude = 6;
    actors.sync({ battle });
    actors.animate(
      { now: 1000, delta: 1, reducedMotion: false },
      user.userId,
      undefined,
    );
    expect(step).not.toHaveBeenCalled();
  });

  it("walks a whole path in one eased motion and steps once per hex", async () => {
    const { actors, root, user, battle, step } = await setup();
    user.longitude = 6;
    actors.sync({ battle });
    const positions = [root.x];
    let now = 1000;
    while (
      actors.animate(
        { now, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      )
    ) {
      positions.push(root.x);
      now += 1000 / 60;
      if (now > 3000) break;
    }
    expect(now - 1000).toBeLessThan(800);
    expect(step).toHaveBeenCalledTimes(3);
    const speeds = positions
      .slice(1)
      .map((x, index) => Math.abs(x - positions[index]!));
    const middle = speeds[Math.floor(speeds.length / 2)]!;
    expect(speeds[0]!).toBeLessThan(middle);
    expect(speeds.at(-1)!).toBeLessThan(middle);
    // No hex stops: the fighter never slows mid-path.
    expect(
      Math.min(...speeds.slice(speeds.length / 3, (2 * speeds.length) / 3)),
    ).toBeGreaterThan(middle * 0.9);
  });
  it("reports strike progress only after the walk ends and the cue starts", async () => {
    const appearance = resolveSpriteAppearance({});
    const { actors, user, battle } = await setup(false, appearance);
    const frame = (now: number) =>
      actors.animate(
        { now, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      );
    user.longitude = 4;
    user.spriteAction = { id: "strike", animation: "slash", longitude: 5, latitude: 1 };
    actors.sync({ battle });
    expect(actors.cue(user.userId, "strike")).toBe(0);
    frame(1000);
    expect(actors.cue(user.userId, "strike")).toBe(0);
    for (let tick = 1; tick < 40; tick++) frame(1000 + (tick * 1000) / 60);
    const start = actors.cue(user.userId, "strike");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(start).toBeLessThan(1);
    frame(4000);
    expect(actors.cue(user.userId, "strike")).toBe(1);
    expect(actors.cue(user.userId, "another")).toBe(1);
  });
  it("waits for strike sheets and never reacquires them after the cue expires", async () => {
    const create = characters.createLayeredCharacter;
    let loaded = false;
    const ready = vi.fn((animation: string) => animation !== "slash" || loaded);
    vi.spyOn(characters, "createLayeredCharacter").mockImplementation(
      async (...args) => ({
        ...(await create(...args)),
        readyFor: ready,
      }),
    );
    const { actors, user, battle } = await setup(false, resolveSpriteAppearance({}));
    const frame = (now: number) =>
      actors.animate(
        { now, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      );
    user.spriteAction = {
      id: "cold-strike",
      animation: "slash",
      longitude: 5,
      latitude: 1,
    };
    actors.sync({ battle });
    frame(1000);
    frame(3000);
    expect(actors.cue(user.userId, "cold-strike")).toBe(0);
    loaded = true;
    frame(3100);
    expect(actors.cue(user.userId, "cold-strike")).toBe(0);
    frame(3200);
    expect(actors.cue(user.userId, "cold-strike")).toBeGreaterThan(0);
    frame(6000);
    ready.mockClear();
    frame(7000);
    frame(8000);
    expect(ready.mock.calls.some(([animation]) => animation === "slash")).toBe(false);
    expect(actors.cue(user.userId, "cold-strike")).toBe(1);
  });
  it("keeps a defeated fighter visible until its death sheets can start their clock", async () => {
    const create = characters.createLayeredCharacter;
    let loaded = false;
    const ready = vi.fn(
      (animation: string) => !["die", "hurt"].includes(animation) || loaded,
    );
    vi.spyOn(characters, "createLayeredCharacter").mockImplementation(
      async (...args) => ({
        ...(await create(...args)),
        readyFor: ready,
      }),
    );
    const { actors, user, battle, root } = await setup(
      false,
      resolveSpriteAppearance({}),
    );
    const figure = root
      .getChildByLabel("combat-art")!
      .children[0]!.getChildByLabel("avatar", true)!;
    const frame = (now: number) =>
      actors.animate(
        { now, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      );
    user.curHealth = 0;
    actors.sync({ battle });
    frame(1000);
    frame(5000);
    expect(figure.visible).toBe(true);
    loaded = true;
    frame(5100);
    expect(figure.visible).toBe(true);
    frame(10000);
    expect(figure.visible).toBe(false);
    ready.mockClear();
    frame(11000);
    frame(12000);
    expect(ready).not.toHaveBeenCalled();
  });
  it("throws a struck fighter along the blow and settles back", async () => {
    const { actors, user, root } = await setup();
    const art = root.getChildByLabel("combat-art")!;
    const frame = (now: number) =>
      actors.animate(
        { now, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      );
    frame(1000);
    actors.react(user.userId, { x: 1, y: 0 }, "heavy");
    frame(1076);
    expect(art.position.x).toBeGreaterThan(0);
    expect(art.tint).toBe(0xff4a3a);
    frame(1500);
    expect([art.position.x, art.position.y]).toEqual([0, 0]);
    expect(art.tint).toBe(0xffffff);
    expect(art.alpha).toBe(1);
  });
  it("throws harder hits further", async () => {
    const reach = async (severity: "light" | "crushing", ms: number) => {
      const { actors, user, root } = await setup();
      actors.animate(
        { now: 1000, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      );
      actors.react(user.userId, { x: 1, y: 0 }, severity);
      actors.animate(
        { now: 1000 + ms, delta: 1 / 60, reducedMotion: false },
        user.userId,
        undefined,
      );
      return root.getChildByLabel("combat-art")!.position.x;
    };
    expect(await reach("crushing", 100)).toBeGreaterThan(await reach("light", 60));
  });
  it("keeps the flash but holds still for reduced motion", async () => {
    const { actors, user, root } = await setup();
    const art = root.getChildByLabel("combat-art")!;
    actors.animate(
      { now: 1000, delta: 1 / 60, reducedMotion: true },
      user.userId,
      undefined,
    );
    actors.react(user.userId, { x: 1, y: 0 }, "crushing");
    actors.animate(
      { now: 1100, delta: 1 / 60, reducedMotion: true },
      user.userId,
      undefined,
    );
    expect(art.tint).toBe(0xff4a3a);
    expect([art.position.x, art.position.y]).toEqual([0, 0]);
    expect(art.alpha).toBe(1);
  });
  it("points a blow from attacker to target, or nowhere without an attacker", async () => {
    const { actors, user } = await setup();
    expect(actors.hitDirection(user.userId)).toEqual({ x: 0, y: 0 });
    expect(actors.hitDirection(user.userId, user.userId)).toEqual({ x: 0, y: 0 });
  });
  it("shows a struck fighter's meters while lost health drains", async () => {
    const { actors, user, battle, health } = await setup();
    const frame = (now: number) =>
      actors.animate(
        { now, delta: 1 / 60, reducedMotion: false },
        "someone-else",
        undefined,
      );
    frame(1000);
    expect(health.visible).toBe(false);
    user.curHealth = user.curHealth / 2;
    actors.sync({ battle });
    frame(1017);
    expect(health.visible).toBe(true);
    for (let tick = 2; tick < 240; tick++) frame(1000 + tick * 17);
    expect(health.visible).toBe(false);
  });
  it("places feedback above a shown fighter and nowhere for one off the field", async () => {
    const { actors, user, battle, root } = await setup();
    const head = actors.headPosition(user.userId);
    expect(head?.y).toBeGreaterThan(root.y);
    user.leftBattle = true;
    actors.sync({ battle });
    expect(actors.headPosition(user.userId)).toBeUndefined();
    expect(actors.headPosition("missing")).toBeUndefined();
  });
  it("hides empty threat tracks and reuses them when aggro changes", async () => {
    const { actors, threat, highest, user, battle } = await setup();
    const aggro = new Map([[user.userId, { enmity: 0, ratio: 0, isHighest: false }]]);
    actors.sync({ battle, aggro });
    expect(threat.visible).toBe(false);
    expect(threat.children[2]?.visible).toBe(false);
    expect(highest.visible).toBe(false);
    const children = [...threat.children];
    aggro.set(user.userId, { enmity: 25, ratio: 1, isHighest: true });
    actors.sync({ battle, aggro });
    expect(threat.visible).toBe(true);
    expect(highest.visible).toBe(true);
    aggro.set(user.userId, { enmity: 0, ratio: 0, isHighest: false });
    actors.sync({ battle, aggro });
    expect(threat.visible).toBe(false);
    expect(highest.visible).toBe(false);
    expect(threat.children).toEqual(children);
    actors.sync({ battle });
    expect(threat.visible).toBe(false);
  });
  it("clamps threat amounts inside the retained meter and distinguishes the highest-threat cue", async () => {
    const { actors, threat, highest, user, battle } = await setup();
    actors.sync({
      battle,
      aggro: new Map([[user.userId, { enmity: 100, ratio: 1, isHighest: true }]]),
    });
    const fill = threat.children[2] as Sprite,
      width = fill.width;
    const geometry = highest.context;
    expect(highest.visible).toBe(true);
    expect(fill.tint).toBe(0xf59e0b);
    for (const ratio of [0.25, 2, 0.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      actors.sync({
        battle,
        aggro: new Map([
          [user.userId, { enmity: ratio * 100, ratio, isHighest: ratio === 1 }],
        ]),
      });
      expect(fill.width).toBeCloseTo(
        width * (Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0),
      );
      expect(threat.visible).toBe(Number.isFinite(ratio) && ratio > 0);
      expect(highest.context).toBe(geometry);
      expect(highest.visible).toBe(false);
      expect(fill.tint).toBe(0xfbbf24);
    }
  });
  it.each([false, true])(
    "keeps ground cues beneath artwork and the HUD above the head for NPC=%s",
    async (isAi) => {
      const { root, selection, hover, threat, health, user, grid } = await setup(isAi);
      const tile = grid.getHex({ col: user.longitude, row: user.latitude })!;
      const art = root.getChildByLabel("combat-art")!;
      for (const marker of [selection, hover]) {
        expect(root.getChildIndex(marker)).toBeLessThan(root.getChildIndex(art));
        expect(marker.getLocalBounds().maxY).toBeLessThan(tile.height * 0.5);
      }
      expect(root.children[0]!.width).toBeLessThan(tile.width * 0.5);
      expect(root.children[0]!.height).toBeLessThanOrEqual(tile.height * 0.2);
      if (isAi) {
        const figure = art.children[0]!.children.find(
          (child) => child.label === "aiAvatar",
        )!;
        expect(root.children[0]!.y).toBeCloseTo(figure.y - figure.height / 2);
      }
      expect(threat.y - threat.height / 2).toBeCloseTo(health.y + health.height / 2);
      for (const label of ["combat-health", "combat-stamina", "combat-chakra"]) {
        const meter = root.getChildByLabel(label)!;
        expect(meter.y - meter.height / 2).toBeGreaterThan(
          tile.height * (isAi ? 1.7 : 1.4),
        );
      }
    },
  );
  it.each([false, true])(
    "keeps HUD and ground cues clear of portrait artwork, including failed character atlases=%s",
    async (failedAtlas) => {
      if (failedAtlas) {
        vi.spyOn(characters, "createLayeredCharacter").mockRejectedValue(
          new Error("Atlas unavailable"),
        );
        vi.spyOn(console, "warn").mockImplementation(() => {});
      }
      const { actors, root, selection, hover, user, battle, grid } = await setup(
        false,
        failedAtlas ? resolveSpriteAppearance({}) : undefined,
      );
      const tile = grid.getHex({ col: user.longitude, row: user.latitude })!;
      const art = root.getChildByLabel("combat-art")!;
      const top = art.getLocalBounds().maxY;
      expect(top).toBeCloseTo(tile.height * 1.5);
      const meters = [
        "combat-health",
        "combat-stamina",
        "combat-chakra",
        "combat-aggro",
      ].map((label) => root.getChildByLabel(label)!);
      const positions = meters.map((meter) => meter.y);
      for (const meter of meters)
        expect(meter.y + meter.getLocalBounds().minY).toBeGreaterThan(top);
      const markers = [selection, hover],
        groundPositions = markers.map((marker) => marker.y);
      for (const marker of markers)
        expect(marker.y + marker.getLocalBounds().maxY - marker.pivot.y).toBeLessThan(
          art.getLocalBounds().minY,
        );
      const frame = { now: 1000, delta: 0, reducedMotion: true };
      actors.animate(frame, user.userId, undefined);
      expect(selection.visible).toBe(true);
      expect(hover.visible).toBe(false);
      actors.animate(frame, "other", user.userId);
      expect(selection.visible).toBe(false);
      expect(hover.visible).toBe(true);
      actors.animate(
        { now: 450, delta: 0, reducedMotion: false },
        user.userId,
        undefined,
      );
      expect(
        selection.y +
          (selection.getLocalBounds().maxY - selection.pivot.y) * selection.scale.y,
      ).toBeLessThan(art.getLocalBounds().minY);
      actors.sync({ battle });
      actors.sync({ battle });
      expect(meters.map((meter) => meter.y)).toEqual(positions);
      expect(markers.map((marker) => marker.y)).toEqual(groundPositions);
    },
  );
  it("retains the compact HUD position when character artwork loads successfully", async () => {
    const { root, user, grid } = await setup(false, resolveSpriteAppearance({}));
    const tile = grid.getHex({ col: user.longitude, row: user.latitude })!;
    expect(root.getChildByLabel("combat-health")?.y).toBeCloseTo(tile.height * 1.5);
    expect(root.getChildByLabel("combat-aggro")?.y).toBeCloseTo(tile.height * 1.6);
    for (const label of ["combat-selection", "combat-hover"]) {
      const marker = root.getChildByLabel(label)!;
      expect(marker.y).toBe(marker.pivot.y);
    }
  });
  it.each(["helmet", "crown", "horns"])(
    "clears tall %s artwork with every HUD row without moving ground cues",
    async (profile) => {
      const appearance = resolveSpriteAppearance({});
      appearance.layers.push({ profile, color: "gray" });
      const { actors, root, user, battle, grid } = await setup(false, appearance);
      const tile = grid.getHex({ col: user.longitude, row: user.latitude })!;
      const frameTop = tile.height * 1.5;
      const meters = [
        "combat-health",
        "combat-stamina",
        "combat-chakra",
        "combat-aggro",
      ].map((label) => root.getChildByLabel(label)!);
      const positions = meters.map((meter) => meter.y);
      for (const meter of meters)
        expect(meter.y + meter.getLocalBounds().minY).toBeGreaterThan(frameTop);
      for (const label of ["combat-selection", "combat-hover"]) {
        const marker = root.getChildByLabel(label)!;
        expect(marker.y).toBe(marker.pivot.y);
      }
      actors.sync({ battle });
      actors.sync({ battle });
      expect(meters.map((meter) => meter.y)).toEqual(positions);
    },
  );
  it("keeps distinct resource and amber threat rows full-height and contiguous", async () => {
    const { root, user, grid } = await setup(false, resolveSpriteAppearance({}));
    const tile = grid.getHex({ col: user.longitude, row: user.latitude })!;
    const meters = [
      "combat-chakra",
      "combat-stamina",
      "combat-health",
      "combat-aggro",
    ].map((label) => root.getChildByLabel(label)!);
    expect(meters.map((meter) => (meter.children[2] as Sprite).tint)).toEqual([
      0x0000ff, 0x008000, 0xb22222, 0xfbbf24,
    ]);
    for (const meter of meters) {
      expect(meter.height).toBeCloseTo(tile.height / 10);
      expect(meter.width).toBeCloseTo(tile.width / 2);
      expect(meter.children[0]).toMatchObject({ tint: 0x000000 });
    }
    const gaps = meters
      .slice(1)
      .map(
        (meter, index) =>
          meter.y - meter.height / 2 - (meters[index]!.y + meters[index]!.height / 2),
      );
    for (const gap of gaps) expect(gap).toBeCloseTo(0);
  });
  it("centers character ground rings and shadows on the authored foot contact point", async () => {
    const { root, selection, hover, user, grid } = await setup(
      false,
      resolveSpriteAppearance({}),
    );
    const tile = grid.getHex({ col: user.longitude, row: user.latitude })!;
    const art = root.getChildByLabel("combat-art")!.children[0]!.children[0]!;
    const footY = art.y - Math.abs(art.scale.y) * (0.5 - 4 / 64);
    expect(footY).toBeGreaterThan(tile.height * 0.2);
    for (const marker of [selection, hover]) {
      const bounds = marker.getLocalBounds();
      expect((bounds.minX + bounds.maxX) / 2).toBeCloseTo(art.x);
      expect((bounds.minY + bounds.maxY) / 2).toBeCloseTo(footY);
    }
    expect(root.children[0]?.position).toMatchObject({ x: tile.width / 2, y: footY });
    expect(root.children[0]!.width).toBeLessThan(tile.width * 0.4);
    expect(root.children[0]!.height).toBeLessThan(tile.height * 0.2);
  });
  it("pulses selection size and opacity around a fixed foot point and freezes for reduced motion", async () => {
    const { actors, selection, hover, user } = await setup(
      false,
      resolveSpriteAppearance({}),
    );
    const geometry = selection.context;
    const center = selection.toGlobal(selection.pivot);
    actors.animate(
      { now: 450, delta: 1 / 60, reducedMotion: false },
      user.userId,
      undefined,
    );
    expect(selection.alpha).toBeCloseTo(1);
    expect(selection.scale.x).toBeCloseTo(1.08);
    expect(selection.scale.y).toBeCloseTo(1.08);
    expect(selection.toGlobal(selection.pivot)).toEqual(center);
    actors.animate(
      { now: 1350, delta: 1 / 60, reducedMotion: false },
      user.userId,
      undefined,
    );
    expect(selection.alpha).toBeCloseTo(0.7);
    expect(selection.scale.x).toBe(1);
    expect(selection.toGlobal(selection.pivot)).toEqual(center);
    expect(selection.context).toBe(geometry);
    expect(hover.alpha).toBe(1);
    expect(hover.scale.x).toBe(1);
    for (const now of [1800, 2250]) {
      actors.animate(
        { now, delta: 1 / 60, reducedMotion: true },
        user.userId,
        undefined,
      );
      expect(selection.alpha).toBe(1);
      expect(selection.scale.x).toBe(1);
    }
    actors.animate(
      { now: 450, delta: 0, reducedMotion: false },
      user.userId,
      undefined,
    );
    actors.animate({ now: 450, delta: 0, reducedMotion: false }, "other", undefined);
    expect(selection.scale.x).toBe(1);
  });
  it("shows distinct selection and hover states without rebuilding their geometry", async () => {
    const { actors, selection, hover, health, user, grid } = await setup();
    const tile = grid.getHex({ col: user.longitude, row: user.latitude })!;
    for (const marker of [selection, hover]) {
      expect(marker.width).toBeLessThan(tile.width * 0.4);
      expect(marker.height).toBeLessThan(tile.height * 0.2);
      expect(
        marker.context.instructions.every(
          (instruction) => instruction.action === "stroke",
        ),
      ).toBe(true);
    }
    const selectedGeometry = [...selection.context.instructions],
      hoverGeometry = [...hover.context.instructions];
    const frame = { now: 1000, delta: 1 / 60, reducedMotion: true };
    actors.animate(frame, user.userId, user.userId);
    expect(selection.visible).toBe(true);
    expect(hover.visible).toBe(false);
    expect(health.visible).toBe(true);
    actors.animate(frame, "other", user.userId);
    expect(selection.visible).toBe(false);
    expect(hover.visible).toBe(true);
    expect(health.visible).toBe(true);
    actors.animate({ ...frame, reducedMotion: false }, "other", undefined);
    expect(selection.visible).toBe(false);
    expect(hover.visible).toBe(false);
    expect(health.visible).toBe(false);
    expect(selection.context.instructions).toEqual(selectedGeometry);
    expect(hover.context.instructions).toEqual(hoverGeometry);
  });
  it("identifies clones with gray rings without adding a chevron or hit target", async () => {
    const { actors, root, selection, hover, user, battle, grid } = await setup(false);
    user.isOriginal = false;
    user.isSummon = true;
    actors.sync({ battle });
    const frame = { now: 450, delta: 0, reducedMotion: false };
    actors.animate(frame, "other", undefined);
    expect(root.getChildByLabel("combat-original")).toBeNull();
    expect(selection.visible).toBe(true);
    expect(selection.tint).toBe(0xd1d5db);
    expect(selection.alpha).toBe(0.55);
    expect(selection.scale.x).toBe(1);
    actors.animate(frame, "other", user.userId);
    expect(selection.alpha).toBe(1);
    expect(hover.visible).toBe(false);
    actors.animate(frame, user.userId, user.userId);
    expect(selection.tint).toBe(0xd1d5db);
    expect(selection.scale.x).toBeCloseTo(1.08);
    const tile = grid.getHex({ col: user.longitude, row: user.latitude })!;
    const point = selection.toGlobal({ x: tile.width / 2, y: tile.height * 0.21 });
    expect(actors.hit(point.x, point.y)).toBeNull();
  });
  it("keeps ordinary summons and auto-battle originals out of clone styling", async () => {
    const { actors, selection, hover, user, battle } = await setup(false);
    const frame = { now: 450, delta: 0, reducedMotion: true };
    for (const patch of [
      { isOriginal: true, isSummon: true },
      { isOriginal: false, isSummon: false },
    ]) {
      Object.assign(user, patch);
      actors.sync({ battle });
      actors.animate(frame, "other", undefined);
      expect(selection.visible).toBe(false);
      actors.animate(frame, user.userId, undefined);
      expect(selection.visible).toBe(true);
      expect(selection.tint).toBe(0xf0c56b);
      actors.animate(frame, "other", user.userId);
      expect(hover.visible).toBe(true);
      expect(hover.tint).toBe(0x9ae0e9);
    }
  });
  it.each([
    { curHealth: 0 },
    { fledBattle: true },
    { hidden: true },
    { leftBattle: true },
  ])("hides tactical cues for an inactive or hidden actor: %j", async (patch) => {
    const { actors, selection, hover, threat, health, user, battle } =
      await setup(false);
    const aggro = new Map([[user.userId, { enmity: 100, ratio: 1, isHighest: true }]]);
    const frame = { now: 1000, delta: 1 / 60, reducedMotion: true };
    actors.sync({ battle, aggro });
    actors.animate(frame, user.userId, user.userId);
    expect(selection.visible).toBe(true);
    expect(threat.visible).toBe(true);
    Object.assign(user, patch);
    actors.sync({ battle, aggro });
    actors.animate(frame, user.userId, user.userId);
    for (const marker of [selection, hover, threat, health])
      expect(marker.visible).toBe(false);
  });
  it("removes absent actors and their asset scopes immediately", async () => {
    const { actors, root, battle, owned } = await setup();
    const before = owned.size;
    battle.usersState = [];
    actors.sync({ battle });
    expect(root.destroyed).toBe(true);
    expect(actors.container.children).toHaveLength(0);
    expect(owned.size).toBeLessThan(before);
  });
});
