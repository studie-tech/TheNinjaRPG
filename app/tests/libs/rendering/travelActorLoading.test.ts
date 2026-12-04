import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  Assets,
  BufferImageSource,
  Container,
  Graphics,
  RenderLayer,
  Sprite,
  Texture,
} from "pixi.js";
import {
  anonymousSpriteAppearance,
  resolveSpriteAppearance,
} from "@/libs/characterSprites/appearance";
import { getBattleGrid } from "@/libs/combat/util";
import * as maskedTextures from "@/libs/rendering/maskedTextures";
import * as characters from "@/libs/rendering/primitives/character";
import type { GameRenderer } from "@/libs/rendering/runtime";
import {
  createTravelActors,
  type TravelActorMovement,
  type TravelActorsSnapshot,
  travelActorRecipes,
} from "@/libs/rendering/scenes/travelActors";
import { standingOffset } from "@/libs/rendering/terrainElevation";
import type { WorldBounds } from "@/libs/rendering/visibility";
import { WORLD_DETAIL } from "@/libs/rendering/worldDetail";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { DEFAULT_VISUAL_EFFECTS } from "@/libs/visualEffects";
import type { UserWithRelations } from "@/routers/profile";
import { customCharacterCatalog as characterCatalog } from "../../setup/customCharacters";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
const originalCreate = characters.createLayeredCharacter;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const frame = { now: 1000, delta: 1 / 60, reducedMotion: true };
const viewer = {
  userId: "viewer",
  rank: "JONIN",
  userQuests: [],
  questData: [],
} as unknown as UserWithRelations;
const player = (index = 0, patch: Partial<SectorUser> = {}) =>
  ({
    userId: `loading-${index}`,
    longitude: index % 10,
    latitude: Math.floor(index / 10),
    status: "AWAKE",
    rank: "JONIN",
    allianceStatus: "NEUTRAL",
    experience: 0,
    curHealth: 1,
    maxHealth: 100,
    spriteAppearance: resolveSpriteAppearance({}),
    avatarLight: `loading-portrait-${index}.png`,
    ...patch,
  }) as SectorUser;
/** Real actor/sprite geometry and scopes; only image decoding is replaced. */
const fixture = (sceneryBounds?: WeakMap<Container, WorldBounds>) => {
  const controller = new AbortController();
  const owned = new Set<() => void>();
  const stage = new Container({ isRenderGroup: true });
  const depth = new RenderLayer(),
    overlay = new RenderLayer(),
    ground = new RenderLayer();
  const game = {
    characterCatalog,
    invalidate: vi.fn(),
    signal: controller.signal,
    isDisposed: () => controller.signal.aborted,
    own: (cleanup: () => void) => owned.add(cleanup),
    disown: (cleanup: () => void) => owned.delete(cleanup),
  } as unknown as GameRenderer;
  const actors = createTravelActors(
    game,
    { depth, overlay, ground },
    undefined,
    sceneryBounds,
  );
  stage.addChild(actors.container, ground, depth, overlay);
  const grid = getBattleGrid(40, { width: 12, height: 12, biome: "ground" } as never, {
    x: 0,
    y: 0,
  });
  const snapshot = (users: SectorUser[]): TravelActorsSnapshot => ({
    grid,
    users,
    viewer,
    sector: 724,
    bracketFilter: null,
    showUsers: true,
    friendlyAttack: false,
    unmarkedObjectiveIds: new Set(),
  });
  const dispose = () => {
    if (controller.signal.aborted) return;
    controller.abort();
    for (const cleanup of owned) cleanup();
    stage.destroy({ children: true, texture: false, textureSource: false });
  };
  cleanups.push(dispose);
  return { game, actors, grid, stage, depth, overlay, ground, snapshot, dispose };
};
const holdCharacters = () => {
  const { promise: gate, resolve: release } = deferred<void>();
  cleanups.push(release);
  const create = vi
    .spyOn(characters, "createLayeredCharacter")
    .mockImplementation(async (...args) => {
      await gate;
      return originalCreate(...args);
    });
  return { release, create };
};
/** Observe the real character renderer without replacing its artwork or scene ownership. */
const trackCharacterPoses = () => {
  const poses: { facing: number; animation: string }[] = [];
  vi.spyOn(characters, "createLayeredCharacter").mockImplementation(async (...args) => {
    const character = await originalCreate(...args);
    const pose = { facing: 2, animation: "idle" };
    poses.push(pose);
    const render = character.render;
    vi.spyOn(character, "render").mockImplementation((...inputs) => {
      pose.facing = inputs[2] ?? pose.facing;
      pose.animation = inputs[1] ?? "idle";
      return render(...inputs);
    });
    return character;
  });
  return poses;
};
const bodyPoint = (root: Container, tile: { width: number; height: number }) =>
  root.toGlobal({ x: tile.width / 2, y: tile.height * (0.1 + (1.8 * 0.7) / 2) });
// Selection tests use a small body budget, so their crowds stay small.
const bodyBudget = WORLD_DETAIL.travelCharacters;
beforeEach(() => {
  WORLD_DETAIL.travelCharacters = 20;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const texture = new Texture({
    source: new BufferImageSource({
      resource: new Uint8Array(4),
      width: 4096,
      height: 4096,
    }),
  });
  vi.spyOn(Assets, "load").mockImplementation(async () => texture);
  vi.spyOn(Assets, "unload").mockResolvedValue(undefined);
  vi.spyOn(maskedTextures, "acquireMaskedTexture").mockImplementation(() => ({
    resource: Promise.resolve(texture),
    release: () => {},
  }));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  WORLD_DETAIL.travelCharacters = bodyBudget;
  for (const cleanup of cleanups.splice(0)) cleanup();
  await settle();
  vi.restoreAllMocks();
});

