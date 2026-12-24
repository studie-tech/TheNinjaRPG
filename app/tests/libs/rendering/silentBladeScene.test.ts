import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  Bone,
  DirectionalLight,
  Group,
  HemisphereLight,
  OrthographicCamera,
  type PerspectiveCamera,
  Scene,
  Vector3,
} from "three";
import { ItemSlots } from "@/drizzle/constants";
import { renderingFrames } from "@/libs/rendering/frameLoop";
import { createSilentBladeScene } from "@/libs/rendering/scenes/silentBlade";
import * as presentation from "@/libs/rendering/silentBladePresentation";
import * as motion from "@/libs/rendering/world3d/characterMotion";
import { travelPixelsPerMetre } from "@/libs/rendering/world3d/exploration";
import * as fitted from "@/libs/rendering/world3d/fittedCombatLoader";
import { prepareAmbushKnife } from "@/libs/rendering/world3d/fittedGuard";
import type { FittedLook } from "@/libs/rendering/world3d/fittedLook";
import { kickContact } from "@/libs/rendering/world3d/fittedLowKick";
import { foxTailSkirt } from "@/libs/rendering/world3d/foxEquipment";
import * as world from "@/libs/rendering/world3d/scene";
import * as camp from "@/libs/rendering/world3d/silentBladeCamp";
import * as hound from "@/libs/rendering/world3d/silentBladeHound";
import * as overlay from "@/libs/rendering/world3d/silentBladeOverlay";
import * as projectiles from "@/libs/rendering/world3d/silentBladeProjectiles";
import * as weather from "@/libs/rendering/world3d/weather";
import {
  SB_HERO,
  SB_TICK_SECONDS,
  SB_WADE_SPEED,
  sbNoTraining,
} from "@/libs/silentBlade/content";
import * as levels from "@/libs/silentBlade/level";
import { applySbAction, createSbRun, stepSb } from "@/libs/silentBlade/sim";
import { DEFAULT_VISUAL_EFFECTS, worldDetails } from "@/libs/visualEffects";
import type { SpriteAppearance } from "@/validators/characterSprites";
import { installMatchMedia } from "../../setup/browserGlobals";

let mediaQuery: ReturnType<typeof installMatchMedia>;
beforeEach(() => {
  mediaQuery = installMatchMedia();
});
afterEach(() => {
  vi.restoreAllMocks();
  mediaQuery.restore();
});

const mountCamp = async (
  withGuard: boolean | "hound" | "dagger" | "unsupported" = false,
  blade?: "sword" | "dagger" | "katana" | "axe",
  body: "male" | "female" = "male",
  worn?: SpriteAppearance,
) => {
  const level = { kind: "contract", region: "horizon", index: 0 } as const;
  const state = createSbRun({ level, training: sbNoTraining() });
  state.guards = withGuard ? state.guards.slice(0, 1) : [];
  state.level = {
    ...state.level,
    guards: withGuard ? state.level.guards.slice(0, 1) : [],
    ponds: [{ x: 0, y: 0, radius: 1 }],
    blocks: [{ kind: "crate", x: 3, y: 0, hw: 1, hh: 1, round: false }],
  };
  if (withGuard === "hound") {
    state.guards[0]!.kind = "hound";
    state.level.guards[0]!.kind = "hound";
  }
  vi.spyOn(levels, "sbLevel").mockReturnValue(state.level);
  const view = { state, started: true, pending: SB_TICK_SECONDS / 2, turn: 0 };
  const visualEffects = { ...DEFAULT_VISUAL_EFFECTS, spriteAnimations: true };
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: 800 },
    clientHeight: { value: 600 },
  });
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
    new window.DOMRect(0, 0, 800, 600),
  );
  const game = {
    scene: new Scene(),
    camera: new OrthographicCamera(),
    canvas,
    setPerspective: vi.fn((_camera: PerspectiveCamera) => {}),
    controls: { target: new Vector3() },
    lighting: { sun: new DirectionalLight(), ambient: new HemisphereLight() },
    modelPixelRatio: 1,
    detail: worldDetails("auto", {}),
    visualEffects,
    isActive: () => true,
    setShadows: vi.fn(),
    renderNow: vi.fn(),
    setBeforeRender: vi.fn(),
    setOnChange: vi.fn(),
    dispose: vi.fn(),
  };
  vi.spyOn(world, "createWorldScene").mockReturnValue(game as never);
  let frame = (_now: number) => {};
  const unsubscribe = vi.fn();
  vi.spyOn(renderingFrames, "subscribe").mockImplementation((callback) => {
    frame = callback;
    return unsubscribe;
  });
  vi.spyOn(camp, "createWorldSilentBladeCamp").mockResolvedValue({
    container: new Group(),
    point: (x: number, y: number, h = 0) => new Vector3(x, h, -y),
    setLocalLights: vi.fn(),
    syncPouches: vi.fn(),
    dispose: vi.fn(),
  } as never);
  vi.spyOn(projectiles, "createSilentBladeProjectiles").mockResolvedValue({
    container: new Group(),
    update: vi.fn(),
    dispose: vi.fn(),
  });
  vi.spyOn(overlay, "createSilentBladeOverlay").mockReturnValue({
    render: vi.fn(),
    event: vi.fn(),
    dispose: vi.fn(),
  });
  vi.spyOn(weather, "createWorldWeather3d").mockReturnValue({
    update: vi.fn(),
    dispose: vi.fn(),
  } as never);
  const actor = () => ({
    root: new Group(),
    render: vi.fn(),
    duration: () => 1.47,
    setDetail: vi.fn(),
    prepare: vi.fn(async (_name: string) => {}),
    dispose: vi.fn(),
  });
  const player = actor(),
    guard = actor(),
    finishPoseBlend = vi.fn();
  if (!blade) vi.spyOn(fitted, "loadFittedCombatMotion").mockResolvedValue(undefined);
  if (withGuard === "dagger" || withGuard === "unsupported") {
    guard.root.add(new Bone());
    guard.render.mockReturnValue(true);
    const looks = presentation.silentBladeOutlawLooks("horizon");
    const patrol = looks.crew.find((m) => m.layers.some((l) => l.profile === "dagger"));
    if (!patrol) throw new Error("Missing dagger patrol");
    vi.spyOn(presentation, "silentBladeOutlawLooks").mockReturnValue({
      ...looks,
      crew: [patrol],
    });
    vi.spyOn(fitted, "loadFittedCombatMotion").mockImplementation(async ({ patrol }) =>
      patrol && withGuard === "dagger"
        ? ({ ...guard, finishPoseBlend } as never)
        : undefined,
    );
  }
  if (blade) {
    player.root.add(new Bone());
    player.render.mockReturnValue(true);
    vi.spyOn(fitted, "loadFittedCombatMotion")
      .mockResolvedValue(undefined)
      .mockResolvedValueOnce({
        ...player,
        humanBody: body,
        finishPoseBlend,
        contact: () => 0.4,
        bladeDistance: () =>
          blade === "sword" ? 1.26 : body === "male" ? 1.18 : 1.034,
      } as never);
  }
  vi.spyOn(hound, "createSilentBladeHound").mockResolvedValue(guard as never);
  vi.spyOn(motion, "createCharacterModelMotion")
    .mockResolvedValueOnce((blade ? guard : player) as never)
    .mockResolvedValue(guard as never);
  const onFrame = vi.fn();
  const scene = await createSilentBladeScene({
    level,
    appearance: blade
      ? {
          version: 1,
          body,
          layers: [
            { slot: "body", profile: "body", color: "ivory" },
            { slot: "shirt", profile: "shirt", color: "white" },
            { slot: "feet", profile: "boots", color: "black" },
            ...(blade !== "dagger"
              ? [{ slot: "HAND_1", profile: blade, color: "black" }]
              : []),
          ],
        }
      : worn,
    signal: new AbortController().signal,
    mount: document.createElement("div"),
    onError: (error) => {
      throw error;
    },
    getView: () => view,
    onFrame,
  });
  return {
    scene,
    game,
    onFrame,
    finishPoseBlend,
    player,
    guard,
    state,
    view,
    media: mediaQuery.media,
    visualEffects,
    unsubscribe,
    frame: (now: number) => frame(now),
  };
};