describe("travel actor artwork loading", () => {
  it("shares a small neutral shadow across genders and outfits without pose-dependent copies", async () => {
    const { game, actors, snapshot } = fixture();
    game.visualEffects = { ...DEFAULT_VISUAL_EFFECTS };
    const female = resolveSpriteAppearance({ gender: "FEMALE" });
    female.layers = female.layers.map((layer) =>
      layer.slot === "shirt" ? { ...layer, color: "green" } : layer,
    );
    const users = [player(0), player(1, { spriteAppearance: female })];
    actors.sync(snapshot(users));
    await settle();
    await settle();
    actors.animate(frame);
    const shadows = users.map(
      (user) =>
        actors.groundEffects.shadows
          .getChildByLabel(`user:${user.userId}:ground`)!
          .getChildByLabel("shadow:avatar", true) as Sprite,
    );
    expect(shadows[0]!.texture).toBe(shadows[1]!.texture);
    expect(shadows[0]!.width).toBeCloseTo(shadows[1]!.width);
    expect(shadows[0]!.height).toBeCloseTo(shadows[1]!.height);
    expect(shadows[0]!.tint).toBe(0xffffff);
    expect(shadows[0]!.alpha).toBe(0.55);
    expect(
      actors.groundEffects.shadows.getChildByLabel("contact-ring", true),
    ).toBeNull();
    const casts = users.map(
      (user) =>
        actors.groundEffects.shadows
          .getChildByLabel(`user:${user.userId}:ground`)!
          .getChildByLabel("cast-shadow", true) as Sprite,
    );
    expect(casts[0]!.texture).toBe(casts[1]!.texture);
    actors.setSun({ x: 0.6, y: -0.4, z: 0.8, day: 1 }, false);
    actors.animate(frame);
    expect(casts[0]!.visible).toBe(true);
    expect(casts[0]!.alpha).toBeGreaterThan(0);
    const projectedWidth = () => {
      casts[0]!.updateLocalTransform();
      const matrix = casts[0]!.localTransform;
      return Math.hypot(matrix.a, matrix.b * 2);
    };
    const width = projectedWidth();
    for (const light of [
      { x: 1, y: 0, z: 0.05, day: 1 },
      { x: -1, y: 0, z: 0.05, day: 1 },
      { x: 0, y: 0.01, z: 1, day: 1 },
    ]) {
      actors.setSun(light);
      actors.animate(frame);
      expect(projectedWidth()).toBeCloseTo(width);
      const { a, b, c, d } = casts[0]!.localTransform;
      expect(Math.abs(a * d - b * c)).toBeGreaterThan(0);
    }
    actors.setSun(null);
    actors.animate(frame);
    expect(casts[0]!.visible).toBe(false);
    const texture = shadows[0]!.texture;
    actors.animate(
      { ...frame, reducedMotion: false },
      new Map<string, TravelActorMovement>([
        ["loading-0", { x: 50, y: 50, direction: "horizontal", facing: 3 }],
      ]),
      false,
    );
    expect(shadows[0]!.texture).toBe(texture);
    const foot = actors.feet(users[0]!.userId)!;
    const point = shadows[0]!.getGlobalPosition();
    expect(point.x).toBeCloseTo(foot.x);
    expect(point.y).toBeCloseTo(foot.y);
    game.visualEffects.shadows = false;
    actors.setLighting(1);
    expect(shadows[0]!.parent!.visible).toBe(false);
    game.visualEffects.shadows = true;
    actors.setLighting(1);
    expect(shadows[0]!.parent!.visible).toBe(true);
  });

  it("keeps shared player shadows in baked villages without duplicating NPC silhouettes", async () => {
    const { actors, snapshot } = fixture();
    actors.sync(
      snapshot([
        player(0),
        player(1, {
          isNpc: true,
          npcPlacementId: "shadow-npc",
          spriteAppearance: undefined,
          avatar: "npc.webp",
        }),
      ]),
    );
    await settle();
    await settle();
    actors.setSun({ x: 1, y: 0, z: 0.3, day: 1 }, false);
    actors.animate(frame);
    const groups = actors.groundEffects.shadows.children;
    const playerCast = groups
      .find((group) => group.label.startsWith("user:"))!
      .getChildByLabel("cast-shadow")!;
    const npcCast = groups
      .find((group) => group.label.startsWith("npc:"))!
      .getChildByLabel("cast-shadow")!;
    expect(playerCast.visible).toBe(true);
    expect(npcCast.visible).toBe(false);
    actors.setSun({ x: 1, y: 0, z: 0.3, day: 1 });
    actors.animate(frame);
    expect(npcCast.visible).toBe(true);
  });

  it("keeps a crowd planted while idle and after presence refreshes", async () => {
    const { actors, snapshot } = fixture();
    const users = Array.from({ length: 20 }, (_, index) =>
      player(index, { longitude: 4, latitude: 4 }),
    );
    actors.sync(snapshot(users));
    await settle();
    actors.animate(frame);
    const positions = users.map((user) => actors.feet(user.userId));
    for (const now of [3000, 6000, 12000, 30000]) {
      actors.animate({ now, delta: 1 / 30, reducedMotion: false }, undefined, false);
      expect(users.map((user) => actors.feet(user.userId))).toEqual(positions);
    }
    actors.sync(snapshot([...users].reverse()));
    actors.animate({ ...frame, now: 31000 });
    expect(users.map((user) => actors.feet(user.userId))).toEqual(positions);
  });

  it.each([0, 1])(
    "keeps scattered feet on accessible ground at terrace %s",
    (terrace) => {
      const { grid, snapshot } = fixture();
      const tile = grid.getHex({ col: 4, row: 4 })!;
      tile.terrace = terrace;
      for (const neighbor of grid) {
        if (neighbor === tile) continue;
        if (neighbor.col > tile.col) neighbor.blocked = true;
        else if (neighbor.row > tile.row) neighbor.terrace = 2;
        else
          neighbor.spec = { ...neighbor.spec, isWater: true } as typeof neighbor.spec;
      }
      const recipes = travelActorRecipes(
        snapshot(
          Array.from({ length: 20 }, (_, index) =>
            player(index, { longitude: 4, latitude: 4 }),
          ),
        ),
      );
      for (const recipe of recipes.filter((recipe) => recipe.user)) {
        const ground = grid.pointToHex(
          {
            x: tile.x + recipe.offset.x,
            y: tile.y + standingOffset(tile) + recipe.offset.y,
          },
          { allowOutside: false },
        );
        expect(ground).toBe(tile);
      }
    },
  );

  it.each([
    { random: 0, interval: 3000, turns: [1, 4, 0, 5, 3, 2] },
    { random: 0.99, interval: 6960, turns: [3, 5, 0, 4, 1, 2] },
  ])(
    "turns idle figures through adjacent facings with $interval ms pauses",
    async ({ random, interval, turns }) => {
      const poses = trackCharacterPoses();
      const { actors, snapshot } = fixture();
      const user = player();
      actors.sync(snapshot([user]));
      await settle();
      vi.spyOn(Math, "random").mockReturnValue(random);
      const load = vi.spyOn(Assets, "load");
      const loads = load.mock.calls.length;
      const feet = actors.feet(user.userId);
      const tick = (now: number) =>
        actors.animate({ now, delta: 0, reducedMotion: false });
      tick(1000);
      expect(poses[0]).toEqual({ facing: 2, animation: "idle" });
      for (const [index, facing] of turns.entries()) {
        const now = 1000 + (index + 1) * interval;
        const previous = poses[0]!.facing;
        tick(now - 1);
        expect(poses[0]!.facing).toBe(previous);
        tick(now);
        expect(poses[0]).toEqual({ facing, animation: "idle" });
        actors.sync(snapshot([{ ...user, curHealth: index + 1 }]));
      }
      // Turning samples already-loaded facings and keeps feet planted.
      expect(load).toHaveBeenCalledTimes(loads);
      expect(actors.feet(user.userId)).toEqual(feet);
    },
  );

  it("staggers idle turns independently and never catches up multiple missed turns", async () => {
    const poses = trackCharacterPoses();
    const { actors, snapshot } = fixture();
    actors.sync(snapshot([player(0), player(1)]));
    await settle();
    vi.spyOn(Math, "random")
      .mockReturnValue(0.5)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.75);
    const tick = (now: number) =>
      actors.animate({ now, delta: 0, reducedMotion: false });
    tick(1000);
    tick(3999);
    expect(poses.map((pose) => pose.facing)).toEqual([2, 2]);
    tick(4000);
    expect(poses.map((pose) => pose.facing)).toEqual([3, 2]);
    tick(6999);
    expect(poses.map((pose) => pose.facing)).toEqual([3, 2]);
    tick(7000);
    expect(poses.map((pose) => pose.facing)).toEqual([3, 3]);
    tick(100_000);
    expect(poses.map((pose) => pose.facing)).toEqual([5, 5]);
    tick(100_001);
    expect(poses.map((pose) => pose.facing)).toEqual([5, 5]);
  });

  it("lets walking own the facing and restarts the idle pause after movement or reduced motion", async () => {
    const poses = trackCharacterPoses();
    const { actors, snapshot } = fixture();
    const user = player();
    actors.sync(snapshot([user]));
    await settle();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const root = actors.container.children.find(
      (child) => child.label === `user:${user.userId}`,
    )!;
    const movement = {
      x: root.x + 10,
      y: root.y,
      direction: "horizontal" as const,
      facing: 1,
    };
    const tick = (
      now: number,
      reducedMotion = false,
      continuous = true,
      moving = false,
    ) =>
      actors.animate(
        { now, delta: 0, reducedMotion },
        new Map([
          [user.userId, { ...movement, direction: moving ? movement.direction : null }],
        ]),
        continuous,
      );
    tick(1000, false, true, true);
    expect(poses[0]).toEqual({ facing: 3, animation: "walk" });
    tick(10_000, false, true, true);
    expect(poses[0]!.facing).toBe(3);
    tick(10_001);
    tick(13_000);
    expect(poses[0]).toEqual({ facing: 3, animation: "idle" });
    tick(13_001);
    expect(poses[0]!.facing).toBe(2);
    tick(20_000, true);
    tick(20_001);
    tick(23_000);
    expect(poses[0]!.facing).toBe(2);
    tick(23_001);
    expect(poses[0]!.facing).toBe(1);
    tick(30_000, false, false);
    tick(30_001);
    tick(33_000);
    expect(poses[0]!.facing).toBe(1);
    tick(33_001);
    expect(poses[0]!.facing).toBe(4);
  });

  it("culls pursuing protectors at their live position and refreshes a stationary viewport as they cross it", () => {
    holdCharacters();
    const { actors, snapshot } = fixture();
    const grid = getBattleGrid(
      40,
      { width: 26, height: 12, biome: "ground" } as never,
      { x: 0, y: 0 },
    );
    const target = grid.getHex({ col: 24, row: 5 })!;
    const origin = grid.getHex({ col: 1, row: 5 })!;
    const bounds = {
      minX: -target.center.x,
      maxX: -target.center.x + 1,
      minY: -target.center.y,
      maxY: -target.center.y + 1,
    };
    actors.setViewport(bounds);
    const guard = player(0, {
      userId: "duty:guard",
      isVillageDuty: true,
      longitude: 1,
      latitude: 5,
      npcWander: {
        seed: "duty:guard",
        anchor: { x: 1, y: 5 },
        radius: 2,
        wildOnly: false,
        villageOnly: true,
        pursuit: {
          targetUserId: "viewer",
          startedAt: 0,
          path: [
            { x: 1, y: 5 },
            { x: 24, y: 5 },
          ],
        },
      },
    });
    actors.sync({ ...snapshot([guard]), grid });
    const roots = () =>
      actors.container.children.filter((root) => root.label === "user:duty:guard");
    expect(roots()).toHaveLength(0);
    const move = (tile: typeof target) =>
      actors.animate(
        frame,
        new Map([
          [
            "user:duty:guard",
            { x: -tile.center.x, y: -tile.center.y, direction: null, facing: 1 },
          ],
        ]),
      );
    move(target);
    expect(roots()).toHaveLength(1);
    expect(roots()[0]!.x).toBe(-target.center.x);
    expect(roots()[0]!.y).toBe(-target.center.y);
    const retained = roots()[0];
    move(target);
    actors.setViewport({ ...bounds, minX: bounds.minX + 0.00001 });
    expect(roots()[0]).toBe(retained);
    move(origin);
    expect(roots()).toHaveLength(0);
    move(target);
    expect(roots()).toHaveLength(1);
  });

  it("prioritizes a pursuing protector on screen over retained bodies outside the screen", () => {
    holdCharacters();
    const { actors, snapshot } = fixture();
    const grid = getBattleGrid(
      40,
      { width: 26, height: 12, biome: "ground" } as never,
      { x: 0, y: 0 },
    );
    const target = grid.getHex({ col: 24, row: 5 })!;
    actors.setViewport({
      minX: -target.center.x,
      maxX: -target.center.x + 1,
      minY: -target.center.y,
      maxY: -target.center.y + 1,
    });
    const guard = player(99, {
      userId: "duty:guard",
      isVillageDuty: true,
      longitude: 1,
      latitude: 5,
      npcWander: {
        seed: "duty:guard",
        anchor: { x: 1, y: 5 },
        radius: 2,
        wildOnly: false,
        pursuit: {
          targetUserId: "viewer",
          startedAt: 0,
          path: [
            { x: 1, y: 5 },
            { x: 24, y: 5 },
          ],
        },
      },
    });
    actors.sync({
      ...snapshot([
        ...Array.from({ length: 20 }, (_, i) =>
          player(i, { longitude: 21, latitude: 5 }),
        ),
        guard,
      ]),
      grid,
    });
    expect(
      actors.container.children.some((root) => root.label === "user:duty:guard"),
    ).toBe(false);
    actors.animate(
      frame,
      new Map([
        [
          "user:duty:guard",
          { x: -target.center.x, y: -target.center.y, direction: null, facing: 1 },
        ],
      ]),
    );
    expect(
      actors.container.children.filter((root) => root.label.startsWith("user:")),
    ).toHaveLength(20);
    expect(
      actors.container.children.some((root) => root.label === "user:duty:guard"),
    ).toBe(true);
  });

  it("keeps the body budget during sparse on-demand frames", () => {
    holdCharacters();
    const { actors, snapshot } = fixture();
    actors.sync(snapshot(Array.from({ length: 20 }, (_, i) => player(i))));
    for (let now = 0; now <= 440_000; now += 10_000)
      actors.animate({ ...frame, now }, undefined, false);
    expect(
      actors.container.children.filter((root) => root.label.startsWith("user:")),
    ).toHaveLength(20);
  });

  it.each(["FRIENDLY", "HOSTILE"] as const)(
    "retains visible %s NPC interactions within the twenty-body budget",
    (npcInteractionType) => {
      holdCharacters();
      const { actors, snapshot } = fixture();
      const users = Array.from({ length: 30 }, (_, i) =>
        player(i, { longitude: 4, latitude: 4, updatedAt: new Date(1000 + i) }),
      );
      users.push(
        player(99, {
          isNpc: true,
          npcPlacementId: "guide",
          npcInteractionType,
          longitude: 4,
          latitude: 4,
          updatedAt: new Date(0),
        }),
      );
      actors.sync(snapshot(users));
      const roots = actors.container.children.filter(
        (root) => root.label.startsWith("user:") || root.label.startsWith("npc:"),
      );
      expect(roots).toHaveLength(20);
      expect(roots.some((root) => root.label === "npc:guide:0:0")).toBe(true);
      const recipes = travelActorRecipes({
        ...snapshot(users),
        characterKeys: new Set(roots.map((root) => root.label)),
      });
      expect(
        recipes
          .find((recipe) => recipe.key === "npc:guide:0:0")
          ?.parts.some(
            (part) =>
              part.kind === (npcInteractionType === "HOSTILE" ? "attack" : "talk"),
          ),
      ).toBe(true);
      expect(recipes).toHaveLength(20);
    },
  );

  it("reduces a small patrol crowd in the first slow window while retaining the viewer and live players", () => {
    WORLD_DETAIL.travelCharacters = bodyBudget;
    holdCharacters();
    const { actors, snapshot } = fixture();
    actors.sync(
      snapshot([
        ...Array.from({ length: 23 }, (_, i) =>
          player(i, { userId: `duty:${i}`, isVillageDuty: true }),
        ),
        player(1, { userId: "active" }),
        player(2, { userId: "viewer" }),
      ]),
    );
    const bodies = () =>
      actors.container.children.filter((child) => child.label.startsWith("user:"));
    expect(bodies()).toHaveLength(25);
    for (let now = 0; now < 2100; now += 1000 / 30)
      actors.animate({ now, delta: 1 / 30, reducedMotion: false });
    expect(bodies()).toHaveLength(21);
    expect(bodies().map((child) => child.label)).toEqual(
      expect.arrayContaining(["user:viewer", "user:active"]),
    );
  });

  it("budgets crowded patrol artwork at two frames per second while retaining the viewer and live players", () => {
    WORLD_DETAIL.travelCharacters = WORLD_DETAIL.travelCharactersMax;
    const { actors, snapshot } = fixture();
    const patrols = Array.from({ length: 100 }, (_, i) =>
      player(i, { userId: `duty:${i}`, isVillageDuty: true }),
    );
    actors.sync(
      snapshot([
        ...patrols,
        player(1, { userId: "active" }),
        player(2, { userId: "viewer" }),
      ]),
    );
    const bodies = () =>
      actors.container.children.filter((child) => child.label.startsWith("user:"));
    expect(bodies()).toHaveLength(100);
    expect(bodies().map((child) => child.label)).toEqual(
      expect.arrayContaining(["user:viewer", "user:active"]),
    );
    for (let now = 0; now < 50_000; now += 1000 / 60)
      actors.animate({ now, delta: 1 / 60, reducedMotion: false });
    expect(bodies()).toHaveLength(100);
    for (let now = 50_000; now < 110_000; now += 500)
      actors.animate({ now, delta: 0.1, reducedMotion: false });
    expect(bodies()).toHaveLength(12);
    expect(bodies().map((child) => child.label)).toEqual(
      expect.arrayContaining(["user:viewer", "user:active"]),
    );
  });

  it("stands characters on raised terraces and walks them up and down the steps", () => {
    const { actors, grid, snapshot } = fixture();
    const raised = grid.getHex({ col: 0, row: 0 })!,
      plain = grid.getHex({ col: 1, row: 0 })!;
    raised.terrace = 2;
    actors.sync(snapshot([player(0)]));
    const root = actors.container.children.find(
      (child) => child.label === "user:loading-0",
    )!;
    expect(root.y).toBeCloseTo(-raised.center.y + standingOffset(raised));
    actors.sync(snapshot([player(0, { longitude: 1 })]));
    actors.animate({ ...frame, reducedMotion: true });
    expect(root.y).toBeCloseTo(-plain.center.y);
  });

  it("walks arrivals to a free crowd spot without moving the existing occupant", () => {
    const { actors, grid, snapshot } = fixture();
    const occupant = player(0, { longitude: 4, latitude: 4 });
    const arrival = player(1, { longitude: 3, latitude: 4 });
    actors.sync(snapshot([occupant, arrival]));
    actors.animate(frame);
    const planted = actors.feet(occupant.userId);
    const root = actors.container.getChildByLabel(`user:${arrival.userId}`)!;
    const start = { x: root.x, y: root.y };
    const users = [occupant, { ...arrival, longitude: 4 }];
    actors.sync(snapshot(users));
    expect(root.position).toMatchObject(start);
    for (let now = 0; now < 5000; now += 1000 / 60)
      actors.animate({ now, delta: 1 / 60, reducedMotion: false }, undefined, false);
    expect(actors.feet(occupant.userId)).toEqual(planted);
    const tile = grid.getHex({ col: 4, row: 4 })!;
    const target = travelActorRecipes(snapshot(users)).find(
      (recipe) => recipe.key === `user:${arrival.userId}`,
    )!;
    expect(root.x).toBeCloseTo(-tile.center.x + target.offset.x);
    expect(root.y).toBeCloseTo(-tile.center.y + target.offset.y);
    expect(actors.feet(arrival.userId)).not.toEqual(planted);
  });

  it("rings characters standing on open water, but not on frozen water or land", () => {
    const { actors, grid, snapshot, ground } = fixture();
    for (const tile of grid) tile.spec = { isWater: tile.col < 2 } as never;
    grid.getHex({ col: 1, row: 0 })!.frozen = true;
    actors.sync(snapshot([player(0), player(1), player(2)]));
    actors.animate({ ...frame, reducedMotion: false });
    const rings = ground.renderLayerChildren.find(
      (effect) => effect.label === "water-ripples",
    )!;
    const visible = () => rings.children.filter((ring) => ring.alpha > 0);
    expect(visible()).toHaveLength(1);
    const feet = actors.feet("loading-0")!,
      ring = visible()[0]!;
    expect(ring.x).toBeCloseTo(feet.x - actors.container.x);
    expect(ring.y).toBeCloseTo(feet.y - actors.container.y);
    actors.animate({ ...frame, reducedMotion: false, delta: 0.5 });
    expect(visible()).toHaveLength(1);
    // Idle rings repeat each second and fade out after their lifetime.
    actors.animate({ ...frame, reducedMotion: false, delta: 0.6 });
    expect(visible()).toHaveLength(2);
    actors.animate({ ...frame, reducedMotion: false, delta: 0.7 });
    expect(visible()).toHaveLength(1);
    actors.animate({ ...frame, reducedMotion: true, delta: 2 });
    expect(visible()).toHaveLength(0);
  });

  it("rings NPC art at the visible figure's feet, sized to its width", async () => {
    // A figure off the frame's centre whose lowest solid row is a single, offset foot.
    const width = 64,
      height = 128,
      pixels = new Uint8Array(width * height * 4);
    const fill = (x0: number, x1: number, y0: number, y1: number) => {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) pixels[(y * width + x) * 4 + 3] = 255;
    };
    fill(8, 40, 30, 118);
    fill(30, 36, 118, 120);
    const art = new Texture({
      source: new BufferImageSource({ resource: pixels, width, height }),
    });
    const blank = new Texture({
      source: new BufferImageSource({
        resource: new Uint8Array(4),
        width: 4096,
        height: 4096,
      }),
    });
    vi.spyOn(Assets, "load").mockImplementation(async (input) =>
      JSON.stringify(input).includes("figure-art") ? art : blank,
    );
    const { actors, grid, snapshot, ground } = fixture();
    for (const tile of grid) tile.spec = { isWater: true } as never;
    const figure = player(0, {
      isNpc: true,
      npcPlacementId: "guide",
      npcInteractionType: "FRIENDLY",
      avatar: "figure-art.webp",
      avatarLight: "figure-art.webp",
      spriteAppearance: undefined,
    });
    actors.sync(snapshot([figure, player(1)]));
    await settle();
    await settle();
    actors.animate({ ...frame, reducedMotion: false });
    const root = actors.container.children.find(
      (child) => child.label === "npc:guide:0:0",
    )!;
    const sprites = (node: Container): Sprite[] =>
      node.children.flatMap((child) => [
        ...(child instanceof Sprite ? [child] : []),
        ...sprites(child),
      ]);
    const avatar = sprites(root).find(
      (sprite) =>
        sprite.texture.source === art.source && sprite.label !== "cast-shadow",
    )!;
    const rings = ground.renderLayerChildren.find(
      (effect) => effect.label === "water-ripples",
    )!;
    const near = (point: { x: number; y: number }) =>
      rings.children
        .filter((ring) => ring.alpha > 0)
        .sort(
          (a, b) =>
            Math.hypot(
              a.getGlobalPosition().x - point.x,
              a.getGlobalPosition().y - point.y,
            ) -
            Math.hypot(
              b.getGlobalPosition().x - point.x,
              b.getGlobalPosition().y - point.y,
            ),
        )[0]!;
    // Under the figure's middle (x 24), not its lowest foot (x 33), on the solid bottom row.
    // The avatar draws a trimmed view of the source; map source pixels into its local space.
    const view = avatar.texture;
    const feet = avatar.toGlobal({
      x: 24 - view.frame.x + (view.trim?.x ?? 0) - avatar.anchor.x * view.orig.width,
      y: 120 - view.frame.y + (view.trim?.y ?? 0) - avatar.anchor.y * view.orig.height,
    });
    const ring = near(feet);
    expect(ring.getGlobalPosition().x).toBeCloseTo(feet.x);
    expect(ring.getGlobalPosition().y).toBeCloseTo(feet.y);
    const characterRing = near(actors.container.toGlobal(actors.feet("loading-1")!));
    const figureWidth = 32 * Math.abs(avatar.scale.x),
      characterWidth = (grid.getHex({ col: 0, row: 0 })!.height * 1.8 * 0.7 * 24) / 64;
    expect(ring.scale.x / characterRing.scale.x).toBeCloseTo(
      Math.min(2.5, Math.max(0.6, figureWidth / characterWidth)),
    );
  });

  it("keeps moving contact effects on the ground and batches emitter pools together", async () => {
    const { actors, snapshot, ground } = fixture();
    actors.sync(snapshot([player(0), player(1)]));
    await settle();
    // Rings, contact shadows and light pools leave the shared ground layer for two groups
    // of their own, so upright figures batch with the scenery and re-sorts skip them.
    expect(ground.renderLayerChildren).toHaveLength(0);
    const { shadows, lights } = actors.groundEffects;
    expect(shadows.isRenderGroup && lights.isRenderGroup).toBe(true);
    expect(
      shadows.children.map((effects) => effects.children.map((child) => child.label)),
    ).toEqual([
      ["cast-shadow", "scenery-shadows"],
      ["cast-shadow", "scenery-shadows"],
    ]);
    expect(
      lights.children.map((effects) => effects.children.map((child) => child.label)),
    ).toEqual([["scenery-lights"], ["scenery-lights"]]);
    const root = actors.container.getChildByLabel("user:loading-0")!;
    const light = lights.getChildByLabel("user:loading-0:lights")!.children[0]!;
    actors.animate(frame);
    const before = light.toGlobal({ x: 0, y: 0 });
    actors.animate(
      frame,
      new Map([
        ["loading-0", { x: root.x + 12, y: root.y, direction: null, facing: 1 }],
      ]),
    );
    expect(light.toGlobal({ x: 0, y: 0 }).x - before.x).toBeCloseTo(12);
    actors.sync(snapshot([player(0)]));
    expect(shadows.children).toHaveLength(1);
    expect(lights.children).toHaveLength(1);
  });
  it("bounds crowd placement work by the visible body budget", () => {
    holdCharacters();
    const { actors, grid, snapshot } = fixture();
    const users = Array.from({ length: 264 }, (_, i) =>
      player(i, { longitude: 4, latitude: 4 }),
    );
    const tile = grid.getHex({ col: 4, row: 4 })!;
    actors.setViewport({
      minX: -tile.center.x,
      maxX: -tile.center.x + 100,
      minY: -tile.center.y,
      maxY: -tile.center.y + 100,
    });
    const lookup = vi.spyOn(grid, "getHex");
    actors.sync(snapshot(users));
    // Terrain checks are bounded by the visible body budget, independent of raw occupancy.
    expect(lookup.mock.calls.length).toBeLessThan(
      24 * WORLD_DETAIL.travelCharacters + 10,
    );
    lookup.mockClear();
    actors.sync(snapshot(users));
    // Retained ground spots need no further candidate terrain checks.
    expect(lookup.mock.calls.length).toBeLessThan(10);
    expect(
      actors.container.children.filter((root) => root.label.startsWith("user:")),
    ).toHaveLength(20);
  });

  it("keeps hover eligibility current after occupancy and health updates", async () => {
    const { actors, snapshot } = fixture();
    const target = player(0, { longitude: 4, latitude: 4 }),
      neighbor = player(1, { longitude: 5, latitude: 4 });
    actors.sync(snapshot([target, neighbor]));
    await settle();
    const root = actors.container.getChildByLabel("user:loading-0")!;
    // Hidden controls leave the scene graph until their actor is hovered.
    expect(root.getChildByLabel("info", true)).toBeNull();
    actors.hover("user:loading-0");
    const info = root.getChildByLabel("info", true)!,
      heal = root.getChildByLabel("heal", true)!;
    const shown = (control: Container) => control.visible && !!control.parent;
    expect(shown(info)).toBe(true);
    expect(shown(heal)).toBe(true);
    actors.sync(snapshot([target, { ...neighbor, longitude: 4 }]));
    expect(shown(info)).toBe(false);
    expect(shown(heal)).toBe(false);
    actors.sync(snapshot([{ ...target, curHealth: target.maxHealth }, neighbor]));
    expect(shown(info)).toBe(true);
    expect(shown(heal)).toBe(false);
    actors.hover(null);
    expect(shown(info)).toBe(false);
  });

  it("retains loaded actors as crowd members leave", async () => {
    holdCharacters();
    const { actors, snapshot } = fixture();
    const users = Array.from({ length: 4 }, (_, i) =>
      player(i, { longitude: 4, latitude: 4 }),
    );
    actors.sync(snapshot(users));
    const bodies = actors.container.children.filter((root) =>
      root.label?.startsWith("user:"),
    );
    actors.sync(snapshot(users.slice(0, 3)));
    expect(
      actors.container.children.filter((root) => root.label?.startsWith("user:")),
    ).toEqual(bodies.slice(0, 3));
    actors.sync(snapshot(users.slice(0, 2)));
    expect(
      actors.container.children.filter((root) => root.label?.startsWith("user:")),
    ).toEqual(bodies.slice(0, 2));
  });
  it("holds keys across disjoint planes and checks nonadjacent artwork when moving sideways into overlap", () => {
    holdCharacters();
    const bounds = new WeakMap<Container, WorldBounds>();
    const { actors, grid, stage, depth, snapshot } = fixture(bounds);
    const user = player(0, { longitude: 4, latitude: 4 });
    actors.sync(snapshot([user]));
    const root = actors.container.children[0]!,
      key = root.zIndex,
      x = root.x,
      y = root.y;
    const scenery = [-20, -10, 200].map((offset, i) => {
      const object = new Graphics().rect(-20, -200, 40, 400).fill(0xffffff);
      object.position.set(x + (i + 1) * 2000, y);
      object.zIndex = key + offset;
      bounds.set(object, {
        minX: object.x - 20,
        maxX: object.x + 20,
        minY: y - 200,
        maxY: y + 200,
      });
      stage.addChild(object);
      depth.attach(object);
      return object;
    });
    depth.sortRenderLayerChildren();
    stage.renderGroup!.structureDidChange = false;
    const move = (nextX: number, nextY: number) =>
      actors.animate(
        frame,
        new Map([[user.userId, { x: nextX, y: nextY, direction: null, facing: 1 }]]),
      );
    move(x, y + 30);
    expect(root.zIndex).toBe(key);
    expect(stage.renderGroup!.structureDidChange).toBe(false);
    expect(depth.renderLayerChildren).toEqual([
      scenery[0]!,
      scenery[1]!,
      root,
      scenery[2]!,
    ]);
    move(x + 2000, y + 30);
    const tile = grid.getHex({ col: 4, row: 4 })!;
    expect(root.zIndex).toBeCloseTo(
      -(root.y + tile.height * (0.1 + (1.8 * 0.7 * 4) / 64)),
    );
    expect(depth.renderLayerChildren[0]).toBe(root);
  });
  it("retains parallel actors without scanning beyond their correct depth neighbours", () => {
    holdCharacters();
    const bounds = new WeakMap<Container, WorldBounds>();
    const { actors, stage, depth, snapshot } = fixture(bounds);
    const users = Array.from({ length: 80 }, (_, i) =>
      player(i, { longitude: i % 10, latitude: Math.floor(i / 10) }),
    );
    actors.sync(snapshot(users));
    const roots = actors.container.children.filter((root) =>
      root.label?.startsWith("user:"),
    );
    expect(roots).toHaveLength(20);
    const move = (offset: number) =>
      actors.animate(
        frame,
        new Map(
          roots.map((root, i) => [
            root.label.slice("user:".length),
            { x: i * 100, y: i * 40 + offset, direction: null, facing: 1 },
          ]),
        ),
      );
    move(0);
    const keys = roots.map((root) => root.zIndex);
    stage.renderGroup!.structureDidChange = false;
    move(1);
    expect(roots.map((root) => root.zIndex)).toEqual(keys);
    expect(stage.renderGroup!.structureDidChange).toBe(false);
  });
  it("refreshes held ordering for expanded actor artwork and unknown scenery", () => {
    holdCharacters();
    const bounds = new WeakMap<Container, WorldBounds>();
    const { actors, stage, depth, snapshot } = fixture(bounds);
    const user = player(0, { longitude: 4, latitude: 4 });
    actors.sync(snapshot([user]));
    const root = actors.container.children[0]!,
      key = root.zIndex,
      x = root.x,
      y = root.y;
    const object = new Graphics().rect(-10, -100, 20, 200).fill(0xffffff);
    object.position.set(x + 150, y);
    object.zIndex = key - 10;
    stage.addChild(object);
    depth.attach(object);
    bounds.set(object, {
      minX: object.x - 10,
      maxX: object.x + 10,
      minY: y - 100,
      maxY: y + 100,
    });
    depth.sortRenderLayerChildren();
    const move = (dy: number) =>
      actors.animate(
        frame,
        new Map([[user.userId, { x, y: y + dy, direction: null, facing: 1 }]]),
      );
    move(20);
    expect(root.zIndex).toBe(key);
    root.addChild(new Graphics().rect(0, -100, 192, 100).fill(0xffffff));
    move(20);
    expect(root.zIndex).toBeCloseTo(key - 20);
    move(0);
    expect(root.zIndex).toBeCloseTo(key);
    bounds.delete(object);
    move(20);
    expect(root.zIndex).toBeCloseTo(key - 20);
    actors.container.y += 500;
    move(20);
    expect(root.zIndex).toBeCloseTo(key - 520);
  });
  it("retains painter keys between contact-order crossings and updates them across scenery", () => {
    holdCharacters();
    const { actors, grid, stage, depth, snapshot } = fixture();
    const user = player(0, { longitude: 4, latitude: 4 });
    actors.sync(snapshot([user]));
    const root = actors.container.children[0]!,
      key = root.zIndex,
      tile = grid.getHex({ col: 4, row: 4 })!;
    const scenery = [-20, 20].map((offset) => {
      const sprite = new Container();
      sprite.zIndex = key + offset;
      stage.addChild(sprite);
      depth.attach(sprite);
      return sprite;
    });
    const move = (y: number) =>
      actors.animate(
        frame,
        new Map([[user.userId, { x: root.x, y, direction: null, facing: 1 }]]),
      );
    move(root.y);
    stage.renderGroup!.structureDidChange = false;
    const y = root.y;
    move(y + 1);
    expect(root.zIndex).toBe(key);
    expect(root.y).toBe(y + 1);
    expect(stage.renderGroup!.structureDidChange).toBe(false);
    expect(depth.renderLayerChildren).toEqual([scenery[0]!, root, scenery[1]!]);
    move(y + 30);
    expect(root.zIndex).toBeCloseTo(
      -(root.y + tile.height * (0.1 + (1.8 * 0.7 * 4) / 64)),
    );
    expect(depth.renderLayerChildren).toEqual([root, ...scenery]);
  });
  it.each([false, true])(
    "orders crossing actors and inserted scenery by live contact planes (bounds: %s)",
    (spatial) => {
      holdCharacters();
      const { actors, grid, stage, depth, snapshot } = fixture(
        spatial ? new WeakMap() : undefined,
      );
      let users = [
        player(0, { longitude: 4, latitude: 4 }),
        player(1, { longitude: 5, latitude: 5 }),
      ];
      actors.sync(snapshot(users));
      const offset =
        grid.getHex({ col: 4, row: 4 })!.height * (0.1 + (1.8 * 0.7 * 4) / 64);
      const fixed = new Container();
      fixed.zIndex = -100;
      stage.addChild(fixed);
      depth.attach(fixed);
      const tile = grid.getHex({ col: 4, row: 4 })!;
      // A walking figure spans 24 of its frame's 64 columns and 48 rows above its feet.
      const figure = (root: Container) => {
        const size = tile.height * 1.8 * 0.7;
        const x = root.x + tile.width / 2,
          y = root.y + tile.height * (0.1 + (1.8 * 0.7) / 2) - (size * 28) / 64;
        return {
          minX: x - (size * 12) / 64,
          maxX: x + (size * 12) / 64,
          minY: y,
          maxY: y + (size * 48) / 64,
        };
      };
      const overlap = (a: WorldBounds, b: WorldBounds) =>
        a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
      let now = frame.now;
      const check = (a: number, b: number) => {
        // Actors passing each other re-sort in their own slot, a fraction of a second apart.
        now += 200;
        actors.animate(
          { ...frame, now },
          new Map(
            users.map((user, index) => [
              user.userId,
              {
                x: 100 + index * 10,
                y: -(index ? b : a) - offset - actors.container.y,
                direction: null,
                facing: 1,
              },
            ]),
          ),
        );
        const contact = (root: Container) =>
          root === fixed ? root.zIndex : -(root.y + offset + actors.container.y);
        const order = depth.renderLayerChildren;
        for (let i = 0; i < order.length; i++)
          for (let j = i + 1; j < order.length; j++) {
            const first = order[i]!,
              second = order[j]!;
            // Actors whose figures do not touch may keep a stale order until they do.
            if (
              spatial &&
              first !== fixed &&
              second !== fixed &&
              !overlap(figure(first), figure(second))
            )
              continue;
            expect(contact(first)).toBeLessThanOrEqual(contact(second));
          }
      };
      for (let i = 0; i < 100; i++)
        check(-100 + 35 * Math.sin(i * 0.7), -100 + 35 * Math.cos(i * 0.4));
      check(20, 25);
      check(28, 29);
      fixed.zIndex = 27;
      check(28, 29);
      users = [users[0]!, player(2, { longitude: 5, latitude: 5 })];
      actors.sync(snapshot(users));
      check(-120, -90);
      actors.container.y += 500;
      check(-85, -115);
    },
  );
  it("lets crossings caused only by wildlife wait for the next depth sort", () => {
    holdCharacters();
    const { actors, grid, stage, depth, snapshot } = fixture();
    actors.sync(
      snapshot([
        player(0, {
          longitude: 4,
          latitude: 4,
          isNpc: true,
          npcPlacementId: "herd",
          npcInteractionType: "AMBIENT",
          avatar: "deer.png",
        }),
      ]),
    );
    const offset =
      grid.getHex({ col: 4, row: 4 })!.height * (0.1 + (1.8 * 0.7 * 4) / 64);
    const fixed = new Container();
    fixed.zIndex = -100;
    stage.addChild(fixed);
    depth.attach(fixed);
    const root = actors.container.children[0]!;
    const place = (now: number, contact: number) =>
      actors.animate(
        { ...frame, now },
        new Map([
          [
            "npc:herd:0:0",
            {
              x: 100,
              y: -contact - offset - actors.container.y,
              direction: null,
              facing: 1,
            },
          ],
        ]),
      );
    const behindScenery = () =>
      depth.renderLayerChildren.indexOf(root) <
      depth.renderLayerChildren.indexOf(fixed);
    place(1000, -150);
    expect(behindScenery()).toBe(true);
    place(1100, -50);
    expect(behindScenery()).toBe(true);
    place(1300, -50);
    expect(behindScenery()).toBe(false);
  });
  it("preserves a roaming NPC's rectangular artwork proportions", async () => {
    const texture = new Texture({
      source: new BufferImageSource({
        resource: new Uint8Array(4 * 8 * 4),
        width: 4,
        height: 8,
      }),
    });
    vi.spyOn(Assets, "load").mockImplementation(async () => texture);
    cleanups.push(() => texture.destroy(true));
    const { actors, snapshot } = fixture();
    actors.sync(
      snapshot([
        player(0, {
          isNpc: true,
          spriteAppearance: undefined,
          avatar: "rectangular-npc.png",
        }),
      ]),
    );
    await settle();
    const figure = actors.container.children[0]!.getChildByLabel(
      "avatar",
      true,
    ) as Sprite;
    expect(Math.abs(figure.scale.x)).toBeCloseTo(Math.abs(figure.scale.y));
    expect(figure.width / figure.height).toBeCloseTo(0.5);
  });
  it("sorts a loaded NPC by its visible feet after transparent padding and sector offsets", async () => {
    const pixels = new Uint8Array(4 * 8 * 4);
    for (let y = 1; y < 6; y++)
      for (let x = 1; x < 3; x++) pixels[(y * 4 + x) * 4 + 3] = 255;
    const texture = new Texture({
      source: new BufferImageSource({ resource: pixels, width: 4, height: 8 }),
    });
    vi.spyOn(Assets, "load").mockImplementation(async () => texture);
    cleanups.push(() => texture.destroy(true));
    const { actors, snapshot, stage, depth } = fixture();
    actors.sync(
      snapshot([
        player(0, {
          isNpc: true,
          spriteAppearance: undefined,
          avatar: "padded-depth-npc.png",
        }),
      ]),
    );
    await settle();
    const root = actors.container.children[0]!;
    const figure = root.getChildByLabel("avatar", true) as Sprite;
    const foot =
      figure.y + figure.scale.y * figure.texture.orig.height * (1 - figure.anchor.y);
    // A depth crossing makes retained ordering publish the loaded avatar's ground contact.
    const obstacle = new Container();
    obstacle.zIndex = (root.zIndex - root.y - foot) / 2;
    stage.addChild(obstacle);
    depth.attach(obstacle);
    depth.sortRenderLayerChildren();
    for (const offset of [0, 500, -200]) {
      actors.container.y = offset;
      actors.animate(frame);
      expect(root.zIndex).toBeCloseTo(-(root.y + foot + offset));
    }
  });

  it("reaches a multi-tile presence update in one still frame without replaying its path", async () => {
    const { actors, grid, snapshot } = fixture();
    const user = player(0, { longitude: 4, latitude: 4 });
    actors.sync(snapshot([user]));
    await settle();
    const root = actors.container.children[0]!;
    actors.sync(snapshot([{ ...user, latitude: 8 }]));
    actors.animate({ ...frame, reducedMotion: true });
    const tile = grid.getHex({ col: 4, row: 8 })!;
    expect(root.position).toMatchObject({ x: -tile.center.x, y: -tile.center.y });
    actors.animate({ ...frame, now: 1200, reducedMotion: false });
    expect(root.position).toMatchObject({ x: -tile.center.x, y: -tile.center.y });
  });

  it.each([false, true])(
    "retains the crowd spot through a published arrival and its expired clock (reduced motion: %s)",
    (reducedMotion) => {
      holdCharacters();
      const { actors, grid, snapshot } = fixture();
      const occupant = player(0, { longitude: 4, latitude: 4 });
      const arriving = player(1, { longitude: 3, latitude: 4 });
      actors.sync(snapshot([occupant, arriving]));
      actors.animate(frame);
      const planted = actors.feet(occupant.userId);
      const users = [occupant, { ...arriving, longitude: 4 }];
      actors.sync(snapshot(users));
      const offset = travelActorRecipes(snapshot(users)).find(
        (recipe) => recipe.key === `user:${arriving.userId}`,
      )!.offset;
      expect(Math.hypot(offset.x, offset.y)).toBeGreaterThan(0);
      const tile = grid.getHex({ col: 4, row: 4 })!;
      const to = { x: -tile.center.x, y: -tile.center.y + standingOffset(tile) };
      const root = actors.container.getChildByLabel(`user:${arriving.userId}`)!;
      const tick = { ...frame, reducedMotion };
      const movement = new Map<string, TravelActorMovement>([
        [arriving.userId, { ...to, to, direction: null, facing: 1 }],
      ]);
      actors.animate(tick, movement);
      const expected = { x: to.x + offset.x, y: to.y + offset.y };
      expect(root.position).toMatchObject(expected);
      for (let now = 1200; now < 2000; now += 16)
        actors.animate({ ...tick, now }, undefined, false);
      expect(root.position).toMatchObject(expected);
      expect(actors.feet(occupant.userId)).toEqual(planted);
      // Presence confirmation must neither apply the offset twice nor pull the actor back to the tile centre.
      actors.sync(snapshot(users));
      actors.animate(tick);
      expect(root.position).toMatchObject(expected);
      expect(movement.get(arriving.userId)!.to).toEqual(to);
    },
  );

  it("does not replay queued network waypoints after a timed walk finishes", async () => {
    const { actors, grid, snapshot } = fixture();
    const user = player(0, { longitude: 4, latitude: 4 });
    actors.sync(snapshot([user]));
    await settle();
    const root = actors.container.children[0]!;
    for (const latitude of [5, 6]) {
      actors.sync(snapshot([{ ...user, latitude }]));
      const tile = grid.getHex({ col: 4, row: latitude })!;
      const movements = new Map<string, TravelActorMovement>([
        [
          user.userId,
          {
            x: -tile.center.x,
            y: -tile.center.y,
            direction: null,
            facing: 1,
          },
        ],
      ]);
      actors.animate({ ...frame, reducedMotion: false }, movements);
      expect(root.position).toMatchObject({ x: -tile.center.x, y: -tile.center.y });
    }
    const arrived = { x: root.x, y: root.y };
    // The published edge is removed once its clock ends, before the server confirmation can refetch.
    for (let tick = 0; tick < 12; tick++) {
      actors.animate({ ...frame, now: 1200 + tick * 16, reducedMotion: false });
      expect(root.position).toMatchObject(arrived);
    }
    actors.sync(snapshot([{ ...user, latitude: 6 }]));
    actors.animate({ ...frame, reducedMotion: false });
    expect(root.position).toMatchObject(arrived);
    // A later authoritative update still uses ordinary remote-actor interpolation.
    actors.sync(snapshot([{ ...user, latitude: 7 }]));
    actors.animate({ ...frame, reducedMotion: false });
    expect(root.y).not.toBe(arrived.y);
  });

  it("caps pending characters at twenty and keeps their bodies pickable", async () => {
    const pending = holdCharacters();
    const { actors, grid, depth, snapshot } = fixture();
    actors.sync(snapshot(Array.from({ length: 100 }, (_, index) => player(index))));
    expect(pending.create).toHaveBeenCalledTimes(20);
    expect(actors.container.children).toHaveLength(20);
    const bodies = actors.container.children.filter((root) =>
      root.label.startsWith("user:"),
    );
    expect(bodies).toHaveLength(20);
    for (const root of bodies) {
      const index = Number(root.label.slice("user:loading-".length));
      const tile = grid.getHex({ col: index % 10, row: Math.floor(index / 10) })!;
      const body = root.children.find((child) => child.label === "avatar");
      expect(body).toBeInstanceOf(Graphics);
      expect(body?.visible).toBe(true);
      expect(root.parentRenderLayer).toBe(depth);
      expect(root.zIndex).toBeCloseTo(
        -(root.y + tile.height * (0.1 + (1.8 * 0.7 * 4) / 64)),
      );
      const point = bodyPoint(root, tile);
      expect(actors.hit(point.x, point.y)).toMatchObject({
        type: "avatar",
        userId: `loading-${index}`,
      });
    }
    pending.release();
    await settle();
    expect(
      actors.container.children.every(
        (root) => !root.children.some((child) => child.label === "avatar"),
      ),
    ).toBe(true);
  });

  it("shows the grey stand-in only once a figure's art has taken a while", () => {
    holdCharacters();
    vi.useFakeTimers();
    try {
      const { actors, snapshot } = fixture();
      actors.sync(snapshot([player(0)]));
      const body = actors.container.children[0]?.children.find(
        (child) => child.label === "avatar",
      );
      expect(body?.alpha).toBe(0);
      vi.advanceTimersByTime(299);
      expect(body?.alpha).toBe(0);
      vi.advanceTimersByTime(1);
      expect(body?.alpha).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retains the viewer, promotes real movement and ignores activity-only updates", () => {
    holdCharacters();
    const { actors, snapshot } = fixture();
    let users = Array.from({ length: 30 }, (_, i) =>
      player(i, { longitude: 4, latitude: 4, updatedAt: new Date(i) }),
    );
    users.push(
      player(99, {
        userId: "viewer",
        longitude: 4,
        latitude: 4,
        updatedAt: new Date(0),
      }),
    );
    actors.sync(snapshot(users));
    const bodies = () =>
      actors.container.children.filter((root) => root.label.startsWith("user:"));
    expect(bodies()).toHaveLength(20);
    expect(bodies().some((root) => root.label === "user:viewer")).toBe(true);
    expect(bodies().some((root) => root.label === "user:loading-0")).toBe(false);
    const original = bodies();
    users = users.map((user) =>
      user.userId === "loading-0"
        ? { ...user, updatedAt: new Date(999999), curHealth: 10 }
        : user,
    );
    actors.sync(snapshot(users));
    expect(bodies()).toEqual(original);
    users = users.map((user) =>
      user.userId === "loading-0" ? { ...user, latitude: 5 } : user,
    );
    actors.sync(snapshot(users));
    expect(bodies()).toHaveLength(20);
    expect(bodies().some((root) => root.label === "user:loading-0")).toBe(true);
    expect(bodies().some((root) => root.label === "user:viewer")).toBe(true);
  });

  it("fills the screen from its own crowd instead of reserving slots for recently active offscreen users", () => {
    holdCharacters();
    const { actors, grid, snapshot } = fixture();
    const users = Array.from({ length: 40 }, (_, i) =>
      player(i, {
        longitude: i < 20 ? 1 : 8,
        latitude: i < 20 ? 1 : 8,
        updatedAt: new Date(i),
      }),
    );
    const tile = grid.getHex({ col: 1, row: 1 })!;
    actors.setViewport({
      minX: -tile.center.x,
      maxX: -tile.center.x + 1,
      minY: -tile.center.y,
      maxY: -tile.center.y + 1,
    });
    actors.sync(snapshot(users));
    let bodies = actors.container.children.filter((root) =>
      root.label.startsWith("user:"),
    );
    expect(bodies).toHaveLength(20);
    expect(
      bodies.every((root) => Number(root.label.slice("user:loading-".length)) < 20),
    ).toBe(true);
    const next = grid.getHex({ col: 8, row: 8 })!;
    actors.setViewport({
      minX: -next.center.x,
      maxX: -next.center.x + 1,
      minY: -next.center.y,
      maxY: -next.center.y + 1,
    });
    bodies = actors.container.children.filter((root) => root.label.startsWith("user:"));
    expect(bodies).toHaveLength(20);
    expect(
      bodies.every((root) => Number(root.label.slice("user:loading-".length)) >= 20),
    ).toBe(true);
  });

  it("reuses viewport membership between exact visibility boundaries and refreshes it after source changes", () => {
    holdCharacters();
    const { actors, grid, snapshot } = fixture();
    const users = Array.from({ length: 30 }, (_, i) =>
      player(i, { longitude: i < 20 ? 1 : 8, latitude: i < 20 ? 1 : 8 }),
    );
    const tile = grid.getHex({ col: 1, row: 1 })!;
    const bounds = {
      minX: -tile.center.x + 0.371,
      maxX: -tile.center.x + 1.371,
      minY: -tile.center.y + 0.371,
      maxY: -tile.center.y + 1.371,
    };
    actors.setViewport(bounds);
    actors.sync(snapshot(users));
    const lookup = vi.spyOn(grid, "getHex");
    try {
      actors.setViewport({ ...bounds });
      actors.setViewport({
        minX: bounds.minX + 0.00001,
        maxX: bounds.maxX + 0.00001,
        minY: bounds.minY + 0.00001,
        maxY: bounds.maxY + 0.00001,
      });
      expect(lookup).not.toHaveBeenCalled();
      const next = grid.getHex({ col: 8, row: 8 })!;
      lookup.mockClear();
      const reused = {
        minX: -next.center.x,
        maxX: -next.center.x + 1,
        minY: -next.center.y,
        maxY: -next.center.y + 1,
      };
      actors.setViewport(reused);
      expect(lookup).toHaveBeenCalled();
      lookup.mockClear();
      Object.assign(reused, bounds);
      actors.setViewport(reused);
      expect(lookup).toHaveBeenCalled();
      lookup.mockClear();
      actors.sync(snapshot(users.map((user) => ({ ...user, latitude: 2 }))));
      expect(lookup).toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
    }
  });

  it("orders a batch of movement edges by their published clock instead of the source array", () => {
    holdCharacters();
    const { actors, snapshot } = fixture();
    const users = Array.from({ length: 30 }, (_, i) =>
      player(i, { longitude: 4, latitude: 5 }),
    );
    users.push(player(99, { userId: "viewer", longitude: 4, latitude: 5 }));
    const source = snapshot(users);
    source.motionSteps = new Map(
      users.slice(0, 21).map((user, i) => [
        user.userId,
        {
          from: { sector: 724, x: 4, y: 4 },
          to: { sector: 724, x: 4, y: 5 },
          startedAt: 100 - i,
          direction: "north" as const,
          facing: 1 as const,
        },
      ]),
    );
    actors.sync(source);
    const ids = actors.container.children
      .filter((root) => root.label.startsWith("user:"))
      .map((root) => root.label);
    expect(ids).toHaveLength(20);
    expect(ids).toContain("user:viewer");
    for (let i = 0; i < 19; i++) expect(ids).toContain(`user:loading-${i}`);
  });

  it("atomically replaces the placeholder at the retained foot, scale and current position", async () => {
    const pending = holdCharacters();
    const { game, actors, grid, snapshot, stage, depth } = fixture();
    actors.container.position.set(90, -70);
    actors.sync(snapshot([player(0)]));
    const root = actors.container.children[0]!;
    const scenery = new Container();
    scenery.zIndex = root.zIndex - 5;
    stage.addChild(scenery);
    depth.attach(scenery);
    const fallback = root.children.find((child) => child.label === "avatar")!;
    const tile = grid.getHex({ col: 0, row: 0 })!;
    expect(fallback.scale.x).toBeCloseTo(tile.height * 1.8 * 0.7);
    expect(fallback.scale.y).toBeCloseTo(-tile.height * 1.8 * 0.7);
    expect(fallback.y - fallback.scale.x / 2).toBeCloseTo(tile.height * 0.1);
    actors.sync(snapshot([player(0, { longitude: 1 })]));
    actors.animate(frame);
    const expectedBounds = fallback.getBounds();
    const expectedPosition = root.position.clone();
    pending.release();
    await settle();
    expect(game.invalidate).toHaveBeenCalled();
    const body = root.children
      .at(-1)!
      .children.find((child) => child.label === "avatar")!;
    expect(actors.container.children[0]).toBe(root);
    expect(root.position).toMatchObject(expectedPosition);
    expect(fallback.destroyed).toBe(true);
    const bounds = body.getBounds();
    for (const key of ["minX", "maxX", "minY", "maxY"] as const)
      expect(bounds[key]).toBeCloseTo(expectedBounds[key]);
    expect(root.zIndex).toBeCloseTo(
      -(root.y + tile.height * (0.1 + (1.8 * 0.7 * 4) / 64) + actors.container.y),
    );
    const point = body.getGlobalPosition();
    expect(actors.hit(point.x, point.y)).toMatchObject({
      type: "avatar",
      userId: "loading-0",
    });
  });

  it("keeps the neutral body when both character atlases and the portrait fail", async () => {
    vi.spyOn(characters, "createLayeredCharacter").mockRejectedValue(
      new Error("atlas failed"),
    );
    vi.spyOn(Assets, "load").mockRejectedValue(new Error("portrait failed"));
    const { actors, grid, snapshot } = fixture();
    actors.sync(snapshot([player(0)]));
    actors.animate(frame);
    await settle();
    const root = actors.container.children[0]!;
    const tile = grid.getHex({ col: 0, row: 0 })!;
    const body = root.children.find((child) => child.label === "avatar");
    expect(body).toBeInstanceOf(Graphics);
    const point = bodyPoint(root, tile);
    expect(actors.hit(point.x, point.y)).toMatchObject({
      type: "avatar",
      userId: "loading-0",
    });
    root.visible = false;
    expect(actors.hit(point.x, point.y)).toBeNull();
    root.visible = true;
    actors.container.visible = false;
    expect(actors.hit(point.x, point.y)).toBeNull();
  });

  it.each(["remove", "replace", "gender change", "dispose"] as const)(
    "ignores late artwork after actor %s",
    async (action) => {
      const { promise: gate, resolve: release } = deferred<void>();
      cleanups.push(release);
      const loaded: Container[] = [];
      vi.spyOn(characters, "createLayeredCharacter").mockImplementation(
        async (...args) => {
          const character = await originalCreate(...args);
          loaded.push(character.sprite);
          await gate;
          return character;
        },
      );
      const { actors, overlay, snapshot, dispose } = fixture();
      actors.sync(snapshot([player(0)]));
      await settle();
      const root = actors.container.children[0]!;
      const fallback = root.children.find((child) => child.label === "avatar")!;
      expect(loaded).toHaveLength(1);
      if (action === "dispose") dispose();
      else
        actors.sync(
          snapshot(
            action === "remove"
              ? []
              : [
                  player(
                    0,
                    action === "gender change"
                      ? {
                          spriteAppearance: resolveSpriteAppearance({
                            gender: "Female",
                          }),
                        }
                      : { allianceStatus: "ENEMY" },
                  ),
                ],
          ),
        );
      expect(root.destroyed).toBe(true);
      expect(fallback.destroyed).toBe(true);
      expect(loaded[0]?.destroyed).toBe(true);
      release();
      await settle();
      expect(
        overlay.renderLayerChildren.every((control) => control.parent?.parent !== root),
      ).toBe(true);
      if (action === "remove") expect(actors.container.children).toHaveLength(0);
      if (action === "replace" || action === "gender change") {
        expect(actors.container.children).toHaveLength(1);
        expect(actors.container.children[0]).not.toBe(root);
      }
    },
  );

  it.each([false, true])(
    "upgrades anonymous uniforms without selecting personal art (ANBU: %s)",
    async (anbu) => {
      const pending = holdCharacters();
      const { actors, snapshot } = fixture();
      const appearance = anonymousSpriteAppearance(anbu);
      actors.sync(
        snapshot([
          player(0, {
            isMasked: true,
            spriteAppearance: appearance,
            avatarLight: "personal-art.png",
          }),
        ]),
      );
      const root = actors.container.children[0]!;
      const fallback = root.children.find(
        (child) => child.label === "avatar",
      ) as Graphics;
      expect(fallback.context.fillStyle.color).toBe(0x89929e);
      expect(pending.create.mock.calls[0]?.[1]).toEqual(appearance);
      pending.release();
      await settle();
      expect(fallback.destroyed).toBe(true);
      expect(Assets.load).not.toHaveBeenCalledWith(
        expect.objectContaining({ src: expect.stringContaining("personal-art") }),
      );
    },
  );

  it("prioritizes visible overlay controls over retained fallback bodies", async () => {
    vi.spyOn(characters, "createLayeredCharacter").mockRejectedValue(
      new Error("atlas failed"),
    );
    vi.spyOn(Assets, "load").mockImplementation(async (input) => {
      if ((input as { src: string }).src.includes("loading-portrait"))
        throw new Error("portrait failed");
      return Texture.WHITE;
    });
    const { actors, overlay, snapshot } = fixture();
    actors.sync(snapshot([player(0), player(1)]));
    await settle();
    actors.hover("user:loading-0");
    const root = actors.container.children.find(
      (child) => child.label === "user:loading-0",
    )!;
    const nearer = actors.container.children.find((child) => child !== root)!;
    const body = nearer.children.find((child) => child.label === "avatar")!;
    const control = root.children
      .at(-1)!
      .children.find((child) => child.label === "info")!;
    expect(control.parentRenderLayer).toBe(overlay);
    const point = control.getGlobalPosition();
    const bodyPosition = body.getGlobalPosition();
    nearer.x += point.x - bodyPosition.x;
    nearer.y += point.y - bodyPosition.y;
    expect(body.getBounds().containsPoint(point.x, point.y)).toBe(true);
    expect(actors.hit(point.x, point.y)).toMatchObject({
      type: "info",
      userId: "loading-0",
    });
    control.visible = false;
    expect(actors.hit(point.x, point.y)).toMatchObject({
      type: "avatar",
      userId: "loading-1",
    });
  });

  it("prioritizes an encounter marker over a pending fallback body", async () => {
    holdCharacters();
    const { actors, grid, snapshot } = fixture();
    actors.sync(
      snapshot([
        player(0),
        player(0, { userId: "fighter", status: "BATTLE", battleId: "pending-battle" }),
      ]),
    );
    await settle();
    const root = actors.container.children.find(
      (child) => child.label === "user:loading-0",
    )!;
    const marker = actors.container.children.find(
      (child) => child.label === "battle:pending-battle",
    )!;
    const tile = grid.getHex({ col: 0, row: 0 })!;
    const point = root.toGlobal({
      x: tile.width / 2 - tile.height * 0.1,
      y: tile.height * 1.05,
    });
    expect(actors.hit(point.x, point.y)).toMatchObject({
      type: "battleMarker",
      battleId: "pending-battle",
    });
    marker.visible = false;
    expect(actors.hit(point.x, point.y)).toMatchObject({
      type: "avatar",
      userId: "loading-0",
    });
  });
});