it("keeps the camp dagger local to a free grip and preserves cosmetics", () => {
  const base = {
    version: 1 as const,
    body: "female" as const,
    layers: [
      { slot: "shirt", profile: "shirt", color: "green" },
      { slot: "HAND_2", profile: "gloves", color: "brown", mirror: true },
      { slot: "THROWN", profile: "shuriken", color: "black" },
    ],
  };
  const armed = presentation.silentBladeInfiltrator(base);
  expect(armed.layers).toEqual([
    ...base.layers,
    { slot: "HAND_1", profile: "dagger", color: "silver" },
  ]);
  expect(base.layers).toHaveLength(3);
  for (const slot of ["HAND", "OFFHAND", "HAND_1", "HAND_2"]) {
    const worn = { ...base, layers: [{ slot, profile: "bow", color: "red" }] };
    expect(presentation.silentBladeInfiltrator(worn)).toBe(worn);
  }
});

const infiltrator = (body: "male" | "female" = "male") => ({
  version: 1 as const,
  body,
  layers: [
    { slot: "body", profile: "body", color: "light" },
    { slot: "shirt", profile: "shirt", color: "white" },
    { slot: "feet", profile: "boots", color: "black" },
  ],
});
it.each(["armarmour", "gloves"])(
  "keeps %s and the occupied accessory slots while drawing a camp dagger",
  (profile) => {
    const guard = {
      slot: "HAND_1",
      profile,
      color: "brown",
      materialColors: { metal: "silver" },
    };
    const glove = {
      slot: "HAND_2",
      profile: profile === "gloves" ? "armarmour" : "gloves",
      color: "black",
      mirror: true,
    };
    const ring = { slot: "ITEM_1", profile: "ring", color: "gold" };
    const base = infiltrator("female");
    const look = { ...base, layers: [...base.layers, guard, glove, ring] };
    const before = structuredClone(look);
    const armed = presentation.silentBladeInfiltrator(look);
    expect(armed.layers).toEqual([
      ...base.layers,
      { ...guard, slot: "ITEM_2" },
      glove,
      ring,
      { slot: "HAND_1", profile: "dagger", color: "silver" },
    ]);
    expect(fitted.primaryBlade(armed, "ambush")).toBe("dagger");
    expect(look).toEqual(before);
  },
);
it.each(["male", "female"] as const)(
  "uses the %s infiltrator's dyed dagger instead of adding a second blade",
  (body) => {
    const base = infiltrator(body);
    const knife = {
      slot: "HAND_2",
      profile: "dagger",
      mirror: true,
      color: "gray",
      materialColors: { metal: "gold", leather: "brown" },
    };
    const look = { ...base, layers: [...base.layers, knife] };
    const armed = presentation.silentBladeInfiltrator(look);
    expect(armed.layers).toEqual([
      ...base.layers,
      { ...knife, slot: "HAND_1", mirror: false },
    ]);
    expect(fitted.primaryBlade(armed, "ambush")).toBe("dagger");
    expect(knife.mirror).toBe(true);
  },
);
it("keeps the secondary sword stowed only on the matching dagger grip", () => {
  const base = infiltrator();
  const sword = { slot: "HAND_2", profile: "sword", mirror: true, color: "gray" };
  const look = { ...base, layers: [...base.layers, sword] };
  const armed = presentation.silentBladeInfiltrator(look);
  expect(armed.layers).toEqual([
    ...look.layers,
    { slot: "HAND_1", profile: "dagger", color: "silver" },
  ]);
  expect(fitted.primaryBlade(armed, "ambush")).toBe("dagger");
  const shorter = { ...look, body: "female" as const };
  expect(presentation.silentBladeInfiltrator(shorter).layers).toEqual([
    ...base.layers,
    { ...sword, slot: "HAND_1", mirror: false },
  ]);
});
it.each(["katana", "axe"])(
  "draws the dyed %s without losing the right arm guard",
  (profile) => {
    for (const body of ["male", "female"] as const) {
      const base = infiltrator(body);
      const guard = { slot: "HAND_1", profile: "armarmour", color: "gray" };
      const weapon = {
        slot: "HAND_2",
        profile,
        mirror: true,
        color: "gold",
        materialColors: { metal: "silver" },
      };
      const look = { ...base, layers: [...base.layers, guard, weapon] };
      const armed = presentation.silentBladeInfiltrator(look);
      expect(armed.layers).toEqual([
        ...base.layers,
        { ...guard, slot: "ITEM_1" },
        { ...weapon, slot: "HAND_1", mirror: false },
      ]);
      expect(fitted.primaryBlade(armed, "ambush")).toBe(profile);
      expect(look.layers.at(-1)).toEqual(weapon);
    }
  },
);
it("keeps the sheathed bow and draws the camp knife on the longer strap", () => {
  const base = infiltrator();
  const bow = { slot: "HAND_2", profile: "bow", mirror: true, color: "brown" };
  const look = { ...base, layers: [...base.layers, bow] };
  const armed = presentation.silentBladeInfiltrator(look);
  expect(armed.layers).toEqual([
    ...look.layers,
    { slot: "HAND_1", profile: "dagger", color: "silver" },
  ]);
  expect(fitted.primaryBlade(armed, "ambush")).toBe("dagger");
  const shorter = { ...look, body: "female" as const };
  expect(presentation.silentBladeInfiltrator(shorter)).toBe(shorter);
});

it("draws the dyed off-hand katana while keeping the main bow on the longer strap", () => {
  const base = infiltrator();
  const bow = { slot: "HAND_1", profile: "bow", color: "brown" };
  const katana = { slot: "HAND_2", profile: "katana", color: "red", mirror: true };
  const look = { ...base, layers: [...base.layers, bow, katana] };
  const before = structuredClone(look);
  const armed = presentation.silentBladeInfiltrator(look);
  expect(fitted.primaryBlade(armed, "ambush")).toBe("katana");
  expect(armed.layers).toEqual([
    ...base.layers,
    { ...bow, slot: "HAND_2", mirror: true },
    { ...katana, slot: "HAND_1", mirror: false },
  ]);
  expect(look).toEqual(before);
  expect(presentation.silentBladeInfiltrator(armed)).toBe(armed);
});

it("keeps both straps occupied and draws a carried dagger before borrowing one", () => {
  const bow = {
    profile: "bow",
    socket: "RightStow",
    color: "gray",
    secondary: "gold",
    grip: "black",
  } as const;
  const whip = { ...bow, profile: "whip", socket: "LeftStow" } as const;
  const dagger = { ...whip, profile: "dagger", color: "red" } as const;
  const dressed: FittedLook = {
    body: "female",
    hair: null,
    dyes: {},
    parts: ["shirt", "pants", "boots", "gloves"],
    attachments: [bow, whip],
  };
  const mounted = prepareAmbushKnife(dressed);
  expect(mounted?.attachments).toEqual([
    bow,
    whip,
    expect.objectContaining({
      socket: "RightHand",
      profile: "dagger",
      color: "silver",
    }),
  ]);
  expect(mounted?.parts).toBe(dressed.parts);
  expect(dressed.attachments).toEqual([bow, whip]);
  expect(
    prepareAmbushKnife({ ...dressed, attachments: [bow, dagger] })?.attachments,
  ).toEqual([bow, { ...dagger, socket: "RightHand" }]);
  expect(
    prepareAmbushKnife({ ...dressed, attachments: [bow, { ...bow }] }),
  ).toBeUndefined();
  expect(
    prepareAmbushKnife({ ...dressed, attachments: [{ ...bow, profile: "spear" }] }),
  ).toBeUndefined();
  expect(
    prepareAmbushKnife({ ...dressed, attachments: [{ ...bow, socket: "LeftStow" }] }),
  ).toBeUndefined();
  expect(
    prepareAmbushKnife({ ...dressed, parts: [...dressed.parts, "hooded-cloak"] }),
  ).toBeUndefined();
});

it("carries a spear on the long strap during a camp knife strike", () => {
  const spear = {
    socket: "RightStow",
    profile: "spear",
    color: "red",
    secondary: "gold",
    grip: "gray",
  } as const;
  const bow = { ...spear, socket: "LeftStow", profile: "bow", color: "blue" } as const;
  const belt = {
    profile: "weapon-c8b41947d7",
    socket: "Hips",
    color: "brown",
  } as const;
  const dagger = { ...bow, profile: "dagger" } as const;
  const look: FittedLook = {
    body: "male",
    parts: ["plate", "pants", "sandals"],
    hair: null,
    dyes: {},
    attachments: [spear, bow, belt],
  };
  const saved = structuredClone(look);
  const mounted = prepareAmbushKnife(look);
  expect(mounted?.attachments).toEqual([
    { ...spear, socket: "LeftStow" },
    { ...bow, socket: "RightStow" },
    belt,
    expect.objectContaining({ profile: "dagger", socket: "RightHand" }),
  ]);
  expect(look).toEqual(saved);
  expect(
    prepareAmbushKnife({ ...look, attachments: [spear, dagger] })?.attachments,
  ).toEqual([
    { ...spear, socket: "LeftStow" },
    { ...dagger, socket: "RightHand" },
  ]);
  expect(
    prepareAmbushKnife({ ...look, attachments: [spear, { ...bow, profile: "sword" }] }),
  ).toBeUndefined();
  expect(prepareAmbushKnife({ ...look, body: "female" })).toBeUndefined();
});

it("separates the long fork from the throwing knife and keeps its colours", () => {
  const fork = {
    socket: "RightStow",
    profile: "trident",
    color: "red",
    secondary: "gold",
    grip: "black",
  } as const;
  const katana = {
    ...fork,
    socket: "LeftStow",
    profile: "katana",
    color: "blue",
  } as const;
  const belt = {
    ...fork,
    socket: "WaistStow",
    profile: "dagger",
    color: "gray",
  } as const;
  const helmet = { socket: "Head", profile: "helmet-horned", color: "gold" } as const;
  const look: FittedLook = {
    body: "male",
    parts: ["pants", "skirt", "footarmour", "plate", "necklace"],
    hair: null,
    dyes: {},
    attachments: [helmet, fork, katana, belt],
  };
  const saved = structuredClone(look);
  expect(prepareAmbushKnife(look)?.attachments).toEqual([
    helmet,
    { ...fork, socket: "LeftStow" },
    { ...katana, socket: "RightStow" },
    belt,
    expect.objectContaining({
      socket: "RightHand",
      profile: "dagger",
      color: "silver",
    }),
  ]);
  expect(look).toEqual(saved);
  expect(
    prepareAmbushKnife({ ...look, attachments: [fork, katana, belt] }),
  ).toBeUndefined();
  expect(
    prepareAmbushKnife({ ...look, attachments: [helmet, fork, katana] }),
  ).toBeUndefined();
  expect(
    prepareAmbushKnife({ ...look, parts: ["pants", "boots", "shirt"] }),
  ).toBeUndefined();
});

it("carries both flails over a hooded skirt without taking either grip", () => {
  const flail = {
    socket: "RightStow",
    profile: "flail",
    color: "red",
    secondary: "gold",
    grip: "black",
  } as const;
  const left = { ...flail, socket: "LeftStow", color: "blue" } as const;
  const belt = { socket: "Hips", profile: "weapon-c8b41947d7", color: "gray" } as const;
  const hood = { socket: "Head", profile: "hood-horned", color: "black" } as const;
  const look: FittedLook = {
    body: "female",
    hair: null,
    dyes: {},
    parts: ["pants", "belt", "skirt", "footarmour", "leather"],
    attachments: [flail, left, hood, belt],
  };
  expect(prepareAmbushKnife(look)?.attachments).toEqual([
    flail,
    left,
    hood,
    belt,
    expect.objectContaining({ socket: "RightHand", profile: "dagger" }),
  ]);
  expect(
    prepareAmbushKnife({ ...look, attachments: [flail, flail, hood, belt] }),
  ).toBeUndefined();
  expect(prepareAmbushKnife({ ...look, body: "male" })).toBeUndefined();
});
it("keeps the horned helmet over the split skirt with the camp knife", () => {
  const helmet = { socket: "Head", profile: "helmet-horned", color: "gold" } as const;
  const look: FittedLook = {
    body: "male",
    parts: ["leather", "pants", "boots", "skirt"],
    hair: null,
    dyes: {},
    attachments: [helmet],
  };
  const mounted = prepareAmbushKnife(look);
  expect(mounted?.ambushKnife).toBe(true);
  expect(mounted?.parts).toEqual(look.parts);
  expect(mounted?.attachments).toEqual([
    helmet,
    expect.objectContaining({ profile: "dagger", socket: "RightHand" }),
  ]);
  expect(
    prepareAmbushKnife({ ...look, attachments: [{ ...helmet, profile: "wide-hat" }] }),
  ).toBeUndefined();
});

it("checks the original straps for a camp knife before changing rigs", async () => {
  const base = infiltrator("female");
  const look = {
    ...base,
    layers: [
      ...base.layers,
      { slot: "HAND_1", profile: "bow", color: "red" },
      { slot: "HAND_2", profile: "whip", mirror: true, color: "gray" },
    ],
  };
  const { scene } = await mountCamp(false, undefined, "female", look);
  try {
    expect(fitted.loadFittedCombatMotion).toHaveBeenCalledWith(
      expect.objectContaining({ appearance: look, ambushKnife: true, patrol: false }),
    );
    expect(motion.createCharacterModelMotion).toHaveBeenCalledWith(
      expect.objectContaining({ appearance: look }),
    );
  } finally {
    scene.dispose();
  }
});

it("requires room for the scabbard during recoil and the fall", () => {
  const base = infiltrator("female");
  for (const [main, slot, profile] of [
    ["sword", "HEAD", "crown"],
    ["katana", "LEGS", foxTailSkirt],
  ] as const) {
    const layers = [
      ...base.layers,
      { slot: "HAND_1", profile: main, color: "red" },
      { slot: "HAND_2", profile: "katana", color: "silver", mirror: true },
    ];
    expect(fitted.primaryBlade({ ...base, layers }, "ambush")).toBe(main);
    expect(
      fitted.primaryBlade(
        { ...base, layers: [...layers, { slot, profile, color: "gray" }] },
        "ambush",
      ),
    ).toBeUndefined();
  }
});
it("leaves occupied, conflicting and unsupported equipment alone", () => {
  const base = infiltrator();
  const guard = { slot: "HAND_1", profile: "armarmour", color: "black" };
  const knife = { slot: "HAND_2", profile: "dagger", mirror: true, color: "gray" };
  for (const items of [
    [guard, guard],
    [knife, knife],
    [{ ...knife, mirror: false }],
    [{ ...guard, mirror: true }],
    [guard, { ...knife, profile: "staff" }],
    [{ ...guard, profile: "sword" }, knife],
    [
      guard,
      ...ItemSlots.filter((slot) => slot.startsWith("ITEM_")).map((slot) => ({
        slot,
        profile: "gem",
        color: "blue",
      })),
    ],
  ]) {
    const look = { ...base, layers: [...base.layers, ...items] };
    expect(presentation.silentBladeInfiltrator(look)).toBe(look);
  }
});

it("keeps the original hand slots if the fitted strike cannot load", async () => {
  const base = infiltrator();
  const worn = {
    ...base,
    layers: [
      ...base.layers,
      { slot: "HAND_1", profile: "armarmour", color: "black" },
      { slot: "HAND_2", profile: "dagger", mirror: true, color: "gray" },
    ],
  };
  const before = structuredClone(worn);
  const { scene } = await mountCamp(false, undefined, "male", worn);
  try {
    const armed = presentation.silentBladeInfiltrator(worn);
    expect(fitted.primaryBlade(armed, "ambush")).toBe("dagger");
    expect(fitted.loadFittedCombatMotion).toHaveBeenCalledWith(
      expect.objectContaining({ appearance: armed, patrol: false }),
    );
    expect(motion.createCharacterModelMotion).toHaveBeenCalledWith(
      expect.objectContaining({ appearance: before }),
    );
    expect(worn).toEqual(before);
  } finally {
    scene.dispose();
  }
});

it("keeps patrol grips separate from attacking players and unsupported outfits", () => {
  const regions = ["horizon", "akasumi", "akikaze", "hyorin", "mei"] as const;
  const roles = regions.flatMap((region) => {
    const { crew, captain } = presentation.silentBladeOutlawLooks(region);
    return [...crew, captain];
  });
  expect(roles.map(fitted.patrolWeapon)).toEqual([
    "club",
    "dagger",
    "axe",
    "saber",
    "dagger",
    "sickle",
    "staff",
    "fan",
    "spear",
    "hammer",
    "crossbow",
    "axe",
    "spear",
    "crossbow",
    "sword",
    "katana",
    "scimitar",
    "dagger",
    "whip",
    "rapier",
  ]);
  for (const look of roles) {
    expect(fitted.primaryBlade(look, "ambush")).toBeUndefined();
    expect(
      fitted.patrolWeapon({
        ...look,
        layers: [...look.layers, { slot: "BACK", profile: "cloak", color: "red" }],
      }),
    ).toBeUndefined();
  }
});

it.each(["dagger", "unsupported"] as const)(
  "keeps the %s patrol on one rig through alert, capture and defeat",
  async (mode) => {
    const { scene, guard, state, frame, finishPoseBlend } = await mountCamp(mode);
    try {
      expect(fitted.loadFittedCombatMotion).toHaveBeenCalledWith(
        expect.objectContaining({
          patrol: true,
          cues: new Set(["idle", "walk", "combat", "hurt", "die"]),
        }),
      );
      expect(motion.createCharacterModelMotion).toHaveBeenCalledTimes(
        mode === "dagger" ? 1 : 2,
      );
      const sentry = state.guards[0];
      if (!sentry) throw new Error("Missing sentry");
      frame(100);
      sentry.state = "alert";
      frame(200);
      sentry.state = "grabbed";
      frame(300);
      sentry.state = "down";
      frame(400);
      expect(finishPoseBlend).toHaveBeenCalledTimes(mode === "dagger" ? 3 : 0);
      expect(guard.render.mock.calls.map(([cue]) => cue)).toEqual([
        "idle",
        "combat",
        "hurt",
        "die",
      ]);
    } finally {
      scene.dispose();
    }
  },
);

it("eases a stationary sentry between sight samples without moving their feet off post", async () => {
  const { scene, guard, state, frame } = await mountCamp(true);
  try {
    const target = state.guards[0]!;
    target.state = "calm";
    target.fx = 0;
    target.fy = -1;
    frame(100);
    const sentry = guard.root.parent!;
    const post = sentry.position.clone();
    const tick = SB_TICK_SECONDS * 1000;
    target.fx = Math.sin(0.08);
    target.fy = -Math.cos(0.08);
    frame(100 + tick);
    frame(100 + 1.5 * tick);
    expect(sentry.rotation.y).toBeCloseTo(0.04);
    frame(100 + 2 * tick);
    expect(sentry.rotation.y).toBeCloseTo(0.08);
    expect(sentry.position).toEqual(post);
  } finally {
    scene.dispose();
  }
});

it("prepares the player strike and the guard alert stance only for the actor using them", async () => {
  const { scene, player, guard, frame } = await mountCamp(true);
  try {
    expect(player.prepare).toHaveBeenCalledWith("slash");
    expect(motion.createCharacterModelMotion).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        appearance: expect.objectContaining({
          layers: expect.not.arrayContaining([
            expect.objectContaining({ profile: "dagger" }),
          ]),
        }),
      }),
    );
    expect(player.prepare).not.toHaveBeenCalledWith("combat");
    expect(guard.prepare).toHaveBeenCalledWith("combat");
    expect(guard.prepare).not.toHaveBeenCalledWith("slash");
    frame(100);
    frame(200);
    for (const name of ["walk", "hurt", "die"]) {
      expect(player.prepare).toHaveBeenCalledWith(name);
      expect(guard.prepare).toHaveBeenCalledWith(name);
    }
  } finally {
    scene.dispose();
  }
});

it("sizes player and sentries from the current camera on the first frame and throughout the approach", async () => {
  const { scene, player, guard, view, game, frame } = await mountCamp(true);
  try {
    view.started = false;
    game.modelPixelRatio = 0.5;
    for (const now of [100, 200, 300, 400]) {
      frame(now);
      const camera = game.setPerspective.mock.lastCall?.[0] ?? game.camera;
      expect(camera === game.camera).toBe(!view.started);
      for (const actor of [player, guard]) {
        const root = actor.root.parent!;
        const pixels = travelPixelsPerMetre(
          camera,
          600 * game.modelPixelRatio,
          root.position,
          true,
        );
        expect(actor.setDetail.mock.calls.at(-1)?.[1]).toBeCloseTo(
          root.scale.y * 1.8 * pixels,
        );
      }
      view.started = true;
      if (now === 300) game.modelPixelRatio = 1;
    }
  } finally {
    scene.dispose();
  }
});

it("turns the active camera and steering together without moving a stationary hero", async () => {
  const { scene, game, frame, view, state, onFrame } = await mountCamp();
  try {
    const { x, y } = state.hero;
    frame(100);
    const camera = game.setPerspective.mock.lastCall?.[0];
    if (!camera) throw new Error("Missing chase camera");
    const start = camera.position.clone();
    view.turn = 1;
    frame(150);
    const yaw = onFrame.mock.lastCall?.[1];
    expect(Math.abs(yaw)).toBeGreaterThan(0);
    expect(camera.position.distanceTo(start)).toBeGreaterThan(0.1);
    expect(Math.atan2(camera.position.x - x, camera.position.z + y)).toBeCloseTo(
      yaw,
      6,
    );
    expect(state.hero).toMatchObject({ x, y });
  } finally {
    scene.dispose();
  }
});

it("interpolates toward the legal step, idles against cover and holds the final defeat pose", async () => {
  const {
    scene,
    player: { root, render },
    state,
    view,
    media,
    visualEffects,
    frame,
  } = await mountCamp();
  try {
    state.hero.x = state.hero.y = 0;
    applySbAction(state, ["move", 0]);
    frame(100);
    const halfway = root.parent?.position.x;
    expect(halfway).toBeCloseTo(SB_HERO.speed * SB_WADE_SPEED * view.pending);
    expect(state.hero.x).toBe(0);
    expect(state.events).toHaveLength(0);
    stepSb(state);
    expect(halfway).toBeCloseTo(state.hero.x / 2);
    expect(
      state.events.filter((e) => e.type === "noise" && e.kind === "splash"),
    ).toHaveLength(1);
    const edge = 2 - SB_HERO.radius;
    state.hero.x = edge - 0.02;
    frame(200);
    expect(root.parent?.position.x).toBeCloseTo(edge - 0.01);
    stepSb(state);
    frame(300);
    expect(root.parent?.position.x).toBeCloseTo(edge);
    expect(render).toHaveBeenLastCalledWith("idle", 0.3, true);
    state.hero.hearts = 0;
    stepSb(state);
    frame(400);
    expect(render).toHaveBeenLastCalledWith("die", 0, false);
    media.matches = true;
    frame(500);
    expect(render).toHaveBeenLastCalledWith("die", 1.47, false);
    media.matches = false;
    visualEffects.spriteAnimations = false;
    frame(600);
    expect(render).toHaveBeenLastCalledWith("die", 1.47, false);
  } finally {
    scene.dispose();
  }
});

it.each([
  ["sword", "male", 1.1, 1, 1.215],
  ["katana", "female", 0.65, 1, 1.19],
  ["axe", "male", 1.1, 1, 1.225],
  ["axe", "female", 0.65, 1, 1.135],
  ["dagger", "male", 1.1, 1, 1.085],
  ["dagger", "female", 1.1, -1, 1.115],
  ["dagger", "male", 0.65, -1, 1.205],
] as const)(
  "centres the %s cut for the %s body without moving the simulation or camera",
  async (blade, body, distance, facing, reach) => {
    const { scene, player, state, view, frame, game, media } = await mountCamp(
      true,
      blade,
      body,
    );
    try {
      expect(fitted.loadFittedCombatMotion).toHaveBeenCalledWith(
        expect.objectContaining({
          appearance: expect.objectContaining({
            layers: expect.arrayContaining([
              {
                slot: "HAND_1",
                profile: blade,
                color: blade === "dagger" ? "silver" : "black",
              },
            ]),
          }),
          lowStrike: false,
          cues: new Set(["idle", "walk", "combat", "slash", "hurt", "die"]),
        }),
      );
      const target = state.guards[0]!;
      const start = { x: state.hero.x, y: state.hero.y };
      target.x = start.x;
      target.y = start.y - distance;
      target.fx = facing;
      target.fy = 0;
      target.stunUntil = 100;
      view.pending = 0;
      frame(300);
      expect(player.render).toHaveBeenLastCalledWith(
        blade === "dagger" ? "idle" : "combat",
        0.3,
        true,
        undefined,
      );
      const root = player.root.parent!;
      const origin = root.position.clone();
      const camera = game.controls.target.clone();
      const half = Math.round(SB_HERO.takedownSeconds / 2 / SB_TICK_SECONDS);
      for (let i = 0; i <= half; i++) {
        stepSb(state);
        frame(500 + i * SB_TICK_SECONDS * 1000);
      }
      expect(target.state).toBe("grabbed");
      expect(player.render).toHaveBeenLastCalledWith(
        "slash",
        expect.closeTo(0.4 * 1.47),
        false,
        undefined,
      );
      expect(root.rotation.y).toBeCloseTo(blade === "dagger" ? -0.03 : 0);
      expect(root.position.z - origin.z).toBeCloseTo(
        distance - reach / camp.SILENT_BLADE_UNIT,
      );
      expect(state.hero).toMatchObject(start);
      expect(game.controls.target.distanceTo(camera)).toBeCloseTo(0);
      media.matches = true;
      frame(800);
      expect(root.position.distanceTo(origin)).toBeCloseTo(0);
      expect(player.render).toHaveBeenLastCalledWith("slash", 0, false, undefined);
    } finally {
      scene.dispose();
    }
  },
);

it.each([
  ["male", "female", 174, 180, 1.12, 0, 0, "dagger"],
  ["female", "male", -139, -135, 1.06, -0.15, -0.15, "dagger"],
  ["male", "male", -52, -39, 1.39, 0.09, -0.15, "dagger"],
  ["female", "female", -9, 0, 1.145, 0.15, 0.24, "dagger"],
  ["male", "male", 105, 105, 1.18, 0.06, 0.06, "axe"],
] as const)(
  "aligns a %s captain and %s infiltrator from %i° through the takedown",
  async (captain, body, heading, recoil, gap, aim, finish, weapon) => {
    const { scene, player, guard, state, view, frame, game } = await mountCamp(
      true,
      weapon,
      body,
    );
    try {
      Object.assign(guard, { humanBody: captain });
      const target = state.guards[0]!;
      const { x, y } = state.hero;
      target.kind = "captain";
      target.x = x;
      target.y = y - 1.15;
      target.stunUntil = 100;
      view.pending = 0;
      frame(300);
      const camera = game.controls.target.clone();
      const origin = player.root.parent!.position.clone();
      stepSb(state);
      const radians = Math.PI / 180;
      target.fx = Math.sin(heading * radians);
      target.fy = -Math.cos(heading * radians);
      const facing = { fx: target.fx, fy: target.fy };
      const ticks = Math.round(SB_HERO.takedownSeconds / SB_TICK_SECONDS);
      for (let i = 0; i <= ticks * 0.75; i++) {
        if (i) stepSb(state);
        frame(500 + i * SB_TICK_SECONDS * 1000);
        const attacker = player.root.parent!;
        const defender = guard.root.parent!;
        expect(target).toMatchObject({ state: "grabbed", x, y: y - 1.15, ...facing });
        expect(state.hero).toMatchObject({ x, y });
        expect(game.controls.target.distanceTo(camera)).toBeCloseTo(0);
        const turn = Math.min(1, (6 * i) / ticks);
        expect(defender.rotation.y).toBeCloseTo(
          (heading + (recoil - heading) * turn) * radians,
        );
        if (i < ticks / 4) continue;
        expect(attacker.position.z - origin.z).toBeCloseTo(
          1.15 - gap / camp.SILENT_BLADE_UNIT,
          4,
        );
        const cut = (i / ticks - 0.25) * 2;
        expect(attacker.rotation.y).toBeCloseTo(-(aim + (finish - aim) * cut), 4);
        expect(guard.render).toHaveBeenLastCalledWith(
          "hurt",
          expect.closeTo((1.47 * i) / ticks),
          false,
        );
      }
    } finally {
      scene.dispose();
    }
  },
);

it.each([
  ["crate", 1.65, 1.7],
  ["pond", -1.05, -1],
  ["camp edge", 7.65, 7.7],
] as const)(
  "stops a close dagger backstep at the %s and releases on the original spot",
  async (_obstacle, x, limit) => {
    const { scene, player, state, view, frame } = await mountCamp(true, "dagger");
    try {
      if (_obstacle === "camp edge") state.level.blocks = [];
      const target = state.guards[0]!;
      state.hero.x = x;
      state.hero.y = 0;
      target.x = x - 0.45;
      target.y = 0;
      target.fx = -1;
      target.fy = 0;
      target.stunUntil = 100;
      view.pending = 0;
      const root = player.root.parent!;
      frame(100);
      const ticks = Math.round(SB_HERO.takedownSeconds / SB_TICK_SECONDS);
      for (let i = 0; i <= ticks; i++) {
        stepSb(state);
        frame(200 + i * SB_TICK_SECONDS * 1000);
        expect(root.position.x).toBeLessThanOrEqual(limit);
        expect(root.position.z).toBeCloseTo(0);
        if (i === ticks / 2) {
          expect(root.position.x).toBeCloseTo(limit);
          expect(player.render).toHaveBeenLastCalledWith(
            "slash",
            expect.closeTo(0.4 * 1.47),
            false,
            undefined,
          );
        }
        expect(state.hero.x).toBe(x);
        expect(target.x).toBe(x - 0.45);
      }
      expect(root.position.x).toBeCloseTo(x);
    } finally {
      scene.dispose();
    }
  },
);

it("sweeps the body along the strike through round obstacles and past corners", () => {
  const block = {
    kind: "crate",
    x: 0,
    y: 0,
    hw: 0.42,
    hh: 0.42,
    round: false,
  } as const;
  const sweep = (round: boolean, y: number) =>
    presentation.silentBladeRayReach(
      [{ ...block, round }],
      [],
      -1,
      y,
      1,
      0,
      2,
      SB_HERO.radius,
    );
  expect(sweep(true, 0)).toBeCloseTo(1 - block.hw - SB_HERO.radius);
  expect(sweep(false, 0.6)).toBeCloseTo(
    1 - block.hw - Math.sqrt(SB_HERO.radius ** 2 - (0.6 - block.hh) ** 2),
  );
  expect(sweep(false, 0.73)).toBe(2);
});

it.each([4, 0, -1])(
  "synchronizes a takedown and releases into direction %i without a new input",
  async (move) => {
    const { scene, player, guard, state, view, frame } = await mountCamp(true);
    try {
      const target = state.guards[0];
      if (!target) throw new Error("Missing watchman");
      target.x = state.hero.x;
      target.y = state.hero.y - 0.65;
      target.stunUntil = 100;
      target.target = false;
      state.guards.push({ ...target, id: 2, target: true, x: target.x + 5 });
      applySbAction(state, ["move", 4]);
      view.pending = 0;
      const steps = Math.round(SB_HERO.takedownSeconds / SB_TICK_SECONDS);
      const start = 76543;
      const tickMs = SB_TICK_SECONDS * 1000;
      for (let i = 0; i < steps; i++) {
        if (i === 2 && move !== 4) applySbAction(state, ["move", move]);
        stepSb(state);
        frame(start + i * tickMs);
        expect(target.state).toBe("grabbed");
        expect(player.render).toHaveBeenLastCalledWith(
          "slash",
          expect.closeTo((1.47 * i) / steps),
          false,
        );
        expect(guard.render).toHaveBeenLastCalledWith(
          "hurt",
          expect.closeTo((1.47 * i) / steps),
          false,
        );
        expect(state.hero.facing).toBe(12);
      }
      const now = start + steps * tickMs;
      stepSb(state);
      frame(now);
      expect(target.state).toBe("down");
      expect(guard.render).toHaveBeenLastCalledWith("die", 0, false);
      expect(state.hero.facing).toBe(move === -1 ? 12 : move);
      expect(player.render.mock.lastCall?.[0]).toBe(move === -1 ? "idle" : "walk");
      const yaw = player.root.parent?.rotation.y ?? Number.NaN;
      expect(Math.sin(yaw)).toBeCloseTo(move === 0 ? 1 : 0);
      expect(Math.cos(yaw)).toBeCloseTo(move === 4 ? -1 : move === 0 ? 0 : 1);
    } finally {
      scene.dispose();
    }
  },
);

it.each(["hero", "guard", "reduced"] as const)(
  "settles after the last visible fall on the final tick (%s)",
  async (ending) => {
    const { scene, player, guard, state, frame, media, unsubscribe } =
      await mountCamp(true);
    try {
      state.over = true;
      state.won = ending !== "hero";
      media.matches = ending === "reduced";
      if (state.won) {
        const target = state.guards[0]!;
        target.state = "down";
        state.events.push({
          type: "takedown",
          id: target.id,
          x: target.x,
          y: target.y,
          target: true,
        });
      }
      const falling = state.won ? guard : player;
      falling.duration = () => 3.85;
      frame(100);
      frame(2700);
      if (!media.matches) {
        expect(unsubscribe).not.toHaveBeenCalled();
        frame(3950);
      }
      expect(falling.render).toHaveBeenLastCalledWith("die", 3.85, false);
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    } finally {
      scene.dispose();
    }
  },
);

it.each([
  ["dagger", "male", 90, 1.605],
  ["katana", "female", 90, 1.475],
  ["sword", "female", 30, 1.69],
] as const)(
  "keeps the %s in the %s grip when kicking a hound at %d degrees",
  async (blade, body, angle, gap) => {
    const { scene, player, state, view, frame, game, guard } = await mountCamp(
      "hound",
      blade,
      body,
    );
    try {
      expect(fitted.loadFittedCombatMotion).toHaveBeenCalledWith(
        expect.objectContaining({ lowStrike: true, patrol: false }),
      );
      const dog = state.guards[0]!;
      const start = { x: state.hero.x, y: state.hero.y };
      dog.x = start.x;
      dog.y = start.y - 1.1;
      dog.fx = Math.sin((angle * Math.PI) / 180);
      dog.fy = -Math.cos((angle * Math.PI) / 180);
      dog.stunUntil = 100;
      view.pending = 0;
      frame(300);
      const root = player.root.parent!;
      const origin = root.position.clone();
      const camera = game.controls.target.clone();
      const ticks = Math.round(SB_HERO.takedownSeconds / SB_TICK_SECONDS);
      for (let i = 0; i < ticks; i++) {
        stepSb(state);
        frame(500 + i * SB_TICK_SECONDS * 1000);
        expect(dog.state).toBe("grabbed");
        expect(state.hero).toMatchObject(start);
        if (i === ticks / 2) {
          expect(player.render).toHaveBeenLastCalledWith(
            "slash",
            expect.closeTo(kickContact),
            false,
            undefined,
            expect.any(Function),
          );
          expect(guard.render).toHaveBeenLastCalledWith(
            "hurt",
            expect.closeTo(guard.duration() / 2),
            false,
          );
          expect(root.position.z - origin.z).toBeCloseTo(
            1.1 - gap / camp.SILENT_BLADE_UNIT,
            5,
          );
          expect(game.controls.target.distanceTo(camera)).toBeCloseTo(0);
        }
      }
      stepSb(state);
      frame(500 + ticks * SB_TICK_SECONDS * 1000);
      expect(dog.state).toBe("down");
      expect(state.hero.takedown).toBeNull();
      expect(player.root.parent).toBe(root);
      expect(root.position.distanceTo(origin)).toBeCloseTo(0);
    } finally {
      scene.dispose();
    }
  },
);

it("advances a tracking hound by its planted stride until a bite takes over", async () => {
  const { scene, guard, state, frame } = await mountCamp("hound");
  try {
    const dog = state.guards[0]!;
    frame(100);
    const origin = guard.root.parent!.position.x;
    dog.x += 1.3;
    for (const now of [200, 300]) {
      frame(now);
      const metres = (guard.root.parent!.position.x - origin) * camp.SILENT_BLADE_UNIT;
      expect(guard.render).toHaveBeenLastCalledWith(
        "walk",
        expect.closeTo((metres / 1.95) * guard.duration(), 5),
        true,
      );
    }
    state.events.push({ type: "bite", id: dog.id });
    frame(400);
    expect(guard.render).toHaveBeenLastCalledWith("slash", 0, false);
  } finally {
    scene.dispose();
  }
});
