import { expect, it } from "bun:test";
import { IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import type { ReturnedBattle, ReturnedUserState } from "@/libs/combat/types";
import { resolveNpcOutfit } from "@/libs/rendering/world3d/actorAppearance";
import { wornFittedAttachments } from "@/libs/rendering/world3d/fittedAttachment";
import {
  bladeGuardMode,
  canBeltDagger,
  encounterCut,
  outsideCut,
  primaryBlade,
  supportsBladeDuel,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import { fitEquipment } from "@/libs/rendering/world3d/fittedEquipment";
import {
  completedReplayFighters,
  equippedJabGuard,
  fittedCreatureCounter,
  keepsStarLoadout,
  liveCreatureBladePlan,
  liveFighterActions,
  liveGripChange,
  liveGuardGroup,
  liveKickPlan,
  nextLiveFighter,
  outsideJabGrips,
  replayFighterActions,
  replayGrip,
  supportsLiveGuards,
} from "@/libs/rendering/world3d/fittedFighters";
import { prepareCombatOutfit } from "@/libs/rendering/world3d/fittedGuard";
import {
  foxTailPants,
  foxTailShorts,
  foxTailSkirt,
  longFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";
import { sampleGuardSpacing } from "@/libs/rendering/world3d/guardSpacing";
import type { SpriteAction, SpriteAppearance } from "@/validators/characterSprites";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";

const supportsLiveFighter = (...args: Parameters<typeof nextLiveFighter>) =>
  !!nextLiveFighter(...args);

const appearance: SpriteAppearance = {
  version: 1,
  body: "female",
  layers: [{ profile: "body", slot: "body", color: "tan" }],
};
const cue = (animation: SpriteAction["animation"]): SpriteAction => ({
  id: animation,
  animation,
  latitude: 0,
  longitude: 1,
});
const caster = makeBattleUser("caster", {
  spriteAppearance: appearance,
  spriteAction: cue("spellcast"),
});
const frame = (...usersState: ReturnedUserState[]): ReturnedBattle => ({
  ...makeCompleteBattle(),
  usersState,
});

it("keeps a standing caster through movement, damage and settlement alongside a melee fighter", () => {
  const fighter = {
    ...caster,
    userId: "fighter",
    longitude: 0,
    latitude: 0,
    direction: "left" as const,
  };
  const frames = [
    frame({ ...caster, spriteAction: cue("walk") }, fighter),
    frame(fighter, caster),
    frame(
      { ...fighter, spriteAction: cue("punch") },
      {
        ...caster,
        curHealth: 1,
        longitude: 1,
        latitude: 0,
        direction: "right" as const,
        leftBattle: true,
        spriteAppearance: { body: "female", layers: appearance.layers, version: 1 },
      },
    ),
  ];
  expect(replayFighterActions(frames)).toEqual(
    new Map([
      ["caster", { cues: new Set(["spellcast"]) }],
      ["fighter", { cues: new Set(["spellcast", "punch"]) }],
    ]),
  );
});

it("prepares a high guard only for the recipient of a fitted jab", () => {
  const attacker = {
    ...caster,
    userId: "attacker",
    longitude: 0,
    latitude: 0,
    direction: "left" as const,
  };
  const defender = {
    ...caster,
    longitude: 1,
    latitude: 0,
    direction: "right" as const,
  };
  const plan = replayFighterActions([
    frame(attacker, defender),
    frame(
      { ...attacker, spriteAction: cue("punch") },
      { ...defender, spriteAction: undefined },
    ),
  ]);
  expect(plan.get("caster")?.cues).toEqual(new Set(["spellcast", "block"]));
  expect(plan.get("attacker")?.cues).toEqual(new Set(["spellcast", "punch"]));
});

it("excludes a missing, duplicated or late arrival even if the opening look returns", () => {
  const shown = frame(caster);
  expect(replayFighterActions([]).size).toBe(0);
  for (const gap of [frame(), frame(caster, caster), { ...shown, id: "another" }])
    expect(replayFighterActions([shown, gap, shown]).size).toBe(0);
  expect(replayFighterActions([frame(), shown]).size).toBe(0);
  expect(replayFighterActions([shown, frame()]).size).toBe(0);
});

it("rejects transient appearance changes, disguise, hidden actors, defeat and revival", () => {
  const changes: Partial<ReturnedUserState>[] = [
    { spriteAppearance: undefined },
    { spriteAppearance: { ...appearance, body: "male" } },
    {
      spriteAppearance: {
        ...appearance,
        layers: [{ ...appearance.layers[0]!, color: "red" }],
      },
    },
    { hidden: true },
    { isMasked: true },
    { isOriginal: false },
    { isSummon: true },
    { isAi: true },
    { risesAgain: true },
    { curHealth: 0 },
    { fledBattle: true },
  ];
  for (const change of changes) {
    const changed = frame({ ...caster, ...change });
    expect(replayFighterActions([frame(caster), changed, frame(caster)]).size).toBe(0);
  }
});

it("excludes both sides of a transformation without excluding its witness", () => {
  const next = { ...caster, userId: "next" };
  const witness = { ...caster, userId: "witness" };
  const frames = [
    frame(caster, next, witness),
    frame(caster, witness, {
      ...next,
      transformation: {
        id: "change",
        fromUserId: caster.userId,
        announce: "Arrival",
        log: "New form",
        color: 0,
        glow: 0,
        tier: 1,
      },
    }),
  ];
  expect([...replayFighterActions(frames).keys()]).toEqual(["witness"]);
});

it("requires a supported combat cue and rejects unsupported actions even in a single intermediate frame", () => {
  const standing = frame({ ...caster, spriteAction: undefined });
  const guarding = frame({ ...caster, spriteAction: cue("combat") });
  expect(replayFighterActions([standing, guarding]).size).toBe(0);
  for (const action of ["slash", "shoot", "throw", "die"] as const) {
    const other = frame({ ...caster, spriteAction: cue(action) });
    expect(replayFighterActions([standing, other, frame(caster)]).size).toBe(0);
  }
});

it("plans a block and a terminal defeat once even across repeated final snapshots", () => {
  const guard = { ...caster, spriteAction: cue("block") };
  const down = frame({ ...guard, curHealth: 0 });
  expect(
    replayFighterActions([frame(guard), down, down]).get(guard.userId)?.cues,
  ).toEqual(new Set(["block", "die"]));
  expect(replayFighterActions([down]).size).toBe(0);
  expect(replayFighterActions([frame(guard), down, frame(guard)]).size).toBe(0);
});

it.each(["shuriken", "weapon-c8b41947d7"] as const)(
  "retains %s when rewinding through its final throw only",
  (profile) => {
    const armed: SpriteAppearance = {
      ...appearance,
      layers: [...appearance.layers, { slot: "THROWN", profile, color: "gray" }],
    };
    const ready = frame({
      ...caster,
      spriteAppearance: armed,
      spriteAction: undefined,
    });
    const spent = frame({ ...caster, spriteAction: cue("throw") });
    const end = frame({ ...caster, spriteAction: cue("block") });
    const plan = replayFighterActions([ready, spent, spent, end]).get(caster.userId);
    expect(plan?.cues).toEqual(new Set(["throw", "block"]));
    expect(plan?.star?.appearance).toBe(armed);
    if (profile === "shuriken")
      expect(
        replayFighterActions([
          ready,
          frame({ ...caster, spriteAction: cue("spellcast") }),
        ]).size,
      ).toBe(0);
    for (const frames of [
      [ready, end],
      [ready, spent, ready],
      [ready, spent, end, spent],
      [
        ready,
        frame({
          ...caster,
          spriteAction: cue("throw"),
          spriteAppearance: { ...appearance, body: "male" as const },
        }),
      ],
    ])
      expect(replayFighterActions(frames).size).toBe(0);
  },
);

it("tracks the throwing dagger separately from an off-hand blade through a block and a rewind", () => {
  const spare = {
    slot: "HAND_2",
    profile: "dagger",
    color: "gray",
    mirror: true,
  } as const;
  const knife = { slot: "THROWN", profile: "dagger", color: "gold" } as const;
  const empty: SpriteAppearance = {
    ...appearance,
    body: "male",
    layers: [...appearance.layers, spare],
  };
  const armed: SpriteAppearance = { ...empty, layers: [...empty.layers, knife] };
  const actor = { ...caster, spriteAppearance: armed, spriteAction: cue("throw") };
  const guard = { ...actor, spriteAction: undefined };
  expect(liveFighterActions(guard)?.star?.appearance).toBe(armed);
  expect(
    liveFighterActions({ ...actor, spriteAppearance: { ...armed, body: "female" } }),
  ).toBeUndefined();
  const spent = frame({ ...actor, spriteAppearance: empty });
  const ready = frame(guard);
  const after = frame({
    ...actor,
    spriteAppearance: empty,
    spriteAction: cue("block"),
  });
  const plan = replayFighterActions([ready, spent, spent, after]).get(actor.userId);
  expect(plan?.star?.appearance).toBe(armed);
  expect(plan?.cues).toEqual(new Set(["throw", "block"]));
  expect(replayFighterActions([ready, spent, after, spent]).size).toBe(0);
  expect(replayFighterActions([ready, after]).size).toBe(0);
});

it("keeps the split skirt's throwing knife on the belt through the first jab and spends it once", () => {
  const empty: SpriteAppearance = {
    ...appearance,
    layers: [
      ...appearance.layers,
      { slot: "LEGS", profile: "skirt", color: "brown" },
      { slot: "CHEST", profile: "leather", color: "brown" },
      { slot: "HEAD", profile: "hood-horned", color: "brown" },
      { slot: "ITEM_1", profile: "shield", color: "brown" },
      { slot: "piercing", profile: "piercing", color: "silver" },
      { slot: "HAND_1", profile: "armarmour", color: "brown" },
      { slot: "HAND_2", profile: "armarmour", mirror: true, color: "brown" },
    ],
  };
  const knife = { slot: "THROWN", profile: "dagger", color: "gray" } as const;
  const armed: SpriteAppearance = { ...empty, layers: [...empty.layers, knife] };
  const ready = {
    ...caster,
    direction: "left" as const,
    longitude: 0,
    latitude: 0,
    spriteAppearance: armed,
    spriteAction: undefined,
  };
  const target = {
    ...caster,
    userId: "guard",
    direction: "right" as const,
    longitude: 1,
    latitude: 0,
    spriteAction: undefined,
  };
  const jab = { ...ready, spriteAction: cue("punch") };
  const spent = { ...ready, spriteAppearance: empty, spriteAction: cue("throw") };
  const raised = { ...spent, spriteAction: cue("block") };
  expect(liveFighterActions(jab)?.star?.appearance).toBe(armed);
  expect(
    replayFighterActions([frame(ready, target), frame(jab, target)]).get(jab.userId)
      ?.cues,
  ).toEqual(new Set(["punch"]));
  const look = {
    body: armed.body,
    hair: null,
    dyes: {},
    parts: ["pants", "skirt", "boots", "leather", "armarmour", "necklace"],
    attachments: wornFittedAttachments(armed, canBeltDagger(armed)),
  } as const;
  expect(prepareCombatOutfit(look, "combat")?.throwingGuard).toBe(true);
  expect(
    look.attachments?.some(
      (item) => item.socket === "Hips" && item.profile === "dagger",
    ),
  ).toBe(true);
  const frames = [
    frame(ready, target),
    frame(jab, target),
    frame(spent, target),
    frame(raised, target),
  ];
  const plan = replayFighterActions(frames).get(jab.userId);
  expect(plan?.star?.appearance).toBe(armed);
  expect(plan?.cues).toEqual(new Set(["punch", "throw", "block"]));
  expect(replayFighterActions([...frames, frame(spent, target)]).has(jab.userId)).toBe(
    false,
  );
  expect(
    liveFighterActions({
      ...jab,
      spriteAppearance: {
        ...armed,
        layers: armed.layers.filter((layer) => layer.slot !== "LEGS"),
      },
    }),
  ).toBeUndefined();
});

it("keeps off-hand blades sheathed for basic attacks and falls back on a slash", () => {
  for (const profile of ["dagger", "sword"] as const) {
    const offHand = { slot: "HAND_2", profile, mirror: true, color: "gray" } as const;
    const equipped = (...items: SpriteAppearance["layers"]) => ({
      ...caster,
      spriteAppearance: { ...appearance, layers: [...appearance.layers, ...items] },
      spriteAction: cue("punch"),
      direction: "left" as const,
    });
    const fighter = equipped(offHand);
    const plan = liveFighterActions(fighter);
    expect(plan?.cues.has("punch")).toBe(true);
    expect(plan?.cues.has("die")).toBe(true);
    if (!plan) throw new Error("Missing fitted action plan");
    expect(supportsLiveFighter({ ...fighter, spriteAction: cue("slash") }, plan)).toBe(
      false,
    );
    expect(supportsLiveGuards([fighter], "right")).toBe(false);
    expect(
      liveFighterActions(
        equipped(offHand, { slot: "HAND_1", profile: "armarmour", color: "gray" }),
      ),
    ).toBeDefined();
    for (const invalid of [
      equipped({ ...offHand, mirror: false }),
      equipped({ ...offHand, slot: "HAND_1" }),
      equipped(offHand, offHand),
      equipped(offHand, { ...offHand, slot: "HAND_1", mirror: false }),
      equipped({ ...offHand, profile: "katana" }),
    ])
      expect(liveFighterActions(invalid)).toBeUndefined();
  }
});

it.each([
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-JBTjl1mvOWRfTPX0Igj03-main-d255a2fffa3a.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-I6bph15IwA0--iAwacxIn-main-1789ed5e0875.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-nQMWgYekEooSmiQbm-GqY-main-36ba9fe26b1b.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SJs7nn-cUwy-VtLt_vMwC-main-1ce543afc1c1.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-3K5S1f3bguURTXtIArEkD-main-3d4685f5ea89.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-f8F9ZRiwifvb5qkFVXW0W-main-d5db3c80aea1.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-GMxlkBSJ35CWS48YhKoG6-main-43e70c10e0b5.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-XEF1l9ZgsrFqKiPWnanS9-main-9d9406ccd224.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZBIkFSPX25psvyIS2Is_y-main-b29d27c797e0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-main-ae7a2d4e4029.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fDU9jCPZtH7YHbdQPO9RF-main-25d24b15223f.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-WMHV_3jN8BFtJmjdk5zuv-main-0c94404cdae1.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp",
  "https://ui0arpl8sm.ufs.sh/f/MF86Oy_bOE3NZUQauinAm.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-czs_soa4-j2Qq42Y_E0d9-main-3a3127522a1c.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kHYEy1VxYMXj6etdI0LUW-main-31b8c51c1a04.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LmDfPrPIIJY-f9hzv7IJE-main-4e5cb7f3ea34.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-oLHZBrmZhEg2qpchCblNw-main-31b8c51c1a04.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-97U7ui81xEMFFVz1Isn-z-main-17401b3d5ba7.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-main-fe5b2d202b62.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-KH1C53S6OQKEDkZT3Ym86-main-b6f4b4a661c5.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YGWuZN__c1OD0Y1p2CtI9-main-d20a74dd054d.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7LMSPoGX6OMdjtpBu0mRs-main-8d4c7721b095.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-jXgvKSBhhLCqhE9t4VzCX-main-f0f6a44e7702.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TOatobUxk7Flq7HWe4EfO-main-5bd9ce3a2053.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uO4sBfcUGUZ7SYUTEaq4Q-main-6a3b200cfb61.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-main-40774f74fd50.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-yTHaQ_sdw-JW0C35W-Uo9-main-6ddffd33c551.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7WY2QmiPnbWnir7RPS1X9-main-eee0b1ddac58.webp",
  "https://ui0arpl8sm.ufs.sh/f/Y9Fl-qUUSb6HJWuOlHDUx.png",
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ53hXBY797jl4ubX8xrRqTZasyMp2WA5eLGUP",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6soBZac1Wtx0Rj5A6RChu-main-89462e9d0206.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-Mze5A3srtyycdxFC-sMwp.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ZF5jMvECgiNBgrr4icqk-main-bed7ec52b7fd.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-main-772821913a45.webp",
  "https://ui0arpl8sm.ufs.sh/f/OkZNMz2Mhc63nkBVZ3Lk9.webp",
  "https://ui0arpl8sm.ufs.sh/f/zp6KUV6D1n_kEJ4C9UHup.png",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-PyOD1yzV9rtQiiMXwW38H-main-2e944dc607fc.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-V2qtmcqQ7encMGIbay1TS-main-bd36ddc3bbe7.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RWDWENhorIa5zRfeHtOU7-main-772821913a45.webp",
  "https://ui0arpl8sm.ufs.sh/f/lzAi8J-6y6bxAPPyL3POX.webp",
  "https://ui0arpl8sm.ufs.sh/f/bn0WSLZhQDTiNPWveEtmy.webp",
  "https://ui0arpl8sm.ufs.sh/f/m-Dl27oHF1rtNlyAm-dv6.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-main-648922cea9c5.webp",
  "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzphGdIHUCToatIj3q1EcUVmCM7KRrQ2d4ObS0",
  "https://ui0arpl8sm.ufs.sh/f/J4iBF7CPC5n3VsHfJZdjf.webp",
  "https://ui0arpl8sm.ufs.sh/f/Cw4oE45NzqUlaD620cJNL.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-main-e04323156f1a.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-K3PiEiOZOkYKFCwVtHhT3-0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-main-4266bd4afe06.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-main-026fa96d4dcf.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-n8EP0t5NN3zhzxXiDdZIY-main-22e643ced031.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3LRn9KO0o17R4ojbzvifJ-main-8778f57b8a4f.webp",
  "https://ui0arpl8sm.ufs.sh/f/YqVPKihRQhGql_UbH-GD3.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-main-8f535110b122.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-2r5LghYdi8AjThUJ4EvEU-main-281218bd810b.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-main-f20427d3ec7c.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3-2jbHJN_4IjEs4765e91-main-d5ad27158537.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-FXT177HCfitw5HcwRPNGs.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-vbeLKbGzdqybYdzHXB43D.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-main-335608aa1d58.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-pIFYUPRaHCsD0ZWO4Kybu-0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-main-60e8e9dfeb26.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-DmMCPGT03QeUWTUvU3LiX.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-main-a44d592648f5.webp",
  "https://ui0arpl8sm.ufs.sh/f/55Uzobts_jcI-H_opXvbX.webp",
  "https://ui0arpl8sm.ufs.sh/f/4c0hmOGMzteoNyfD8d6hw.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4Eo44biJr4J4FaJZk2iCC-main-b8baf9507f4a.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-main-52d39fdd5312.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7T_S65RAV7gVg9AsfKlMK-main-56947ece2205.webp",
  "https://ui0arpl8sm.ufs.sh/f/5hcApRbCUCx63H_o_sec8.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-main-7d6a53e18c41.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-main-6727156fd8c8.webp",
])("keeps the registered blade through casting and defeat with %s", (avatar) => {
  const outfit = resolveNpcOutfit({ avatar })!.appearance;
  const main = primaryBlade(outfit, "battle", true);
  const extraCues: SpriteAction["animation"][] =
    main === "axe" || main === "sickle" ? [] : [main === "dagger" ? "thrust" : "block"];
  const player = makeBattleUser("player", {
    latitude: 0,
    longitude: 1,
    direction: "left",
    spriteAppearance: resolveSpriteAppearance({ gender: "Female" }),
  });
  const guard = makeBattleUser("guard", {
    avatar,
    isAi: true,
    isOriginal: true,
    latitude: 0,
    longitude: 0,
    direction: "right",
    spriteAppearance: undefined,
  });
  const opener = frame(player, guard);
  const plan = liveFighterActions(guard, opener.usersState)!;
  expect(supportsLiveGuards(opener.usersState, player.direction)).toBe(true);
  expect(plan?.bladeTargets?.get(player.userId)).toBe("fitted");
  expect(plan?.cues).toEqual(
    new Set(["slash", "die", "hurt", "spellcast", ...extraCues]),
  );
  expect(primaryBlade(outfit, "battle")).toBe(
    outfit.layers.some((p) => p.profile === "plate") &&
      outfit.layers.some((p) => p.slot === "HAND_1" && p.profile === "katana")
      ? "katana"
      : undefined,
  );
  const strike = { ...guard, spriteAction: cue("slash") };
  if (main === "katana" && outfit.body === "male") {
    for (const spare of ["sword", "katana", "spear"]) {
      const target = {
        ...player,
        spriteAppearance: {
          ...player.spriteAppearance!,
          body: "male" as const,
          layers: [
            ...player.spriteAppearance!.layers,
            { slot: "HAND_2" as const, profile: spare, mirror: true, color: "gray" },
          ],
        },
      };
      const punch = { ...target, spriteAction: { ...cue("punch"), longitude: 0 } };
      const live = liveFighterActions(guard, [target, guard]);
      const replay = replayFighterActions([
        frame(target, guard),
        frame(target, strike),
        frame(punch, guard),
        frame(target, { ...guard, curHealth: 0 }),
      ]);
      const clearsSpare =
        spare !== "spear" ||
        fitEquipment(outfit.layers, outfit.body).some(
          (layer) => layer.profile === "katana",
        );
      expect(live?.bladeTargets?.has(target.userId) ?? false).toBe(clearsSpare);
      expect(replay.has(guard.userId)).toBe(clearsSpare);
    }
  }
  const block = { ...guard, spriteAction: cue("block") };
  const cast = { ...guard, spriteAction: cue("spellcast") };
  const down = { ...guard, curHealth: 0 };
  expect(supportsLiveFighter(block, plan, [player, block])).toBe(
    extraCues.includes("block"),
  );
  for (const other of [strike, cast, down])
    expect(supportsLiveFighter(other, plan, [player, other])).toBe(true);
  for (const turns of [[], [strike, cast]]) {
    const result = replayFighterActions([
      opener,
      ...turns.map((other) => frame(player, other)),
      frame(player, down),
    ]).get(guard.userId);
    expect(result?.bladeTargets).toEqual(plan.bladeTargets);
    expect(result?.cues.has("die")).toBe(true);
    expect(result?.cues.has("slash")).toBe(true);
  }
  const mirrored = {
    ...guard,
    spriteAppearance: {
      ...outfit,
      npcOutfit: true as const,
      layers: outfit.layers.map((part) =>
        part.slot === "HAND_1" ? { ...part, mirror: !part.mirror } : part,
      ),
    },
  };
  expect(supportsLiveFighter(mirrored, plan, [player, mirrored])).toBe(false);
  if (
    outfit.layers.some(
      (p) =>
        p.slot === "HAND_2" &&
        (p.profile === "shield" ||
          p.profile === "axe" ||
          p.profile === "dagger" ||
          p.profile === "seal-card-fan" ||
          p.profile === "foundry-crucible" ||
          p.profile === "riveted-roundshield"),
    )
  ) {
    const flipped = {
      ...outfit,
      layers: outfit.layers.map((p) =>
        p.slot === "HAND_2" ? { ...p, mirror: false } : p,
      ),
    };
    expect(primaryBlade(flipped, "battle", true)).toBeUndefined();
    const wrongArm = {
      ...guard,
      spriteAppearance: { ...flipped, npcOutfit: true as const },
    };
    expect(supportsLiveFighter(wrongArm, plan, [player, wrongArm])).toBe(false);
  }
  const changed = {
    ...guard,
    spriteAppearance: {
      ...outfit,
      npcOutfit: true as const,
      layers: outfit.layers.filter((p) => p.slot !== "HAND_1"),
    },
  };
  expect(supportsLiveFighter(changed, plan, [player, changed])).toBe(false);
  expect(replayFighterActions([opener, frame(player, changed)]).has(guard.userId)).toBe(
    false,
  );
});

it("starts a watch guard with its spear, including a defeat before its first turn", () => {
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp";
  const uniform = resolveNpcOutfit({ avatar })!.appearance;
  const player = makeBattleUser("player", {
    latitude: 0,
    longitude: 1,
    direction: "left",
    spriteAppearance: {
      ...appearance,
      layers: [
        ...appearance.layers,
        { slot: "shirt", profile: "shirt", color: "black" },
        { slot: "feet", profile: "sandals", color: "black" },
      ],
    },
  });
  for (const spriteAppearance of [
    undefined,
    { ...uniform, npcOutfit: true as const },
  ]) {
    const guard = makeBattleUser("guard", {
      avatar,
      isAi: true,
      isOriginal: true,
      latitude: 0,
      longitude: 0,
      direction: "right",
      spriteAppearance,
    });
    const opener = frame(player, guard);
    const plan = liveFighterActions(guard, opener.usersState)!;
    expect(plan?.cues).toEqual(new Set(["slash", "die", "block", "hurt"]));
    expect(plan?.bladeTargets?.get(player.userId)).toBe("fitted");
    const slash = { ...guard, spriteAction: cue("slash") };
    const block = { ...guard, spriteAction: cue("block") };
    const down = { ...guard, curHealth: 0 };
    for (const other of [guard, slash, block, down])
      expect(supportsLiveFighter(other, plan, [player, other])).toBe(true);
    for (const turns of [[], [slash, block]]) {
      const replay = replayFighterActions([
        opener,
        ...turns.map((other) => frame(player, other)),
        frame(player, down),
      ]).get(guard.userId);
      expect(replay?.bladeTargets).toEqual(plan.bladeTargets);
      expect(replay?.cues.has("die")).toBe(true);
      expect(replay?.cues.has("slash")).toBe(true);
    }
    for (const invalid of [
      {
        ...guard,
        spriteAppearance: { ...uniform, layers: uniform.layers.slice(0, -1) },
      },
      { ...guard, isSummon: true },
      { ...guard, spriteAction: cue("spellcast") },
      { ...guard, spriteAction: cue("punch") },
    ]) {
      expect(supportsLiveFighter(invalid, plan, [player, invalid])).toBe(false);
      expect(
        replayFighterActions([opener, frame(player, invalid)]).has(guard.userId),
      ).toBe(false);
    }
  }
});

it.each([
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3V_gdHYaclMB1gTyOPAbV-main-782112d1afca.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-v7T9_XdGMfP46em0dPuBc-main-84598d9f5e8a.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-0PZU_FvlbM3ErYGlD5r56-main-e3de85db0334.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-_YNqmh1xbL43c_aXS2ehP-main-a4e9eeeef4bb.webp",
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJuPc3g1CyJLoOFkrcn4gxSwCfEQ9eMNXZlG8b",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-68rxfOxV_k6fD8QetaMBe-main-6c7a0c968a66.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-rnc3jNgf5s6QLqPDGqOlF.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-T7TYehJfXths45JKAutZe-main-05c6b2e5aa80.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d-t1xbnAoIZWEE2F8U8iS-main-ffdb05f48f77.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-DzhOZMl_FOPwO8XzqsGhP-main-d0425a869eb2.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FhRaJlJJoBZgYeeqseBmz-main-5ff98cfc1881.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rd192n7iA32QKYWJD6o93-main-d45b635239f2.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-wIvRTu5-w3t-ztCKLg2_F-main-4b4a6638fc6d.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-8Zb-tCyDv56qXWMtYR52O-main-863a4993bae9.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-76agufMNnRmDMqFvfCNhC-main-f66abae157c0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-qbpVUXSCQ43qrxTBVCGhk-main-f66abae157c0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-VidPR8ZOB0NFHfVkAqNKn-main-f66abae157c0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-y5NvXwqU9D7_28loEi9Cf-main-f66abae157c0.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-AIIydZ6pbGGpU1JTXPNRP-0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2OXJEXoktxJcjqMkE851g-main-e5ee91c495de.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mGZm1NTqwcRNkDr5bLsaQ-main-5f2587d5e159.webp",
  "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJh2nXBjMfUBdnwAX5LTajlNc4mrgzi0RJtqpM",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-main-aa597564d23e.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-main-27c9c15a089a.webp",
  "https://ui0arpl8sm.ufs.sh/f/wHdMkNhHnxwykGYKLtXXj.webp",
  "https://uploadthing.b-cdn.net/f/content-NBVEXpYD8aRhwFof6jq45.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-kkRImVBXHpsbT5umRzTEo-main-e1ecfa3b3e99.webp",
  "https://ui0arpl8sm.ufs.sh/f/4Kd-UlQJzx1V62ibh0pc_.webp",
  "https://ui0arpl8sm.ufs.sh/f/0Skp5PQiFhTfLt6UNO9a0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-OJ4mfMTWWr0sITFH8C2Au-main-14aa580ddd66.webp",
  "https://ui0arpl8sm.ufs.sh/f/WcRihRlPNO7qFWEsAbpUr.webp",
  "https://ui0arpl8sm.ufs.sh/f/_4klyO6uSAhyewLQ-6qYu.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-z-5yOixqfgvxakGkP-2mE-main-b349f9771cb4.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-g8l7lt-ua1ptrWvhqjrnl-main-7118349e6c67.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-L-g9faFE3GKLVRSs-LTid-0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3GgiBgw-ysNtvTqvMJYqL-main-99d690d91c42.webp",
  "https://ui0arpl8sm.ufs.sh/f/FQz_E6Th6IhXnQWWHmJyT.webp",
  "https://ui0arpl8sm.ufs.sh/f/gopYfpegWNAse4ykX4erP.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gTGZvqrKmImOlBFDV5BXu-main-40f58fb8aeb2.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4cS42hlE24BN8IPse-jLu-main-c8c892adcf3a.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fHo_dn7STwHkDe4_4geXp-main-f5d76b7b932a.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-0V_CpyH3J27X49WFr_gHR-0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-5nfTe8PUxNO4ktfL1-OgP-main-4d1117c9265c.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BUxrRsXKaEEPV01CUKbl6-main-2cfc68fccf4b.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-MGpps-kXOFm4aNBYahJ0_-main-ae828c004b3c.webp",
  "https://ui0arpl8sm.ufs.sh/f/VShwDbcrioVMHPyaxQXu-.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Q1ufQB8unfxIqkoGmRjuj-main-b61bc6509ad7.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-main-ad99cd83a31d.webp",
  "https://ui0arpl8sm.ufs.sh/f/content-u11nCsXy5LRVZE9WPBdDf-0.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-zkAM4ErznMkOE3ennaAX5-main-0fa7a327368e.webp",
  "https://ui0arpl8sm.ufs.sh/f/jP9H2n07VZ7SmKj8-YfcK.webp",
  "https://ui0arpl8sm.ufs.sh/f/NZKVM_yx5ZHfXSRvzYvX4.webp",
  "https://ui0arpl8sm.ufs.sh/f/_UkBt5Mh77IUp6GOh-cUT.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-main-e58bfa93e1e4.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ne75niX4whUEkou0bYcTC-main-b8443238b426.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-main-3905dd4ba72b.webp",
])(
  "keeps the registered unarmed uniform while guarding, countering and falling with %s",
  (avatar) => {
    const uniform = resolveNpcOutfit({ avatar })!.appearance;
    const player = makeBattleUser("player", {
      latitude: 0,
      longitude: 1,
      direction: "left",
      spriteAppearance: appearance,
    });
    for (const spriteAppearance of [
      undefined,
      { ...uniform, npcOutfit: true as const },
    ]) {
      const guard = makeBattleUser("guard", {
        avatar,
        isAi: true,
        isOriginal: true,
        latitude: 0,
        longitude: 0,
        direction: "right",
        spriteAppearance,
      });
      const opener = frame(player, guard);
      const plan = liveFighterActions(guard, opener.usersState)!;
      expect(plan?.cues).toEqual(new Set(["punch", "die", "block", "spellcast"]));
      expect(replayFighterActions([opener]).has(guard.userId)).toBe(true);
      const counter = { ...guard, spriteAction: cue("punch") };
      const down = { ...guard, curHealth: 0 };
      expect(supportsLiveFighter(counter, plan)).toBe(true);
      expect(
        replayFighterActions([opener, frame(player, counter), frame(player, down)]).get(
          guard.userId,
        )?.cues,
      ).toEqual(new Set(["punch", "die"]));
      const changes: Partial<ReturnedUserState>[] = [
        { avatar: null, avatarLight: null },
        { isSummon: true },
        { isOriginal: false },
        { isMasked: true },
        { risesAgain: true },
        { battleFootprintRadius: 1 },
        { spriteAction: cue("slash") },
        { spriteAppearance: { ...uniform, layers: uniform.layers.slice(0, -1) } },
      ];
      for (const change of changes) {
        const altered = { ...guard, ...change };
        expect(supportsLiveFighter(altered, plan)).toBe(false);
        expect(
          replayFighterActions([opener, frame(player, altered)]).has(guard.userId),
        ).toBe(false);
      }
    }
  },
);

it.each([
  [
    "hellfire-hound",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018--xF_-Uz5lF83yLGpQW2Z1-main-f45f00b90e65.webp",
    135,
  ],
  ["cinderclaw-prowler", "https://ui0arpl8sm.ufs.sh/f/d6iSIL7riB5EKgzAt3QUX.png", 210],
  [
    "monster-of-the-moon",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzkrBVT7gTEWCgRcq1QomvB3suLUXxZJ6AS4YV",
    360,
  ],
  [
    "kaeruun",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018--DHFxpBupYMiCUxTOekGf-main-90889d0e393a.webp",
    400,
  ],
  [
    "spintret",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-T4iLiYblNMxBHmyCfVp3K-main-9a0021fec3b2.webp",
    180,
  ],
  [
    "brassel",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Fuu-PW-W30kuQOOlN_YEP-main-85dd08f728aa.webp",
    180,
  ],
  [
    "glimmermoth",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-fPHbAdToPNequ4j99Cpxp-main-2b8dbba072bf.webp",
    135,
  ],
  [
    "tetsuboku-no-mamori",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-e02hsRkt4zE-RsxhPrSJ8-main-a58d5e761d4f.webp",
    270,
  ],
  ["varkesh", "https://ui0arpl8sm.ufs.sh/f/3k_CqsA7p_0YgRNcE3UYr.png", 180],
  [
    "cryverin",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-d_rZiKu5QtovK1qQJKZEK-main-d6f0304bb8a7.webp",
    210,
  ],
  ["ashen-wisp", "https://ui0arpl8sm.ufs.sh/f/fzjKW_Cmyx1Jg4StJYuoe.png", 305],
  [
    "byakuho",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-KB4S6xvKDDhv4wDvMuQuJ-main-8ed0034cf55f.webp",
    305,
  ],
  [
    "core-horror",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-AQi-bHJ-5tHXtxrnc0P9E-main-c26f9dc4befc.webp",
    180,
  ],
  [
    "dune-camel",
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJnQltfp5mojJ0EqeDCvBrNmZaXVdY97gSpOWi",
    180,
  ],
  [
    "glasshade",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-8q6pd_yZyYVcVPHUHVkoF-main-014a341b5ebd.webp",
    180,
  ],
  [
    "ice-bear",
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJdqXmGaP62PI3ciLaYzgVX8FopBADxSrGmvQl",
    180,
  ],
  [
    "kugatsunagi",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-87b1bO9k4SI81KBYNoM8M-main-902d7ba56063.webp",
    55,
  ],
  [
    "pyrrakai",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-S18oJw3ucXF3UaE4RWpIH-main-acb8b1fd80fc.webp",
    30,
  ],
  [
    "somen-shoko",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-VvStGchROaGF7RBpdhIKP-main-65f52c97494c.webp",
    30,
  ],
  [
    "toto-baby-dragon",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BuyM_4fl_NPR0BgF8oKAw-main-322317884a0d.webp",
    105,
  ],
  [
    "tsukihana",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0AWnoVjMebJo1-QzkaaOA-main-f0016bc3fe3d.webp",
    155,
  ],
  [
    "yasei-no-seirei",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-PABaty97w16YWPOW65iT0-main-815013fbde9f.webp",
    55,
  ],
  [
    "ember-fox",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-AFCsgwxOdlWwV5cwxEfN8-main-986c91c5976f.webp",
    305,
  ],
  [
    "jelly-chakra-beast",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-msKodzIJSH2J_BO-1FCIN-main-e70949e38b48.webp",
    -70,
  ],
  [
    "poison-salamander",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-WsxviOuT_lkmv2TErd8L3-main-e96bb579be70.webp",
    -195,
  ],
  [
    "rock-golem",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TVKloRX_SAakD6WBcQd1S-main-087f928c2f99.webp",
    -320,
  ],
  [
    "sandling",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-G8RPruFGyWX818aSlmIwJ-main-516044048eb0.webp",
    255,
  ],
  [
    "moss-wolf",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-AkGY27OK7lNmxvGAcGtJr-main-021b7ed4985f.webp",
    180,
  ],
  ["the-silence", "https://ui0arpl8sm.ufs.sh/f/che_pl5-gAh1TVUwE3g7w.webp", 410],
  ["sayo", "https://ui0arpl8sm.ufs.sh/f/OLKd4WHp6L6sfKryD87dU.webp", -135],
  [
    "warped-taka",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-kPCr_dLz14u5Ky1WhjRAb-main-e54c32933f91.webp",
    -340,
  ],
  [
    "blazdrift",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-QkeO3FM0wjewDRCcWzUFP-main-1f83d89a38be.webp",
    -204,
  ],
  [
    "jellyfish",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1WAgDucRwcwGZ_yQ9r0uN-main-d65185a35b24.webp",
    150,
  ],
] as const)(
  "plans consecutive fitted jabs against the registered %s guard",
  (profile, avatar, offset) => {
    const target = makeBattleUser("guard", {
      latitude: 0,
      longitude: 1,
      direction: "right",
      isAi: true,
      isOriginal: true,
      spriteAppearance: undefined,
      avatar,
    });
    const look = resolveNpcOutfit(target)!.appearance;
    expect(look.layers[0]?.profile).toBe(profile);
    const reach = equippedJabGuard(target, look);
    if (!reach || reach === "project") throw new Error("Missing measured guard");
    expect(reach.offset).toBe(offset);
    for (const body of ["male", "female"] as const) {
      const player = {
        ...caster,
        spriteAppearance: { ...appearance, body },
        spriteAction: undefined,
        latitude: 0,
        longitude: 0,
        direction: "left" as const,
      };
      const punch = { ...player, spriteAction: cue("punch") };
      const start = frame(player, target);
      const contact = frame(punch, target);
      expect(supportsLiveGuards([player, target], player.direction)).toBe(true);
      const plan = replayFighterActions([start, contact, start, contact]).get(
        player.userId,
      );
      expect(plan?.cues.has("punch")).toBe(true);
      expect(plan?.kick).toBeUndefined();
    }
    expect(supportsLiveGuards([{ ...target, battleFootprintRadius: 1 }], "left")).toBe(
      false,
    );
    expect(
      supportsLiveGuards([{ ...target, spriteAppearance: look, avatar: null }], "left"),
    ).toBe(false);
  },
);

it("uses the player jab against a single-hex guard without changing the defender rig", () => {
  const punch = {
    ...caster,
    spriteAction: cue("punch"),
    latitude: 0,
    longitude: 0,
    direction: "left" as const,
  };
  const defender = makeBattleUser("guard", {
    latitude: 0,
    longitude: 1,
    direction: "right",
    isAi: true,
    isOriginal: true,
    spriteAppearance: {
      ...appearance,
      layers: [{ slot: "body", profile: "blackgate-reaver", color: "brown" }],
    },
  });
  const eligible = (target: ReturnedUserState, extra: ReturnedUserState[] = []) => {
    const users = [punch, target, ...extra];
    return [
      supportsLiveGuards(users, punch.direction),
      replayFighterActions([frame(...users)]).has(punch.userId),
    ];
  };
  expect(eligible(defender)).toEqual([true, true]);
  for (const slot of ["HAND_1", "HAND_2"] as const) {
    for (const profile of ["gloves", "armarmour"] as const) {
      const gloved: ReturnedUserState = {
        ...defender,
        isAi: false,
        spriteAppearance: {
          ...appearance,
          layers: [...appearance.layers, { slot, profile, color: "black" }],
        },
      };
      expect(eligible(gloved)).toEqual([true, true]);
      expect(
        eligible({
          ...gloved,
          spriteAppearance: {
            ...appearance,
            layers: [
              ...gloved.spriteAppearance!.layers,
              {
                slot: slot === "HAND_1" ? "HAND_2" : "HAND_1",
                profile: "sword",
                color: "gray",
              },
            ],
          },
        }),
      ).toEqual([false, false]);
    }
  }
  expect(liveFighterActions(defender)).toBeUndefined();
  const equipped = (profile: string, hand?: string): ReturnedUserState => ({
    ...defender,
    spriteAppearance: {
      ...appearance,
      layers: [
        { slot: "body", profile, color: "brown" },
        ...(hand ? [{ slot: "HAND_1" as const, profile: hand, color: "gray" }] : []),
      ],
    },
  });
  const avatar =
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQTnB4kjhzBPya1rwfCIqOTU0cV5xgsMeo3u2";
  const guard = { ...defender, avatar, spriteAppearance: undefined };
  const warden = {
    ...guard,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp",
  };
  const courier = {
    ...guard,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp",
  };
  const kit = resolveNpcOutfit(courier)!.appearance;
  expect(eligible(courier)).toEqual([true, true]);
  expect(
    eligible({
      ...courier,
      spriteAppearance: {
        ...kit,
        layers: kit.layers.filter((layer) => layer.slot !== "NECKLACE"),
      },
    }),
  ).toEqual([false, false]);
  const spear = resolveNpcOutfit(warden)!.appearance;
  const shifted = (mirror: boolean) => ({
    ...warden,
    spriteAppearance: {
      ...spear,
      layers: spear.layers.map((layer) =>
        layer.slot === "HAND_1" ? { ...layer, color: "red", mirror } : layer,
      ),
    },
  });
  const totem = {
    ...guard,
    isSummon: true,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FrcrpaFGmQ1HTrZnAgpxI-main-61c4db5fba5b.webp",
  };
  const golem = {
    ...guard,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-yMWZ4urBoDnGmztJ6lCnH-main-89712109729d.webp",
  };
  expect(eligible(golem)).toEqual([true, true]);
  expect(eligible({ ...golem, isMasked: true })).toEqual([false, false]);
  expect(eligible(totem)).toEqual([true, true]);
  expect(eligible({ ...totem, battleFootprintRadius: 1 })).toEqual([false, false]);
  expect(
    eligible({
      ...totem,
      spriteAppearance: {
        ...equipped("watatsumi-totem", "sword").spriteAppearance!,
        npcOutfit: true,
      },
    }),
  ).toEqual([false, false]);
  expect(eligible(warden)).toEqual([true, true]);
  expect(eligible(shifted(false))).toEqual([true, true]);
  expect(eligible(shifted(true))).toEqual([false, false]);
  expect(eligible({ ...warden, hidden: true })).toEqual([false, false]);
  const trident = resolveNpcOutfit(guard)!.appearance;
  expect(eligible(guard)).toEqual([true, true]);
  const summon = { ...guard, isSummon: true, spriteAppearance: appearance };
  expect(eligible(summon)).toEqual([true, true]);
  const next = {
    ...guard,
    userId: "next",
    transformation: {
      id: "change",
      fromUserId: guard.userId,
      announce: "Arrival",
      log: "New form",
      color: 0,
      glow: 0,
      tier: 1,
    },
  };
  const old = { ...guard, risesAgain: true, leftBattle: true };
  expect(eligible({ ...guard, risesAgain: true })).toEqual([true, true]);
  expect(eligible(old, [next])).toEqual([true, true]);
  const unknown = { ...next, avatar: null, spriteAppearance: appearance };
  expect(eligible(old, [unknown])).toEqual([false, false]);
  expect(eligible(unknown, [old])).toEqual([false, false]);
  expect(eligible({ ...unknown, leftBattle: true }, [next])).toEqual([true, true]);
  expect(eligible(old)).toEqual([false, true]);
  const dressed = (layers: SpriteAppearance["layers"]) => ({
    ...guard,
    spriteAppearance: { ...trident, layers },
  });
  const grip = trident.layers.find((layer) => layer.slot === "HAND_1");
  expect(grip?.profile).toBe("tide-trident");
  const swap = (changes: Partial<SpriteAppearance["layers"][number]>) =>
    dressed(
      trident.layers.map((layer) =>
        layer === grip ? { ...layer, ...changes } : layer,
      ),
    );
  expect(eligible(swap({ color: "red" }))).toEqual([true, true]);
  for (const target of [
    swap({ mirror: true }),
    swap({ profile: "sword" }),
    swap({ slot: "HAND_2" }),
    dressed(trident.layers.slice(0, -1)),
    { ...guard, isSummon: true, isOriginal: false },
    { ...guard, risesAgain: true, battleFootprintRadius: 1 },
    { ...guard, isSummon: true, isMasked: true },
    { ...swap({ mirror: true }), risesAgain: true },
    { ...guard, battleFootprintRadius: 1 },
    { ...guard, isAi: false, spriteAppearance: trident },
    { ...guard, spriteAppearance: { ...trident, body: "female" as const } },
    { ...guard, avatar: null, spriteAppearance: trident },
  ])
    expect(eligible(target)).toEqual([false, false]);
  expect(eligible(guard, [{ ...caster, userId: "ally" }])).toEqual([true, true]);
  expect(eligible(equipped("sad-puppy"))).toEqual([true, true]);
  expect(eligible(equipped("core-canister"))).toEqual([false, false]);
  for (const staff of ["shaper-staff", "sotek-staff"])
    expect(eligible(equipped("shaper", staff))).toEqual([true, true]);
  expect(eligible(equipped("shaper"))).toEqual([false, false]);
  expect(eligible(equipped("shaper", "sword"))).toEqual([false, false]);
  const third = {
    ...caster,
    userId: "third",
    longitude: 3,
    direction: "right" as const,
  };
  expect(eligible(defender, [third])).toEqual([true, true]);
  // The replay knows the exact target. Live play also has to allow for a
  // follow-up against the third fighter.
  for (const change of [
    { isSummon: true },
    { isAi: true, battleFootprintRadius: 1 },
    { risesAgain: true },
    { spriteAppearance: equipped("core-canister").spriteAppearance },
  ]) {
    expect(eligible(defender, [{ ...third, ...change }])).toEqual([false, true]);
    expect(eligible(defender, [{ ...third, ...change, direction: "left" }])).toEqual([
      true,
      true,
    ]);
  }
  expect(supportsLiveGuards([punch], punch.direction)).toBe(false);
  for (const change of [
    { battleFootprintRadius: 1 },
    { isSummon: true },
    { isOriginal: false },
    { risesAgain: true },
    { isMasked: true },
    { hidden: true },
    {
      spriteAppearance: {
        ...appearance,
        layers: [{ slot: "body", profile: "corn-collector", color: "brown" }],
      },
    },
    {
      spriteAppearance: {
        ...appearance,
        layers: [
          ...defender.spriteAppearance!.layers,
          { slot: "HAND_1", profile: "sword", color: "gray" },
        ],
      },
    },
  ] satisfies Partial<ReturnedUserState>[])
    expect(eligible({ ...defender, ...change })).toEqual([false, false]);
});

const bladeDuel = () => {
  const outfit: SpriteAppearance = {
    ...appearance,
    layers: [
      ...appearance.layers,
      { slot: "shirt", profile: "shirt", color: "white" },
      { slot: "feet", profile: "sandals", color: "black" },
    ],
  };
  const guard = makeBattleUser("guard", {
    longitude: 1,
    latitude: 0,
    direction: "right",
    spriteAppearance: outfit,
    spriteAction: undefined,
  });
  const wield = (profile: string, action: "slash" | "thrust" = "slash") =>
    makeBattleUser("striker", {
      longitude: 0,
      latitude: 0,
      direction: "left",
      spriteAction: cue(action),
      spriteAppearance: {
        ...outfit,
        layers: [...outfit.layers, { slot: "HAND_1", profile, color: "gray" }],
      },
    });
  return { guard, wield };
};

it("replans a blade duel on each frame when a temporary summon prevents a fixed guard", () => {
  const { guard, wield } = bladeDuel();
  const pet = makeBattleUser("pet", {
    isSummon: true,
    isAi: true,
    direction: "right",
    controllerId: guard.userId,
    longitude: 3,
    latitude: 0,
  });
  for (const weapon of ["dagger", "sword"]) {
    const slash = wield(weapon);
    const ready = { ...slash, spriteAction: undefined };
    const cut = { ...slash, spriteAction: { ...cue("slash"), id: "return" } };
    const opening = frame(ready, guard);
    const early = frame(slash, guard);
    const call = frame(slash, guard, pet);
    const end = frame(cut, guard);
    const battle = [opening, early, call, end];
    expect(replayFighterActions(battle).has(slash.userId)).toBe(false);
    expect(completedReplayFighters(battle)).toBeUndefined();
    const during = frame(cut, guard, pet);
    expect(liveGuardGroup(during.usersState)).toEqual([cut, guard]);
    expect(completedReplayFighters([opening, early, call, during])).toBeUndefined();
    const moving = {
      ...pet,
      spriteAction: { ...cue("walk"), longitude: 3 },
    };
    const second = {
      ...moving,
      userId: "ally",
      controllerId: cut.userId,
      direction: cut.direction,
      latitude: 3,
      spriteAction: { ...cue("walk"), id: "ally-walk", latitude: 3 },
    };
    expect(liveGuardGroup([moving, cut, second, guard])).toEqual([cut, guard]);
    expect(
      completedReplayFighters([
        opening,
        early,
        call,
        frame(moving, cut, second, guard),
      ]),
    ).toBeUndefined();
    const unarmed = { ...ready, spriteAppearance: appearance };
    const jab = frame({ ...unarmed, spriteAction: cue("punch") }, guard, pet);
    expect(completedReplayFighters([frame(unarmed, guard), jab])).toBeUndefined();

    for (const users of [
      [cut, guard, { ...pet, controllerId: "someone-else" }],
      [cut, guard, { ...pet, battleFootprintRadius: 1 }],
      [cut, guard, { ...pet, spriteAction: cue("punch") }],
      [cut, guard, pet, { ...pet, userId: "second" }],
      [cut, guard, moving, { ...second, spriteAction: cue("punch") }],
      [cut, guard, moving, { ...second, risesAgain: true }],
      [cut, guard, moving, { ...second, controllerId: guard.userId }],
      [cut, guard, moving, { ...second, isSummon: false }],
      [cut, guard, { ...pet, longitude: 1, latitude: -1 }],
      [cut, { ...guard, longitude: 3 }, { ...pet, longitude: 1 }],
      [{ ...cut, spriteAction: cue("shoot") }, guard, pet],
    ])
      expect(liveGuardGroup(users)).toBe(users);

    expect(
      completedReplayFighters([opening, early, call, frame(guard, cut)]),
    ).toBeUndefined();
    for (const frames of [
      [opening, early, end],
      [opening, early, call, early],
      [opening, early, frame(slash, guard, { ...pet, isSummon: false }), end],
      [opening, early, call, { ...end, id: "different" }],
      [...battle, frame(cut, { ...guard, hidden: true })],
      [...battle, frame(cut, { ...guard, spriteAppearance: appearance })],
      [...battle, frame(cut, guard, guard)],
    ])
      expect(completedReplayFighters(frames)).toEqual(replayFighterActions(frames));
  }
});

it("keeps the single right katana strapped through a first incoming blade hit", () => {
  const { guard, wield } = bladeDuel();
  const starter = resolveSpriteAppearance({ gender: "Female" });
  const katana = { slot: "HAND_1", profile: "katana", color: "gray" } as const;
  const defender = (layers: SpriteAppearance["layers"]) => ({
    ...guard,
    spriteAppearance: { ...starter, layers },
  });
  const target = defender([...starter.layers, katana]);
  for (const profile of ["sword", "katana", "dagger", "axe"]) {
    const first = wield(profile);
    const ready = { ...first, spriteAction: undefined };
    const draw = (passive: ReturnedUserState) =>
      liveFighterActions(first, [first, passive], [ready, passive]);
    const plan = draw(target);
    expect(plan?.bladeTargets?.get(target.userId)).toBe("fitted");
    expect(plan?.sheathedGuards?.has(target.userId)).toBe(true);
    const replay = replayFighterActions([frame(ready, target), frame(first, target)]);
    expect(replay.get(first.userId)?.bladeTargets).toEqual(plan?.bladeTargets);
    expect(replay.get(target.userId)?.cues.size).toBe(0);
    const reversed = defender([...starter.layers, { ...katana, mirror: true }]);
    expect(draw(reversed)).toBeUndefined();
    expect(replayFighterActions([frame(first, reversed)]).size).toBe(0);
    const paired = defender([
      ...starter.layers,
      katana,
      { slot: "HAND_2", profile: "dagger", mirror: true, color: "gray" },
    ]);
    const longHair = defender([
      ...starter.layers.map((layer) =>
        layer.slot === "hair" ? { ...layer, profile: "hair-long" } : layer,
      ),
      katana,
    ]);
    for (const changed of [paired, longHair]) {
      expect(draw(changed)?.bladeTargets).toBeUndefined();
      const duel = replayFighterActions([frame(ready, changed), frame(first, changed)]);
      if (profile === "axe" && changed === paired) {
        expect(duel.size).toBe(0);
      } else {
        expect(duel.get(changed.userId)?.bladeTargets?.get(first.userId)).toBe(
          "fitted",
        );
        expect(duel.get(first.userId)?.bladeTargets?.get(changed.userId)).toBe(
          "fitted",
        );
      }
    }
  }
});

it("keeps a field opponent in its fitted guard through a player draw and a counter", () => {
  const { wield } = bladeDuel();
  const guard = makeBattleUser("guard", {
    longitude: 1,
    latitude: 0,
    direction: "right",
    isAi: true,
    isOriginal: true,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RBW5KsIXmTGR710D2y2Y7-main-5cda5e3df1ac.webp",
  });
  const reply = { ...guard, spriteAction: { ...cue("punch"), longitude: 0 } };
  for (const profile of ["sword", "katana", "dagger", "axe"]) {
    const player = wield(profile);
    const start = { ...player, spriteAction: undefined };
    const draw = liveFighterActions(player, [player, guard], [start, guard]);
    expect(draw?.bladeTargets?.get(guard.userId)).toBe("fitted");
    expect(draw?.sheathedGuards?.has(guard.userId)).toBe(true);
    const replay = replayFighterActions([
      frame(start, guard),
      frame(player, guard),
      frame(player, reply),
    ]);
    expect(replay.get(player.userId)?.bladeTargets).toEqual(draw?.bladeTargets);
    expect(replay.get(guard.userId)?.cues.has("punch")).toBe(true);
    const summoned = { ...guard, isSummon: true };
    expect(
      liveFighterActions(player, [player, summoned])?.bladeTargets,
    ).toBeUndefined();
    expect(replayFighterActions([frame(player, summoned)]).has(player.userId)).toBe(
      false,
    );
  }
});

it.each([
  [
    "covered",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0Jf6KNZgKQWtVGUzFkpnk-main-ad99cd83a31d.webp",
  ],
  [
    "barefoot",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-x8WbnaeJe4fkH-vCi4itG-main-e58bfa93e1e4.webp",
  ],
  [
    "cooper",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-main-fc89ab2aee37.webp",
  ],
  [
    "scarf",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp",
  ],
] as const)(
  "keeps the %s jab guard through a cut, counter and second cut",
  (_stance, avatar) => {
    const { guard, wield } = bladeDuel();
    const enemy = {
      ...guard,
      isAi: true,
      isOriginal: true,
      avatar,
      spriteAppearance: {
        ...resolveNpcOutfit({ avatar })!.appearance,
        npcOutfit: true as const,
      },
    };
    const reply = { ...enemy, spriteAction: { ...cue("punch"), longitude: 0 } };
    for (const weapon of [
      "sword",
      "katana",
      "spear",
      "saber",
      "whip",
      "axe",
      "dagger",
      "fan",
      "sickle",
    ]) {
      const player = wield(weapon);
      const start = { ...player, spriteAction: undefined };
      const repeat = { ...player, spriteAction: { ...cue("slash"), id: "second" } };
      const first = [player, enemy];
      const next = [player, reply];
      const draw = liveFighterActions(player, first, [start, enemy]);
      const replay = replayFighterActions([
        frame(start, enemy),
        frame(...first),
        frame(...next),
        frame(repeat, reply),
      ]);
      if (weapon === "spear") {
        const spear = player.spriteAppearance!;
        expect(encounterCut(spear, enemy.spriteAppearance, false, false)).toEqual({
          approachPower: 4,
          recoveryPower: 2.4,
        });
        expect(
          encounterCut(
            { ...spear, body: "male" },
            enemy.spriteAppearance,
            false,
            false,
          ),
        ).toBeUndefined();
      }
      const guardPlan = liveFighterActions(enemy, first);
      if (!draw || !guardPlan) throw new Error("Missing fitted counter");
      expect(draw.bladeTargets?.get(enemy.userId)).toBe("fitted");
      expect(guardPlan.cues.has("punch")).toBe(true);
      expect(guardPlan.bladeTargets).toBeUndefined();
      expect(supportsLiveFighter(reply, guardPlan, next, undefined, first)).toBe(true);
      expect(supportsLiveFighter(repeat, draw, [repeat, reply], "slash", next)).toBe(
        true,
      );
      expect(replay.get(player.userId)?.bladeTargets).toEqual(draw.bladeTargets);
      expect(replay.get(enemy.userId)?.cues.has("punch")).toBe(true);
      const reversed = replayFighterActions([
        frame(start, enemy),
        frame(start, reply),
        frame(player, reply),
      ]);
      expect(reversed.get(player.userId)?.bladeTargets).toEqual(draw.bladeTargets);
      expect(reversed.get(enemy.userId)?.cues.has("punch")).toBe(true);
      const swapped = {
        ...enemy,
        spriteAppearance: {
          ...enemy.spriteAppearance,
          layers: enemy.spriteAppearance.layers.slice(0, -1),
        },
      };
      expect(supportsLiveFighter(player, draw, [player, swapped])).toBe(false);
      expect(
        replayFighterActions([frame(start, enemy), frame(player, swapped)]).has(
          player.userId,
        ),
      ).toBe(false);
    }
  },
);

it("requires a fitted male guard for a jab past an off-hand axe", () => {
  const { guard, wield } = bladeDuel();
  const axe = { slot: "HAND_2", profile: "axe", mirror: true, color: "gray" } as const;
  const base = guard.spriteAppearance!;
  const wearer = {
    ...guard,
    spriteAppearance: {
      ...base,
      body: "male" as const,
      layers: [...base.layers, axe],
    },
  };
  const plan = liveFighterActions(wearer);
  if (!plan) throw new Error("Missing stowed axe plan");
  expect(plan.cues.has("punch")).toBe(true);
  expect(plan.cues.has("die")).toBe(true);
  expect(supportsLiveFighter({ ...wearer, spriteAction: cue("slash") }, plan)).toBe(
    false,
  );
  const sheaths = new Set<string>();
  expect(supportsLiveGuards([wearer], "left")).toBe(false);
  expect(supportsLiveGuards([wearer], "left", sheaths)).toBe(true);
  expect(sheaths.has(wearer.userId)).toBe(true);
  const attacker = wield("sword");
  const jab = replayFighterActions([
    frame({ ...attacker, spriteAction: cue("punch") }, wearer),
  ]);
  expect(jab.get(attacker.userId)?.sheathedGuards).toEqual(sheaths);
  expect(jab.get(wearer.userId)?.cues.size).toBe(0);
  expect(
    replayFighterActions([frame(attacker, wearer)])
      .get(attacker.userId)
      ?.bladeTargets?.get(wearer.userId),
  ).toBe("fitted");
  for (const invalid of [
    { ...base, layers: [...base.layers, axe] },
    { ...wearer.spriteAppearance, layers: [...base.layers, { ...axe, mirror: false }] },
    {
      ...wearer.spriteAppearance,
      layers: [...base.layers, { ...axe, slot: "HAND_1", mirror: true }],
    },
  ] satisfies SpriteAppearance[])
    expect(
      liveFighterActions({ ...wearer, spriteAppearance: invalid }),
    ).toBeUndefined();
});

it("drops a chain of jabs if the final guard changes its equipment", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  const spare = {
    ...base,
    layers: [
      ...base.layers,
      { slot: "HAND_2", profile: "dagger", color: "gray", mirror: true } as const,
    ],
  };
  const first = { ...wield("sword"), spriteAction: cue("punch") };
  const second = {
    ...guard,
    spriteAppearance: spare,
    spriteAction: { ...cue("punch"), longitude: 2 },
  };
  const last = {
    ...first,
    userId: "last",
    longitude: 2,
    spriteAppearance: spare,
    spriteAction: undefined,
  };
  const start = frame(first, second, last);
  expect(replayFighterActions([start]).size).toBe(3);
  const end = frame(first, second, { ...last, spriteAppearance: base });
  expect(replayFighterActions([start, end]).size).toBe(0);
});

it("waits for a matching live blade strike and rechecks the opposing player's guard", () => {
  const { guard, wield } = bladeDuel();
  for (const actor of [
    wield("sword"),
    wield("katana"),
    wield("dagger"),
    wield("dagger", "thrust"),
  ]) {
    const opening = { ...actor, spriteAction: undefined };
    const plan = liveFighterActions(actor, [actor, guard])!;
    expect(liveFighterActions(opening, [opening, guard])?.bladeTargets).toBeUndefined();
    expect(plan.bladeTargets).toEqual(
      replayFighterActions([frame(actor, guard)]).get(actor.userId)?.bladeTargets,
    );
    expect(plan.sheathedGuards).toEqual(new Set([guard.userId]));
    for (const animation of [
      "block",
      "thrust",
      "slash",
      "spellcast",
      "throw",
      "shoot",
      "crossbow",
      "punch",
    ] as const) {
      const next = { ...actor, spriteAction: cue(animation) };
      const sword = actor.spriteAppearance!.layers.some(
        (layer) => layer.profile === "sword" || layer.profile === "katana",
      );
      expect(supportsLiveFighter(next, plan, [next, guard])).toBe(
        animation === "slash" ||
          animation === "spellcast" ||
          animation === (sword ? "block" : "thrust"),
      );
    }
    const moved = { ...guard, longitude: 2 };
    expect(
      supportsLiveFighter(actor, plan, [actor, moved], actor.spriteAction!.id),
    ).toBe(true);
    expect(supportsLiveFighter(actor, plan, [actor, moved], "previous")).toBe(false);
    for (const change of [
      { isMasked: true },
      { direction: actor.direction },
      { spriteAction: cue("punch") },
      { spriteAction: cue("shoot") },
      {
        spriteAppearance: {
          ...actor.spriteAppearance!,
          layers: [
            ...actor.spriteAppearance!.layers,
            {
              slot: "HAND_2",
              profile: "dagger",
              mirror: false,
              color: "gray",
            } as const,
          ],
        },
      },
      { isSummon: true },
      { spriteAppearance: appearance },
    ]) {
      const users = [actor, { ...guard, ...change }];
      expect(liveFighterActions(actor, users)).toBeUndefined();
      expect(supportsLiveFighter(actor, plan, users)).toBe(false);
    }
    const arrival = { ...guard, userId: "third", longitude: 2 };
    expect(supportsLiveFighter(actor, plan, [actor, guard, arrival])).toBe(false);
    expect(supportsLiveFighter(actor, plan, [actor, arrival])).toBe(false);
  }
});

it("keeps reciprocal NPC grips across a change of target in a mixed formation", () => {
  const rival = (avatar: string, userId: string, longitude: number) =>
    makeBattleUser(userId, {
      avatar,
      longitude,
      latitude: 0,
      direction: longitude % 2 ? "right" : "left",
      isAi: true,
      isOriginal: true,
      spriteAppearance: {
        ...resolveNpcOutfit({ avatar })!.appearance,
        npcOutfit: true,
      },
    });
  const sword = rival(
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-main-60e8e9dfeb26.webp",
    "sword",
    2,
  );
  const spear = rival(
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzphGdIHUCToatIj3q1EcUVmCM7KRrQ2d4ObS0",
    "spear",
    1,
  );
  const robe = rival(
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzrMpolgv4fPaX5ME0GW2FRtebgh1BJNVmQkKT",
    "robe",
    3,
  );
  const acolyte = rival(
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzEuOg3K7jK2JvnHgLOldXB4NmbqQcF6a89ZUi",
    "acolyte",
    0,
  );
  const opening = frame(sword, spear, robe, acolyte);
  const slash = { ...sword, spriteAction: cue("slash") };
  const counter = { ...spear, spriteAction: { ...cue("slash"), longitude: 2 } };
  const follow = {
    ...sword,
    spriteAction: { ...cue("slash"), id: "follow", longitude: 3 },
  };
  const jab = { ...robe, spriteAction: { ...cue("punch"), longitude: 2 } };
  const plan = liveFighterActions(sword, opening.usersState)!;
  const replay = replayFighterActions([
    opening,
    frame(slash, spear, robe, acolyte),
    frame(slash, counter, robe, acolyte),
    frame(follow, counter, robe, acolyte),
    frame(follow, counter, jab, acolyte),
    frame(follow, counter, jab, { ...acolyte, spriteAction: cue("punch") }),
  ]);
  expect(replay.size).toBe(4);
  expect([...plan.bladeTargets!.keys()]).toEqual(["spear", "robe"]);
  expect(replay.get("sword")?.bladeTargets).toEqual(plan.bladeTargets);
  expect(replay.get("spear")?.bladeTargets?.get("sword")).toBe("fitted");
  expect(replay.get("robe")?.cues.has("punch")).toBe(true);
  expect(replay.get("acolyte")?.cues.has("punch")).toBe(true);
  const { wield } = bladeDuel();
  for (const weapon of ["sword", "dagger", "katana", "axe"]) {
    const cut = { ...wield(weapon), longitude: 2 };
    const player = { ...cut, spriteAction: undefined };
    const start = frame(player, spear, robe, acolyte);
    const drawn = liveFighterActions(player, start.usersState);
    const strike = frame(cut, spear, robe, acolyte);
    const reply = frame(cut, counter, robe, acolyte);
    const turn = frame(
      { ...cut, spriteAction: follow.spriteAction },
      counter,
      robe,
      acolyte,
    );
    const recorded = replayFighterActions([
      start,
      strike,
      reply,
      turn,
      frame(turn.usersState[0]!, counter, jab, acolyte),
    ]);
    expect(drawn?.squad).toBe(true);
    expect(drawn?.bladeTargets?.size).toBe(2);
    expect(recorded.size).toBe(4);
    expect(recorded.get(player.userId)?.bladeTargets).toEqual(drawn?.bladeTargets);
    expect(recorded.get("spear")?.bladeTargets?.get(player.userId)).toBe("fitted");
    expect(
      liveFighterActions(spear, start.usersState)?.bladeTargets?.get(player.userId),
    ).toBe("fitted");
    expect(
      nextLiveFighter(cut, drawn!, strike.usersState, undefined, start.usersState),
    ).toBe(drawn);
    const changed = { ...robe, isSummon: true };
    expect(liveFighterActions(player, [player, spear, changed])?.squad).toBeUndefined();
    expect(
      liveFighterActions(player, [player, spear, { ...player, userId: "ally" }])?.squad,
    ).toBeUndefined();
    expect(liveFighterActions(player, [player, robe, acolyte])?.squad).toBeUndefined();
    expect(
      replayFighterActions([start, frame(cut, spear, changed, acolyte)]).has(
        player.userId,
      ),
    ).toBe(false);
  }

  const moved = { ...spear, longitude: 5 };
  const users = [slash, moved, robe, acolyte];
  expect(nextLiveFighter(slash, plan, users, "slash", opening.usersState)).toBe(plan);
  expect(
    nextLiveFighter(slash, plan, users, undefined, opening.usersState),
  ).toBeUndefined();
  expect(replayFighterActions([opening, frame(...users)]).has("sword")).toBe(false);
  for (const change of [
    { isSummon: true },
    { hidden: true },
    { isMasked: true },
    { spriteAppearance: appearance },
  ]) {
    const changed = frame(sword, spear, { ...robe, ...change }, acolyte);
    expect(liveFighterActions(sword, changed.usersState)).toBeUndefined();
    expect(replayFighterActions([opening, changed]).has("sword")).toBe(false);
  }
  const reinforcement = { ...spear, userId: "reserve", longitude: 4 };
  const joined = frame(...opening.usersState, reinforcement);
  expect(nextLiveFighter(sword, plan, joined.usersState)).toBeUndefined();
  expect(replayFighterActions([opening, joined]).has("sword")).toBe(false);
});

it("keeps a measured blade and counter when an idle ally joins outside the exchange", () => {
  const { guard, wield } = bladeDuel();
  const cut = wield("sword");
  const ready = { ...cut, spriteAction: undefined };
  const counter = { ...guard, spriteAction: { ...cue("punch"), longitude: 0 } };
  const opening = frame(ready, guard);
  const strike = frame(cut, guard);
  const plan = liveFighterActions(cut, strike.usersState)!;
  const ally = { ...guard, direction: cut.direction, userId: "ally", longitude: 4 };
  const summon = {
    ...ally,
    isAi: true,
    isSummon: true,
    spriteAppearance: undefined,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FrcrpaFGmQ1HTrZnAgpxI-main-61c4db5fba5b.webp",
  };
  const finish = frame(
    { ...cut, spriteAction: { ...cue("slash"), id: "finish" } },
    { ...guard, curHealth: 0 },
  );
  for (const extra of [
    ally,
    summon,
    { ...ally, direction: guard.direction },
    { ...ally, spriteAction: cue("spellcast") },
  ]) {
    const reply = frame(ready, counter, extra);
    expect(
      supportsLiveFighter(ready, plan, reply.usersState, "slash", strike.usersState),
    ).toBe(true);
    const replay = replayFighterActions([opening, strike, reply, finish]);
    expect(replay.get(cut.userId)?.bladeTargets).toEqual(plan.bladeTargets);
    expect(replay.get(guard.userId)?.cues.has("punch")).toBe(true);
  }
  for (const extra of [
    { ...ally, longitude: 2 },
    { ...ally, spriteAction: cue("slash") },
    { ...summon, avatar: "unknown" },
  ]) {
    const reply = frame(ready, counter, extra);
    expect(
      supportsLiveFighter(ready, plan, reply.usersState, "slash", strike.usersState),
    ).toBe(false);
    expect(replayFighterActions([opening, strike, reply, finish]).has(cut.userId)).toBe(
      false,
    );
  }
});

it.each(["dagger", "paired-daggers", "axe", "fan", "sickle", "flail"] as const)(
  "keeps the %s drawn between two Proctor Clone counters",
  (weapon) => {
    const { guard, wield } = bladeDuel();
    const first = {
      ...guard,
      isAi: true,
      isOriginal: true,
      spriteAppearance: undefined,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp",
    };
    const second = { ...first, userId: "second", longitude: -1 };
    const strike = wield(weapon);
    const ready = { ...strike, spriteAction: undefined };
    const reply = (enemy: typeof first) => ({
      ...enemy,
      spriteAction: { ...cue("punch"), id: enemy.userId, longitude: 0 },
    });
    const opening = frame(ready, first, second);
    const draw = frame(strike, first, second);
    const counter = frame(ready, reply(first), second);
    const repeat = {
      ...strike,
      spriteAction: { ...cue("slash"), id: "again", longitude: -1 },
    };
    const turn = frame(repeat, first, second);
    const end = frame(ready, first, reply(second));
    const grip = liveFighterActions(strike, draw.usersState, opening.usersState);
    if (!grip) throw new Error("Missing fitted grip");
    expect(grip.bladeTargets).toEqual(
      new Map([
        [first.userId, "fitted"],
        [second.userId, "fitted"],
      ]),
    );
    expect(
      nextLiveFighter(ready, grip, counter.usersState, "slash", draw.usersState),
    ).toBe(grip);
    expect(
      nextLiveFighter(repeat, grip, turn.usersState, undefined, counter.usersState),
    ).toBe(grip);
    const replay = replayFighterActions([opening, draw, counter, turn, end]);
    expect(replay.get(strike.userId)?.bladeTargets).toEqual(grip.bladeTargets);
    for (const target of [first, second])
      expect(replay.get(target.userId)?.cues.has("punch")).toBe(true);
  },
);

it.each(["player", "proctor"] as const)(
  "changes blade targets after a %s joins and checks the first knockout against the previous hex",
  (opponent) => {
    const { guard, wield } = bladeDuel();
    const cut = wield("sword");
    const ready = { ...cut, spriteAction: undefined };
    const other = {
      ...guard,
      userId: "second",
      longitude: -1,
      ...(opponent === "proctor"
        ? {
            avatar:
              "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp",
            isAi: true,
            spriteAppearance: undefined,
          }
        : {}),
    };
    const fallen = { ...guard, curHealth: 0 };
    const opening = frame(ready, guard);
    const strike = frame(cut, fallen);
    const live = liveFighterActions(cut, strike.usersState, opening.usersState)!;
    expect(live?.bladeTargets?.get(guard.userId)).toBe("fitted");
    for (const prior of [
      fallen,
      { ...guard, longitude: 2 },
      { ...guard, userId: "someone-else" },
    ]) {
      expect(
        liveFighterActions(cut, strike.usersState, [ready, prior]),
      ).toBeUndefined();
    }
    const join = frame(other, ready, fallen);
    const change = nextLiveFighter(
      ready,
      live,
      join.usersState,
      "slash",
      strike.usersState,
    )!;
    const second = {
      ...cut,
      spriteAction: { ...cue("slash"), id: "other", longitude: other.longitude },
    };
    const next = frame(second, fallen, other);
    expect(live.bladeTargets?.has(other.userId)).toBe(false);
    expect(change?.bladeTargets?.get(other.userId)).toBe("fitted");
    expect(
      nextLiveFighter(second, change, next.usersState, undefined, join.usersState),
    ).toBe(change);
    expect(
      nextLiveFighter(second, change, next.usersState, undefined, strike.usersState),
    ).toBeUndefined();
    const reply = frame(ready, fallen, {
      ...other,
      spriteAction: { ...cue("punch"), longitude: 0 },
    });
    const replay = replayFighterActions([opening, strike, join, next, reply]);
    expect(replay.get(cut.userId)?.bladeTargets).toEqual(change.bladeTargets);
    expect(replay.get(other.userId)?.cues.has("punch")).toBe(true);
    for (const bad of [
      { ...other, isSummon: true },
      { ...other, hidden: true },
      { ...other, longitude: 3 },
    ]) {
      expect(
        replayFighterActions([
          opening,
          strike,
          frame(ready, fallen, bad),
          next,
          reply,
        ]).has(cut.userId),
      ).toBe(false);
    }
    const reduced = nextLiveFighter(
      ready,
      change,
      [ready, other],
      undefined,
      reply.usersState,
    );
    expect(reduced?.sheathedGuards).toEqual(new Set([other.userId]));
  },
);

it("keeps a moving teammate fitted on replay without admitting an appearance gap", () => {
  const { guard, wield } = bladeDuel();
  const cut = wield("sword");
  const ally = { ...guard, userId: "ally", longitude: 4, direction: cut.direction };
  const move = { ...ally, longitude: 5, spriteAction: cue("walk") };
  const first = frame(cut, guard, ally);
  const last = frame(cut, guard, move);
  expect(replayFighterActions([first, last]).get(ally.userId)?.cues.size).toBe(0);
  expect(replayFighterActions([first, frame(cut, guard), last]).has(ally.userId)).toBe(
    false,
  );
});

it("draws on each player's first live cut and retains the grip across repeated cues", () => {
  const { guard, wield } = bladeDuel();
  const a = wield("sword");
  const b = {
    ...guard,
    spriteAppearance: { ...a.spriteAppearance!, body: "male" as const },
  };
  const opening = { ...a, spriteAction: undefined };
  const reply = { ...b, spriteAction: { ...cue("slash"), id: "reply", longitude: 0 } };
  const first = [a, b];
  const counter = [a, reply];
  const next = { ...a, spriteAction: { ...cue("slash"), id: "next" } };
  const follow = [next, reply];
  expect(liveFighterActions(opening, [opening, b])?.bladeTargets).toBeUndefined();
  expect(liveFighterActions(b, first)?.bladeTargets).toBeUndefined();
  const left = liveFighterActions(a, first)!;
  const right = liveFighterActions(reply, counter, first)!;
  expect(left.bladeTargets?.get(b.userId)).toBe("fitted");
  expect(right.bladeTargets?.get(a.userId)).toBe("fitted");
  expect(supportsLiveFighter(a, left, counter, "slash", first)).toBe(true);
  expect(supportsLiveFighter(next, left, follow, "slash", counter)).toBe(true);
  expect(supportsLiveFighter(reply, right, follow, "reply", counter)).toBe(true);
  const step = { ...a, longitude: 2, spriteAction: cue("walk") };
  expect(supportsLiveFighter(step, left, [step, reply], "slash", counter)).toBe(true);
  expect(supportsLiveFighter(step, left, [step, reply], "slash", first)).toBe(false);
  expect(liveFighterActions(reply, counter, [opening, b])).toBeUndefined();
  expect(supportsLiveFighter(next, left, follow, "slash", first)).toBe(false);
  const thrust = { ...reply, spriteAction: { ...cue("thrust"), longitude: 0 } };
  expect(supportsLiveFighter(a, left, [a, thrust], "slash", first)).toBe(false);
});

it("keeps a second sword clear on a high strap but rejects loose neckwear", () => {
  const { guard, wield } = bladeDuel();
  const attacker = wield("sword");
  for (const profile of ["axe", "katana"]) {
    const look = { ...wield(profile).spriteAppearance!, body: "male" as const };
    const defender = { ...guard, spriteAppearance: look };
    const plan = liveFighterActions(attacker, [attacker, defender]);
    expect(plan?.bladeTargets?.get(guard.userId)).toBe("fitted");
    for (const extra of [
      { slot: "NECKLACE", profile: "scarf", color: "red" },
      { slot: "HAND_2", profile: "sword", color: "gray", mirror: true },
    ]) {
      const target = {
        ...guard,
        spriteAppearance: { ...look, layers: [...look.layers, extra] },
      };
      expect(
        liveFighterActions(attacker, [attacker, target])?.bladeTargets?.has(
          guard.userId,
        ) ?? false,
      ).toBe(extra.profile === "sword");
    }
  }
});

it.each([
  [
    "warden-key",
    "bow",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-h51B5byN5pAWS3BOososr-main-335608aa1d58.webp",
  ],
  [
    "solstice-wheel",
    "bow",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4Eo44biJr4J4FaJZk2iCC-main-b8baf9507f4a.webp",
  ],
  [
    "moon-crescent",
    "axe",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-A65jEDcPuAXRGryWd6_05-main-7d6a53e18c41.webp",
  ],
  [
    "silk-reaper",
    "sword",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Vg5Tqp6mBvOJsm5zPMpdv-main-6727156fd8c8.webp",
  ],
  [
    "dune-trident",
    "bow",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-main-f20427d3ec7c.webp",
  ],
  [
    "conductor-fork",
    "spear",
    "https://ui0arpl8sm.ufs.sh/f/content-FXT177HCfitw5HcwRPNGs.webp",
  ],
  [
    "great-katana",
    "axe",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7WY2QmiPnbWnir7RPS1X9-main-eee0b1ddac58.webp",
  ],
  [
    "tide-trident",
    "hachiwara",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-3-2jbHJN_4IjEs4765e91-main-d5ad27158537.webp",
  ],
] as const)("delays the %s step past the stowed %s", (blade, spare, avatar) => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  const high: SpriteAppearance = {
    ...base,
    body: "male",
    layers: [
      ...base.layers,
      { slot: "HAND_2", profile: spare, mirror: true, color: "gray" },
    ],
  };
  const attacker = {
    ...wield(blade),
    avatar,
    isAi: true,
    isOriginal: true,
    spriteAppearance: {
      ...resolveNpcOutfit({ avatar })!.appearance,
      npcOutfit: true as const,
    },
  };
  const look = attacker.spriteAppearance;
  const defender = { ...guard, spriteAppearance: high };
  const open = { ...attacker, spriteAction: undefined };
  const jab = { ...defender, spriteAction: { ...cue("punch"), longitude: 0 } };
  expect(primaryBlade(look, "battle", true)).toBe(blade);
  expect(encounterCut(look, high, true, false)).toEqual({
    approachPower: spare === "hachiwara" ? 6 : 12,
  });
  const wide: SpriteAppearance = {
    ...base,
    body: "male",
    layers: [...base.layers, { slot: "HEAD", profile: "wide-hat", color: "gray" }],
  };
  const low: SpriteAppearance = {
    ...base,
    body: "female",
    layers: [...base.layers, { slot: "HEAD", profile: "hood-horned", color: "gray" }],
  };
  expect(bladeGuardMode(wide, blade, true, look)).toBe("counter");
  expect(bladeGuardMode(low, blade, true, look)).toBe("counter");
  const shoulder = encounterCut(look, wide, true, false);
  const lower = encounterCut(look, low, true, false);
  if (blade === "great-katana" || blade === "tide-trident") {
    expect(shoulder?.distance).toBe(1.635);
    expect(lower?.distance).toBe(1.57);
  } else if (
    blade === "dune-trident" ||
    blade === "conductor-fork" ||
    blade === "warden-key"
  ) {
    expect(shoulder?.distance).toBe(2.05);
    expect(lower?.distance).toBe(
      blade === "dune-trident" ? 1.96 : blade === "conductor-fork" ? 2.01 : 1.995,
    );
    const axe: SpriteAppearance = {
      ...base,
      body: "female",
      layers: [
        ...base.layers,
        { slot: "HAND_2", profile: "axe", mirror: true, color: "gray" },
      ],
    };
    expect(bladeGuardMode(axe, blade, true, look)).toBe("counter");
    expect(encounterCut(look, axe, true, false)?.lean).toBe(
      blade === "warden-key" ? undefined : 0.29,
    );
  } else {
    expect(shoulder?.toeReach).toBe(0.46);
    expect(lower?.toeReach).toBe(0.46);
    expect(shoulder?.distance).toBe(blade === "silk-reaper" ? 1.665 : 1.82);
    expect(lower?.recoveryPower).toBe(14);
  }
  expect(encounterCut(look, low, true, true)?.lean).toBeUndefined();
  expect(encounterCut(look, low, false, false)?.lean).toBeUndefined();
  if (spare === "hachiwara") {
    const lowSpare = { ...high, body: "female" as const };
    expect(bladeGuardMode(lowSpare, blade, true, look)).toBe("counter");
    expect(encounterCut(look, lowSpare, true, false)).toEqual({ approachPower: 6 });
  }
  const plan = liveFighterActions(attacker, [attacker, defender], [open, defender]);
  expect(plan?.bladeTargets?.get(defender.userId)).toBe("fitted");
  const replay = replayFighterActions([
    frame(open, defender),
    frame(attacker, defender),
    frame(attacker, jab),
  ]);
  expect(replay.get(attacker.userId)?.bladeTargets).toEqual(plan?.bladeTargets);
  expect(replay.get(defender.userId)?.cues.has("punch")).toBe(true);
  const hood: SpriteAppearance = {
    ...high,
    layers: [
      ...high.layers,
      { slot: "CHEST", profile: "hooded-cloak", color: "black" },
    ],
  };
  expect(bladeGuardMode(hood, blade, true, look)).toBe(
    blade === "silk-reaper" ? "counter" : undefined,
  );
  const beard: SpriteAppearance = {
    ...high,
    layers: [...high.layers, { slot: "beard", profile: "beard-full", color: "gray" }],
  };
  expect(bladeGuardMode(beard, blade, true, look)).toBe("counter");
  expect(encounterCut(look, beard, true, false)?.lean).toBe(
    look.body === "male" ? 0.31 : blade === "silk-reaper" ? 0.295 : 0.365,
  );
  const masked: SpriteAppearance = {
    ...beard,
    layers: [...beard.layers, { slot: "HEAD", profile: "mask", color: "black" }],
  };
  expect(bladeGuardMode(masked, blade, true, look)).toBe("counter");
});

it.each([
  [
    "sword-arming",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-n8EP0t5NN3zhzxXiDdZIY-main-22e643ced031.webp",
    1.36,
    1.32,
  ],
  ["axe", "https://ui0arpl8sm.ufs.sh/f/5hcApRbCUCx63H_o_sec8.webp", 1.36, 1.32],
  [
    "cinder-sabre",
    "https://ui0arpl8sm.ufs.sh/f/YqVPKihRQhGql_UbH-GD3.webp",
    1.26,
    1.23,
  ],
  [
    "studded-war-club",
    "https://ui0arpl8sm.ufs.sh/f/content-pIFYUPRaHCsD0ZWO4Kybu-0.webp",
    1.26,
    1.23,
  ],
  [
    "weapon-c3921731e5",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6BeNEyxNcPhqcQL3q1KUM-main-8f535110b122.webp",
    1.535,
    1.47,
  ],
  [
    "paired-katana",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp",
    1.34,
    1.29,
  ],
  [
    "paired-katana",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-7T_S65RAV7gVg9AsfKlMK-main-56947ece2205.webp",
    1.24,
    1.19,
  ],
  [
    "sword",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-RPyVKLWMVYK6nkznxkJas-main-772821913a45.webp",
    1.44,
    1.39,
  ],
  [
    "katana",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-PyOD1yzV9rtQiiMXwW38H-main-2e944dc607fc.webp",
    1.44,
    1.39,
  ],
  [
    "leaf-spear",
    "https://ui0arpl8sm.ufs.sh/f/content-K3PiEiOZOkYKFCwVtHhT3-0.webp",
    1.44,
    1.39,
  ],
  [
    "elemental-staff",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-SAZrjNFK30GatL9QsPZlN-main-4266bd4afe06.webp",
    1.39,
    1.36,
  ],
  [
    "jewel-staff",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-71AN-IjKcA8FrjirWLyDY-main-e04323156f1a.webp",
    1.39,
    1.36,
  ],
  [
    "bell-hammer",
    "https://ui0arpl8sm.ufs.sh/f/content-vbeLKbGzdqybYdzHXB43D.webp",
    1.17,
    undefined,
  ],
  [
    "sickle",
    "https://ui0arpl8sm.ufs.sh/f/content-DmMCPGT03QeUWTUvU3LiX.webp",
    0.968,
    undefined,
  ],
  [
    "notched-field-blade",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-bCTTWqMLn_clRjR21aB2N-main-026fa96d4dcf.webp",
    0.995,
    undefined,
  ],
  [
    "frost-crescent-cleaver",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Pgf283U2EcKNnhacBQJmV-main-52d39fdd5312.webp",
    0.995,
    undefined,
  ],
] as const)(
  "fits the %s to the outer shoulder past a strap or horn",
  (grip, avatar, high, low) => {
    const { guard } = bladeDuel();
    const base = guard.spriteAppearance!;
    const look = {
      ...resolveNpcOutfit({ avatar })!.appearance,
      npcOutfit: true as const,
    };
    expect(primaryBlade(look, "battle", true)).toBe(grip);
    const strapped: SpriteAppearance = {
      ...base,
      body: "male",
      layers: [...base.layers, { slot: "ITEM_3", profile: "bow", color: "black" }],
    };
    const hood: SpriteAppearance = {
      ...base,
      body: "female",
      layers: [...base.layers, { slot: "HEAD", profile: "hood-horned", color: "red" }],
    };
    const beard: SpriteAppearance = {
      ...base,
      body: "female",
      layers: [
        ...base.layers,
        { slot: "beard", profile: "beard-long", color: "black" },
        { slot: "HAND_2", profile: "hachiwara", mirror: true, color: "gray" },
      ],
    };
    expect(bladeGuardMode(beard, grip, true, look)).toBe("counter");
    if (
      grip === "sword-arming" ||
      grip === "axe" ||
      grip === "cinder-sabre" ||
      grip === "studded-war-club"
    ) {
      expect(encounterCut(look, beard, true, false)?.lateral).toBe(
        grip === "axe" ? 0.1 : grip === "studded-war-club" ? -0.19 : 0,
      );
    } else {
      const cut = encounterCut(look, beard, true, false);
      const deep = grip === "weapon-c3921731e5";
      expect(cut?.toeReach).toBe(deep ? 0.494 : look.body === "male" ? 0.491 : 0.46);
      expect(cut?.recoveryPower).toBe(deep ? 18 : 14);
    }
    for (const [target, distance] of [
      [strapped, high],
      [hood, low],
    ] as const) {
      expect(bladeGuardMode(target, grip, true, look)).toBe("counter");
      const cut = encounterCut(look, target, true, false);
      expect(cut?.distance).toBe(distance);
      if (look.body === "female") {
        expect(cut?.toeReach).toBe(0.46);
        expect(cut?.seconds).toBe(69 / 120);
      }
      expect(encounterCut(look, target, true, true)?.lean).toBeUndefined();
    }
  },
);

it("keeps the short cleaver below low horns and outside the curved sheath", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-d6g0mOM7RBSsYI1hrUVT9-main-ae7a2d4e4029.webp";
  const look = {
    ...resolveNpcOutfit({ avatar })!.appearance,
    npcOutfit: true as const,
  };
  const attacker = {
    ...wield("ice-cleaver"),
    avatar,
    isAi: true,
    isOriginal: true,
    spriteAppearance: look,
  };
  expect(primaryBlade(look, "battle", true)).toBe("ice-cleaver");
  const high: SpriteAppearance = {
    ...base,
    body: "male",
    layers: [
      ...base.layers,
      { slot: "beard", profile: "beard-long", color: "gray" },
      { slot: "HAND_2", profile: "hachiwara", mirror: true, color: "gray" },
    ],
  };
  expect(bladeGuardMode(high, "ice-cleaver", true, look)).toBe("counter");
  expect(encounterCut(look, high, true, false)).toEqual({
    lateral: 0.02,
    approachPower: 6,
    recoveryPower: 12,
  });
  const sheath: SpriteAppearance = {
    ...base,
    body: "female",
    layers: [
      ...base.layers,
      { slot: "HAND_2", profile: "katana", mirror: true, color: "gray" },
    ],
  };
  expect(bladeGuardMode(sheath, "ice-cleaver", true, look)).toBe("counter");
  expect(encounterCut(look, sheath, true, false)?.distance).toBe(1.14);
  for (const profile of ["hood-horned", "helmet-horned"]) {
    const low: SpriteAppearance = {
      ...base,
      body: "female",
      layers: [
        ...base.layers,
        { slot: "HEAD", profile, color: "red" },
        { slot: "HAND_2", profile: "katana", mirror: true, color: "gray" },
      ],
    };
    const defender = { ...guard, spriteAppearance: low };
    const open = { ...attacker, spriteAction: undefined };
    const jab = { ...defender, spriteAction: { ...cue("punch"), longitude: 0 } };
    expect(bladeGuardMode(low, "ice-cleaver", true, look)).toBe("counter");
    expect(encounterCut(look, low, true, false)?.lean).toBeUndefined();
    expect(bladeGuardMode(low, "katana", true, look)).toBeUndefined();
    const plan = liveFighterActions(attacker, [attacker, defender], [open, defender]);
    expect(plan?.bladeTargets?.get(defender.userId)).toBe("fitted");
    const replay = replayFighterActions([
      frame(open, defender),
      frame(attacker, defender),
      frame(attacker, jab),
    ]);
    expect(replay.get(attacker.userId)?.bladeTargets).toEqual(plan?.bladeTargets);
    expect(replay.get(defender.userId)?.cues.has("punch")).toBe(true);
  }
});

it("keeps an encounter on its measured line past the guard's back strap", () => {
  const guard = bladeDuel().guard.spriteAppearance!;
  const withSpare = (profile: string): SpriteAppearance => ({
    ...guard,
    layers: [...guard.layers, { slot: "HAND_2", profile, mirror: true, color: "gray" }],
  });
  const sword = withSpare("sword");
  expect(bladeGuardMode(sword, "katana")).toBe("counter");
  expect(bladeGuardMode(sword, "katana", true)).toBeUndefined();
  expect(bladeGuardMode(sword, "dagger", true)).toBe("counter");
  expect(bladeGuardMode(withSpare("bow"), "dagger", true)).toBeUndefined();
  const male = { ...guard, body: "male" as const };
  const high = { ...sword, body: male.body };
  expect(encounterCut(male, guard, true, false)).toBeUndefined();
  expect(encounterCut(male, high, true, false)?.approachPower).toBe(6);
  expect(encounterCut(male, withSpare("dagger"), true, false)?.approachPower).toBe(4);
  expect(encounterCut(male, high, false, false)).toBeUndefined();
  expect(encounterCut(male, high, true, true)?.approachPower).toBeUndefined();
  expect(bladeGuardMode(high, "katana", true, male)).toBe("counter");
  expect(bladeGuardMode(high, "katana", true, guard)).toBe("counter");
  expect(bladeGuardMode(high, "silk-reaper", true, guard)).toBeUndefined();
  expect(bladeGuardMode(sword, "katana", true, guard)).toBe("counter");
  expect(bladeGuardMode(withSpare("katana"), "axe", true, male)).toBe("counter");
  expect(
    bladeGuardMode(withSpare("katana"), "ice-cleaver", true, male),
  ).toBeUndefined();
  expect(bladeGuardMode(withSpare("axe"), "dune-trident", true, male)).toBeUndefined();
  const pole = { ...withSpare("spear"), body: male.body };
  expect(bladeGuardMode(pole, "sword", true, male)).toBe("counter");
  expect(bladeGuardMode(pole, "katana", true, male)).toBeUndefined();
  expect(bladeGuardMode(pole, "katana", true, guard)).toBe("counter");
  expect(bladeGuardMode(withSpare("bow"), "dagger", true, male)).toBe("counter");
  expect(
    bladeGuardMode(
      { ...high, layers: high.layers.map((p) => ({ ...p, mirror: false })) },
      "katana",
      true,
      male,
    ),
  ).toBeUndefined();
  expect(
    bladeGuardMode(
      {
        ...high,
        layers: [
          ...high.layers,
          { slot: "HEAD", profile: "helmet-horned", color: "gray" },
        ],
      },
      "katana",
      true,
      male,
    ),
  ).toBeUndefined();
});

it("draws the left knife against a trident and returns it for the jab in either actor order", () => {
  const avatar =
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQTnB4kjhzBPya1rwfCIqOTU0cV5xgsMeo3u2";
  const { guard, wield } = bladeDuel();
  const enemy = {
    ...guard,
    avatar,
    isAi: true,
    isOriginal: true,
    spriteAppearance: {
      ...resolveNpcOutfit({ avatar })!.appearance,
      npcOutfit: true as const,
    },
  };
  const base = guard.spriteAppearance!;
  const player = {
    ...wield("dagger"),
    spriteAppearance: {
      ...base,
      body: "male" as const,
      layers: [
        ...base.layers,
        { slot: "HAND_2", profile: "dagger", mirror: true, color: "gray" } as const,
      ],
    },
    spriteAction: undefined,
  };
  for (const reverse of [false, true]) {
    const pair = (hero: ReturnedUserState, rival: ReturnedUserState = enemy) =>
      reverse ? [rival, hero] : [hero, rival];
    const start = pair(player);
    const ready = liveFighterActions(player, start)!;
    expect(ready.bladeTargets).toBeUndefined();
    const armed = liveFighterActions(enemy, start)!;
    expect(armed.bladeTargets?.get(player.userId)).toBe("fitted");
    const cut = { ...player, spriteAction: cue("slash") };
    const strike = pair(cut);
    const drawn = liveGripChange(cut, ready, strike, start, () => true)!;
    expect(drawn.drawnAppearance?.layers.at(-1)?.slot).toBe("HAND_1");
    const jab = { ...player, spriteAction: cue("punch") };
    const punch = pair(jab);
    expect(
      liveGripChange(jab, drawn, punch, strike, () => true)?.cues.has("punch"),
    ).toBe(true);
    expect(nextLiveFighter(enemy, armed, punch, undefined, strike, () => true)).toBe(
      armed,
    );
    const counter = pair(jab, {
      ...enemy,
      spriteAction: { ...cue("slash"), longitude: 0 },
    });
    const frames = [start, strike, punch, counter].map((users) => frame(...users));
    for (let count = 1; count <= frames.length; count++) {
      const plan = replayFighterActions(frames.slice(0, count));
      expect(plan.size).toBe(2);
      expect(plan.get(enemy.userId)?.bladeTargets).toEqual(armed.bladeTargets);
      if (count > 1)
        expect(plan.get(player.userId)?.drawnAppearance).toEqual(drawn.drawnAppearance);
      if (count > 1) {
        const recorded = plan.get(player.userId)!;
        expect(
          replayGrip(recorded, player, frames[0]!.version).bladeTargets,
        ).toBeUndefined();
        expect(replayGrip(recorded, cut, frames[1]!.version)).toBe(recorded);
        if (count > 2)
          expect(replayGrip(recorded, jab, frames[2]!.version).cues.has("punch")).toBe(
            true,
          );
      }
    }
    expect(player.spriteAppearance.layers.at(-1)?.slot).toBe("HAND_2");
  }
});

it.each(["bow", "sickle", "weapon-a40f5c2bc7", "flail"])(
  "leaves the jab open behind the strapped %s during a high cut",
  (profile) => {
    const { guard, wield } = bladeDuel();
    const base = guard.spriteAppearance!;
    const belt = profile === "flail" || profile === "weapon-a40f5c2bc7";
    const strapped: SpriteAppearance = {
      ...base,
      body: "male",
      layers: [
        ...base.layers,
        ...(belt
          ? [
              { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" } as const,
              { slot: "HAND_2", profile, mirror: true, color: "gray" } as const,
            ]
          : [{ slot: "ITEM_6", profile, color: "black" } as const]),
      ],
    };
    const attacker = { ...wield("katana").spriteAppearance!, body: "male" as const };
    expect(bladeGuardMode(strapped, "katana", true, attacker)).toBe("counter");
    expect(encounterCut(attacker, strapped, true, false)?.approachPower).toBe(6);
    expect(bladeGuardMode(strapped, "katana", false, attacker)).toBeUndefined();
    expect(
      bladeGuardMode(strapped, "katana", true, { ...attacker, body: "female" }),
    ).toBeUndefined();
    if (belt) {
      const loose = {
        ...strapped,
        layers: strapped.layers.filter(({ slot }) => slot !== "THROWN"),
      };
      expect(bladeGuardMode(loose, "katana", true, attacker)).toBeUndefined();
    }
  },
);

it("keeps the counter available with a fitted collar while checking projecting layers", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  const attacker = wield("katana").spriteAppearance!;
  const scarf = { slot: "ITEM_1", profile: "scarf", color: "red" } as const;
  const fitted = { ...base, layers: [...base.layers, scarf] };
  expect(bladeGuardMode(fitted, "katana", true, attacker)).toBe("counter");
  expect(
    bladeGuardMode(
      { ...base, layers: [...base.layers, { ...scarf, slot: "NECKLACE" }] },
      "katana",
      true,
      attacker,
    ),
  ).toBeUndefined();
  expect(
    bladeGuardMode(
      {
        ...fitted,
        layers: [
          ...fitted.layers,
          { slot: "HEAD", profile: "helmet-horned", color: "gray" },
        ],
      },
      "katana",
      true,
      attacker,
    ),
  ).toBeUndefined();
});

it.each([
  [
    "leaf-spear",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-rKWmoT0Ez1q4r8jEqprWP-main-648922cea9c5.webp",
  ],
  ["patrol-leaf-spear", "https://ui0arpl8sm.ufs.sh/f/J4iBF7CPC5n3VsHfJZdjf.webp"],
  ["caged-crystal-staff", "https://ui0arpl8sm.ufs.sh/f/lzAi8J-6y6bxAPPyL3POX.webp"],
  [
    "streamered-leaf-spear",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp",
  ],
  [
    "dagger",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-main-fe5b2d202b62.webp",
  ],
  [
    "katana",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Zp0PnhIagkMf-2jyi5NbB-main-60e8e9dfeb26.webp",
  ],
  [
    "sword",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-WxsmoaAoV0y8vqcWYw96y-main-a44d592648f5.webp",
  ],
] as const)(
  "steps under a horned guard with the %s and leaves the jab clear",
  (profile, avatar) => {
    const { guard, wield } = bladeDuel();
    const look = {
      ...resolveNpcOutfit({ avatar })!.appearance,
      npcOutfit: true as const,
    };
    const attacker = {
      ...wield(profile),
      avatar,
      isAi: true,
      isOriginal: true,
      spriteAppearance: look,
    };
    const base = guard.spriteAppearance!;
    const helm: SpriteAppearance = {
      ...base,
      body: "male",
      layers: [
        ...base.layers,
        { slot: "HEAD", profile: "helmet-horned", color: "black" },
      ],
    };
    const defender = { ...guard, spriteAppearance: helm };
    const jab = { ...defender, spriteAction: { ...cue("punch"), longitude: 0 } };
    const open = { ...attacker, spriteAction: undefined };
    const plan = liveFighterActions(attacker, [attacker, defender], [open, defender]);
    expect(plan?.bladeTargets?.get(defender.userId)).toBe("fitted");
    const cut = encounterCut(look, helm, true, false);
    const lowHood: SpriteAppearance = {
      ...base,
      body: "female",
      layers: [
        ...base.layers,
        { slot: "HEAD", profile: "hood-horned", color: "red" },
        { slot: "HAND_2", profile: "katana", mirror: true, color: "gray" },
      ],
    };
    expect(bladeGuardMode(lowHood, profile, true, look)).toBe("counter");
    const shoulder = encounterCut(look, lowHood, true, false);
    expect(shoulder?.seconds).toBe(70 / 120);
    expect(shoulder?.lean).toBe(profile === "dagger" ? 0.31 : 0.28);
    expect(shoulder?.toeReach).toBe(profile === "dagger" ? 0.404 : undefined);
    expect(shoulder?.recoveryPower).toBe(9);
    expect(encounterCut(look, lowHood, true, true)?.lean).toBeUndefined();
    expect(encounterCut(look, lowHood, false, false)?.lean).toBeUndefined();
    const strapped: SpriteAppearance = {
      ...helm,
      layers: [
        ...base.layers,
        { slot: "beard", profile: "beard-long", color: "black" },
        { slot: "HAND_2", profile: "hachiwara", color: "gray", mirror: true },
      ],
    };
    expect(bladeGuardMode(strapped, profile, true, look)).toBe("counter");
    if (profile === "dagger") {
      expect(encounterCut(look, strapped, true, false)?.toeReach).toBe(0.404);
    } else {
      expect(encounterCut(look, strapped, true, false)).toEqual({
        seconds: 70 / 120,
        lean: 0.31,
        distance: profile === "katana" || profile === "sword" ? 1.6 : 1.57,
        lateral: profile === "katana" || profile === "sword" ? 0 : -0.02,
        approachPower: 9,
        recoveryPower: 9,
      });
    }
    if (profile === "dagger" || profile === "katana") {
      const hood: SpriteAppearance = {
        ...helm,
        layers: [
          ...base.layers,
          { slot: "HAND_2", profile: "katana", mirror: true, color: "gray" },
          { slot: "HEAD", profile: "hood-horned", color: "red" },
        ],
      };
      expect(bladeGuardMode(hood, profile, true, look)).toBe("counter");
      expect(encounterCut(look, hood, true, false)).toEqual({
        ...cut,
        lateral: profile === "katana" ? -0.028 : cut?.lateral,
        approachPower: 14,
        recoveryPower: 14,
      });
      const bearded: SpriteAppearance = {
        ...hood,
        layers: [
          ...hood.layers,
          { slot: "beard", profile: "beard-full", color: "gray" },
        ],
      };
      expect(bladeGuardMode(bearded, profile, true, look)).toBe("counter");
    }
    if (profile === "dagger") {
      expect(cut?.lateral).toBeGreaterThan(0);
      expect(
        bladeGuardMode(helm, profile, true, { ...look, body: "female" }),
      ).toBeUndefined();
    } else if (profile === "sword") {
      expect(cut?.seconds).toBe(71 / 120);
      expect(cut?.distance).toBe(1.252);
      expect(cut?.lateral).toBe(-0.031);
      expect(cut?.recoveryPower).toBe(10);
      expect(encounterCut(look, helm, true, true)).toBeUndefined();
      const lower = { ...look, body: "female" as const };
      expect(bladeGuardMode(helm, profile, true, lower)).toBe("counter");
      expect(encounterCut(lower, helm, true, false)?.seconds).toBeUndefined();
    } else if (profile === "katana") {
      expect(cut?.seconds).toBe(71 / 120);
      expect(cut?.lateral).toBeLessThan(0);
      const crowned: SpriteAppearance = {
        ...helm,
        layers: [...base.layers, { slot: "KEYSTONE", profile: "crown", color: "gold" }],
      };
      expect(bladeGuardMode(crowned, profile, true, look)).toBe("counter");
      expect(encounterCut(look, crowned, true, false)).toEqual(cut);
      const ice = resolveNpcOutfit({
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-QY69h271Nx9uHrBeR6jwW-main-b2d624ff6f62.webp",
      })!.appearance;
      expect(primaryBlade(ice, "battle", true)).toBe(profile);
      expect(bladeGuardMode(helm, profile, true, ice)).toBeUndefined();
      expect(bladeGuardMode(crowned, profile, true, ice)).toBeUndefined();
      const trimmed: SpriteAppearance = {
        ...helm,
        layers: [
          ...base.layers,
          { slot: "beard", profile: "facial-hair-9529f249a0", color: "gray" },
        ],
      };
      expect(bladeGuardMode(trimmed, profile, true, ice)).toBe("counter");
      expect(bladeGuardMode(trimmed, profile, true, look)).toBe("counter");
      expect(encounterCut(look, trimmed, true, false)?.distance).toBe(1.6);
      const pole: SpriteAppearance = {
        ...helm,
        layers: [
          ...base.layers,
          { slot: "HAND_2", profile: "spear", color: "gray", mirror: true },
        ],
      };
      expect(bladeGuardMode(pole, profile, true, look)).toBe("counter");
      expect(encounterCut(look, pole, true, false)).toEqual(cut);
      expect(bladeGuardMode(pole, profile, true, ice)).toBeUndefined();
      const hood: SpriteAppearance = {
        ...helm,
        layers: [
          ...base.layers,
          { slot: "CHEST", profile: "hooded-cloak", color: "black" },
          { slot: "ITEM_3", profile: "bow", color: "black" },
        ],
      };
      expect(bladeGuardMode(hood, profile, true, look)).toBe("counter");
      expect(encounterCut(look, hood, true, false)).toEqual(cut);
      expect(bladeGuardMode(hood, profile, true, ice)).toBeUndefined();
      const captured = { ...ice, npcOutfit: true as const };
      for (const raised of [helm, crowned, pole, hood]) {
        expect(bladeGuardMode(raised, profile, true, captured)).toBe("counter");
        expect(encounterCut(captured, raised, true, false)).toEqual({
          seconds: 70 / 120,
          lean: 0.31,
          distance: 1.745,
          lateral: 0.035,
          approachPower: 9,
          recoveryPower: 9,
        });
      }
      expect(encounterCut(captured, lowHood, true, false)?.distance).toBe(1.685);
    } else {
      expect(cut?.seconds).toBe(64 / 120);
      expect(cut?.distance).toBe(profile === "caged-crystal-staff" ? 1.301 : 1.323);
      if (profile === "caged-crystal-staff") expect(cut?.approachPower).toBe(12);
      else if (profile === "leaf-spear" || profile === "patrol-leaf-spear")
        expect(cut?.approachPower).toBe(10);
    }
    if (
      profile === "sword" ||
      profile === "leaf-spear" ||
      profile === "patrol-leaf-spear" ||
      profile === "caged-crystal-staff"
    ) {
      for (const beard of ["beard-full", "beard-long"]) {
        const bearded: SpriteAppearance = {
          ...helm,
          layers: [...helm.layers, { slot: "beard", profile: beard, color: "black" }],
        };
        expect(bladeGuardMode(bearded, profile, true, look)).toBe("counter");
        expect(encounterCut(look, bearded, true, false)?.lean).toBe(0.31);
        const masked: SpriteAppearance = {
          ...bearded,
          layers: [
            ...bearded.layers,
            { slot: "ITEM_1", profile: "mask", color: "black" },
          ],
        };
        expect(bladeGuardMode(masked, profile, true, look)).toBe("counter");
        expect(encounterCut(look, masked, true, false)).toEqual(cut);
      }
    }
    const replay = replayFighterActions([
      frame(open, defender),
      frame(attacker, defender),
      frame(attacker, jab),
    ]);
    expect(replay.get(attacker.userId)?.bladeTargets).toEqual(plan?.bladeTargets);
    expect(replay.get(defender.userId)?.cues.has("punch")).toBe(true);
    expect(bladeGuardMode({ ...helm, body: "female" }, profile, true, look)).toBe(
      "counter",
    );
    if (profile !== "katana")
      expect(bladeGuardMode(helm, "katana", true, look)).toBeUndefined();
  },
);

it("pivots the short dagger thrust below a raised helmet and outside the spare", () => {
  const { guard } = bladeDuel();
  const base = guard.spriteAppearance!;
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-ZokDoe5lurxifxdivMmPE-main-40774f74fd50.webp";
  const look = {
    ...resolveNpcOutfit({ avatar })!.appearance,
    npcOutfit: true as const,
  };
  expect(primaryBlade(look, "battle", true)).toBe("dagger");
  const high: SpriteAppearance = {
    ...base,
    body: "male",
    layers: [...base.layers, { slot: "HEAD", profile: "helmet-horned", color: "red" }],
  };
  expect(bladeGuardMode(high, "dagger", true, look)).toBe("counter");
  expect(encounterCut(look, high, true, false)?.toeReach).toBe(0.38);
  const jaw: SpriteAppearance = {
    ...base,
    body: "female",
    layers: [
      ...base.layers,
      { slot: "beard", profile: "beard-long", color: "black" },
      { slot: "HAND_2", profile: "hachiwara", mirror: true, color: "gray" },
    ],
  };
  expect(bladeGuardMode(jaw, "dagger", true, look)).toBe("counter");
  expect(encounterCut(look, jaw, true, false)?.recoveryPower).toBe(14);
  expect(encounterCut(look, high, true, true)?.toeReach).toBeUndefined();
  expect(encounterCut(look, high, false, false)?.toeReach).toBeUndefined();
});

it("keeps a jab available only when the spare clears the blade in live play and replay", () => {
  const { guard, wield } = bladeDuel();
  for (const body of ["male", "female"] as const) {
    for (const spare of ["sword", "dagger", "katana", "bow", "axe"]) {
      const base = guard.spriteAppearance!;
      const target = {
        ...guard,
        spriteAppearance: {
          ...base,
          body,
          layers: [
            ...base.layers,
            { slot: "HAND_1", profile: "gloves", color: "black" },
            { slot: "HAND_2", profile: spare, color: "gray", mirror: true },
          ],
        },
      };
      const jab = { ...target, spriteAction: { ...cue("punch"), longitude: 0 } };
      for (const weapon of ["sword", "katana", "dagger", "axe"]) {
        const actor = wield(weapon);
        const permitted = weapon !== "axe" || body === "male" || spare === "bow";
        const plan = liveFighterActions(actor, [actor, target]);
        expect(!!plan?.bladeTargets).toBe(permitted);
        for (const frames of [
          [frame(actor, target)],
          [frame(actor, target), frame(actor, jab)],
        ]) {
          expect(replayFighterActions(frames).has(actor.userId)).toBe(permitted);
        }
        if (plan)
          expect(supportsLiveFighter(actor, plan, [actor, jab], "slash")).toBe(true);
      }
    }
  }
});

it("checks the shoulder and the stowed grip before a counter-jab in either order", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  const spare = (profile: string) =>
    ({ slot: "HAND_2", profile, mirror: true, color: "gray" }) as const;
  const helmet = { slot: "HEAD", profile: "helmet-horned", color: "black" } as const;
  const mirror = {
    slot: "ITEM_1",
    profile: "weapon-f08fab6aa1",
    color: "silver",
  } as const;
  for (const [weapon, body, part] of [
    ["axe", "female", spare("dagger")],
    ["spear", "male", spare("sword")],
    ["sword", "male", helmet],
    ["fan", "male", mirror],
    ["sickle", "male", mirror],
    ["whip", "male", spare("axe")],
  ] as const) {
    const cut = wield(weapon);
    const grip = { ...cut.spriteAppearance!, body: "male" as const };
    const actor = { ...cut, spriteAppearance: grip };
    const look = { ...base, body, layers: [...base.layers, part] };
    const target = { ...guard, spriteAppearance: look };
    const jab = { ...target, spriteAction: { ...cue("punch"), longitude: 0 } };
    const ready = { ...actor, spriteAction: undefined };
    expect(bladeGuardMode(look, weapon, false, grip)).toBe("counter");
    if (weapon !== "whip") expect(outsideCut(grip, look)?.lateral).toBeGreaterThan(0);
    const live = liveFighterActions(actor, [actor, target]);
    expect(live?.bladeTargets?.get(target.userId)).toBe("fitted");
    if (!live) throw new Error("Missing live cut");
    expect(
      supportsLiveFighter(actor, live, [actor, jab], "slash", [actor, target]),
    ).toBe(true);
    for (const opening of [frame(actor, target), frame(ready, jab)]) {
      const replay = replayFighterActions([
        frame(ready, target),
        opening,
        frame(actor, jab),
      ]);
      expect(replay.get(actor.userId)?.bladeTargets?.get(guard.userId)).toBe("fitted");
      expect(replay.get(guard.userId)?.cues.has("punch")).toBe(true);
      expect(replay.get(guard.userId)?.bladeTargets).toBeUndefined();
    }
  }
  const equipped = (part: SpriteAppearance["layers"][number]) => ({
    ...base,
    layers: [...base.layers, part],
  });
  const crowned: SpriteAppearance = {
    ...base,
    body: "male",
    layers: [
      ...base.layers,
      spare("sword"),
      { slot: "KEYSTONE", profile: "crown", color: "gold" },
    ],
  };
  const katana = wield("katana").spriteAppearance!;
  for (const body of ["female", "male"] as const) {
    expect(bladeGuardMode(crowned, "katana", false, { ...katana, body })).toBe(
      body === "male" ? "counter" : undefined,
    );
  }
  const short = wield("axe").spriteAppearance!;
  expect(
    bladeGuardMode(equipped(spare("dagger")), "axe", false, short),
  ).toBeUndefined();
  expect(
    bladeGuardMode(equipped(spare("hachiwara")), "axe", false, short),
  ).toBeUndefined();
  expect(
    bladeGuardMode(equipped(mirror), "fan", false, wield("fan").spriteAppearance),
  ).toBeUndefined();
  expect(
    bladeGuardMode(equipped(helmet), "sword", false, wield("sword").spriteAppearance),
  ).toBeUndefined();
});

it("keeps a drawn blade through a fitted counter-jab and the next strike in a duel", () => {
  const { guard, wield } = bladeDuel();
  const jab = { ...guard, spriteAction: { ...cue("punch"), longitude: 0 } };
  for (const profile of ["sword", "dagger", "katana", "axe"]) {
    const striker = wield(profile);
    const hurt = { ...striker, curHealth: striker.curHealth - 1 };
    const again = {
      ...hurt,
      spriteAction: { ...cue(profile === "dagger" ? "thrust" : "slash"), id: "again" },
    };
    const opening = frame(striker, guard);
    const counter = frame(hurt, jab);
    const follow = frame(again, jab);
    const live = liveFighterActions(striker, opening.usersState)!;
    expect(supportsLiveFighter(hurt, live, counter.usersState, "slash")).toBe(true);
    expect(supportsLiveFighter(again, live, follow.usersState, "slash")).toBe(true);
    const step = { ...hurt, longitude: 2, spriteAction: cue("walk") };
    const away = frame(step, jab);
    expect(
      supportsLiveFighter(step, live, away.usersState, "slash", counter.usersState),
    ).toBe(true);
    expect(
      supportsLiveFighter(step, live, away.usersState, "slash", opening.usersState),
    ).toBe(false);
    const replay = replayFighterActions([opening, counter, follow]);
    expect(replay.get(striker.userId)?.bladeTargets).toEqual(live.bladeTargets);
    expect(replay.get(jab.userId)?.sheathedGuards).toEqual(new Set([striker.userId]));
    expect(replay.get(jab.userId)?.cues).toEqual(new Set(["punch"]));
    expect(replay.get(striker.userId)?.cues.has("hurt")).toBe(profile !== "sword");
    for (const changed of [
      { ...jab, isMasked: true },
      { ...jab, longitude: 3 },
      { ...jab, spriteAppearance: striker.spriteAppearance },
      { ...jab, spriteAction: cue("shoot") },
    ]) {
      const bad = frame(hurt, changed);
      expect(supportsLiveFighter(hurt, live, bad.usersState, "slash")).toBe(false);
      expect(replayFighterActions([opening, bad]).size).toBe(0);
    }
    const crowd = frame(hurt, jab, { ...guard, userId: "third", longitude: 2 });
    expect(supportsLiveFighter(hurt, live, crowd.usersState, "slash")).toBe(false);
    expect(replayFighterActions([opening, crowd]).size).toBe(0);
  }
});

it("keeps a throwing knife holstered when the fight starts with both katanas drawn", () => {
  const { guard, wield } = bladeDuel();
  const cut = wield("katana");
  const base = cut.spriteAppearance!;
  const kit: SpriteAppearance = {
    ...base,
    body: "female",
    layers: [
      ...base.layers,
      { slot: "HAND_2", profile: "katana", mirror: true, color: "gray" },
      { slot: "THROWN", profile: "dagger", color: "black" },
    ],
  };
  const strike = { ...cut, spriteAppearance: kit };
  const open = { ...strike, spriteAction: undefined };
  const plan = liveFighterActions(open, [open, guard]);
  expect(plan?.bladeTargets?.get(guard.userId)).toBe("fitted");
  expect(plan?.cues.has("throw")).toBe(false);
  expect(
    replayFighterActions([frame(open, guard), frame(strike, guard)]).get(open.userId)
      ?.bladeTargets,
  ).toEqual(plan?.bladeTargets);
  const fork = {
    ...kit,
    layers: kit.layers.map((layer) =>
      layer.slot === "HAND_2" ? { ...layer, profile: "trident" } : layer,
    ),
  };
  expect(primaryBlade(fork, "battle")).toBe("katana");
  expect(
    primaryBlade(
      { ...fork, layers: fork.layers.filter((layer) => layer.slot !== "THROWN") },
      "battle",
    ),
  ).toBeUndefined();
  expect(primaryBlade(fork, "ambush")).toBeUndefined();
});

it("opens both grips when the whip strap and tail leave no stowed guard", () => {
  const { guard, wield } = bladeDuel();
  const knife = {
    slot: "THROWN",
    profile: "weapon-c8b41947d7",
    color: "gray",
  } as const;
  const spare = {
    slot: "HAND_2",
    profile: "katana",
    mirror: true,
    color: "gray",
  } as const;
  for (const [body, blade, tail, second] of [
    ["female", "fan", foxTailSkirt, "sickle"],
    ["male", "katana", foxTailPants, "katana"],
  ] as const) {
    const striker = wield(blade);
    const kit = striker.spriteAppearance!;
    const ready = {
      ...striker,
      spriteAction: undefined,
      spriteAppearance: {
        ...kit,
        body,
        layers: [
          ...kit.layers,
          spare,
          knife,
          { slot: "LEGS", profile: tail, color: "black" } as const,
        ],
      },
    };
    const lash = wield("whip").spriteAppearance!;
    const defender = {
      ...guard,
      spriteAppearance: {
        ...lash,
        body: "male" as const,
        layers: [
          ...lash.layers,
          { ...spare, profile: second },
          second === "sickle"
            ? ({ slot: "CHEST", profile: "hooded-cloak", color: "black" } as const)
            : knife,
        ],
      },
    };
    for (const [actor, target] of [
      [ready, defender],
      [defender, ready],
    ] as const) {
      const plan = liveFighterActions(actor, [actor, target]);
      expect(plan?.bladeTargets?.get(target.userId)).toBe("fitted");
      expect(plan?.cues.has("spellcast")).toBe(true);
      expect(plan?.cues.has("die")).toBe(true);
    }
    const strike = { ...ready, spriteAction: cue("slash") };
    expect(liveFighterActions(strike, [strike, defender])).toBeUndefined();
    expect(
      liveFighterActions(
        strike,
        [strike, defender],
        [ready, defender],
        (id) => id === defender.userId,
      )?.bladeTargets?.get(defender.userId),
    ).toBe("fitted");
    const plain = {
      ...ready,
      spriteAppearance: {
        ...ready.spriteAppearance,
        layers: ready.spriteAppearance.layers.filter((layer) => layer.profile !== tail),
      },
    };
    expect(liveFighterActions(plain, [plain, defender])?.bladeTargets).toBeUndefined();
  }
});

it("draws before the first turn in a split skirt and keeps the second knife stowed with shorts", () => {
  const { guard, wield } = bladeDuel();
  const cut = wield("katana");
  const spare = {
    slot: "HAND_2",
    profile: "katana",
    mirror: true,
    color: "black",
  } as const;
  const base = cut.spriteAppearance!;
  const outfit: SpriteAppearance = {
    ...base,
    body: "female",
    layers: [
      ...base.layers,
      spare,
      { slot: "LEGS", profile: foxTailSkirt, color: "black" },
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" },
    ],
  };
  const open = { ...cut, spriteAppearance: outfit, spriteAction: undefined };
  expect(liveFighterActions(open, [open, guard])?.bladeTargets?.get(guard.userId)).toBe(
    "fitted",
  );
  const carrier = {
    ...open,
    spriteAppearance: {
      ...outfit,
      layers: [
        ...outfit.layers,
        { slot: "CHEST", profile: "leather", color: "black" } as const,
      ],
    },
  };
  const ready = liveFighterActions(carrier, [carrier, guard])!;
  expect(ready.bladeTargets).toBeUndefined();
  expect(ready.cues.has("throw")).toBe(true);
  const slash = { ...carrier, spriteAction: cue("slash") };
  const jab = { ...carrier, spriteAction: cue("punch") };
  const plan = replayFighterActions([
    frame(carrier, guard),
    frame(slash, guard),
    frame(jab, guard),
  ]).get(carrier.userId);
  expect(plan?.stowed?.plan.cues.has("punch")).toBe(true);
  const one = wield("dagger").spriteAppearance!;
  const pair: SpriteAppearance = {
    ...one,
    body: "female",
    layers: [...one.layers, { ...spare, profile: "dagger" }],
  };
  expect(primaryBlade(pair, "battle")).toBeUndefined();
  const knives: SpriteAppearance = {
    ...pair,
    layers: [...pair.layers, { slot: "CHEST", profile: foxTailShorts, color: "green" }],
  };
  expect(primaryBlade(knives, "battle")).toBe("dagger");
  expect(primaryBlade(knives, "ambush")).toBeUndefined();
  expect(outsideCut(knives, { ...guard.spriteAppearance!, body: "female" })).toEqual({
    seconds: 82 / 120,
    distance: 1.064,
    lateral: 0.12,
    recoveryPower: 2.4,
  });
});

for (const profile of ["sickle", "fan", "spear", "paired-daggers"] as const)
  it(`keeps a ${profile} in the main hand through a cut and a free-handed reply`, () => {
    const { guard, wield } = bladeDuel();
    const cut = wield(profile);
    const spare = {
      slot: "HAND_2",
      profile: "sword",
      color: "gray",
      mirror: true,
    } as const;
    const base = cut.spriteAppearance!;
    for (const body of ["male", "female"] as const) {
      const second =
        profile === "paired-daggers" && body === "female"
          ? { ...spare, profile: "fan" }
          : spare;
      const appearance = { ...base, body, layers: [...base.layers, second] };
      if (profile === "spear" && body === "female") {
        expect(primaryBlade(appearance, "battle")).toBeUndefined();
        expect(primaryBlade({ ...base, body }, "battle")).toBe("spear");
        const mounted = {
          ...base,
          body,
          layers: [...base.layers, { ...spare, profile: "paired-daggers" }],
        };
        const actor = { ...cut, spriteAppearance: mounted };
        expect(
          liveFighterActions(actor, [actor, guard])?.bladeTargets?.get(guard.userId),
        ).toBe("fitted");
        expect(
          replayFighterActions([frame(actor, guard)])
            .get(actor.userId)
            ?.bladeTargets?.get(guard.userId),
        ).toBe("fitted");
        continue;
      }
      const actor = { ...cut, spriteAppearance: appearance };
      const plan = liveFighterActions(actor, [actor, guard])!;
      expect(primaryBlade(appearance, "ambush")).toBeUndefined();
      expect(plan.bladeTargets?.get(guard.userId)).toBe("fitted");
      expect(plan.cues).toEqual(new Set(["slash", "hurt", "die", "spellcast"]));
      expect(supportsBladeDuel(appearance, wield("sword").spriteAppearance!)).toBe(
        second.profile === "sword",
      );
      const opening = frame(actor, guard);
      const reply = { ...guard, spriteAction: { ...cue("punch"), longitude: 0 } };
      expect(
        replayFighterActions([opening, frame(actor, reply)]).get(actor.userId)
          ?.bladeTargets,
      ).toEqual(plan.bladeTargets);
      for (const animation of ["thrust", "block", "spellcast"] as const) {
        const follow = { ...actor, spriteAction: cue(animation) };
        expect(supportsLiveFighter(follow, plan, [follow, guard])).toBe(
          animation === "spellcast",
        );
        const replay = replayFighterActions([opening, frame(follow, guard)]).get(
          actor.userId,
        );
        expect(!!replay).toBe(animation !== "thrust");
        if (animation === "block")
          expect(replay?.stowed?.plan.cues.has("block")).toBe(true);
      }
    }
    if (profile === "paired-daggers") {
      const spear = { ...spare, profile: "spear" };
      expect(
        primaryBlade(
          { ...base, body: "male", layers: [...base.layers, spear] },
          "battle",
        ),
      ).toBe("paired-daggers");
      for (const profile of ["axe", "bow", "katana"]) {
        const armed = {
          ...guard,
          spriteAppearance: {
            ...guard.spriteAppearance!,
            layers: [...guard.spriteAppearance!.layers, { ...spare, profile }],
          },
        };
        expect(replayFighterActions([frame(cut, armed)]).has(cut.userId)).toBe(
          profile !== "axe",
        );
      }
    }
    if (profile === "fan") {
      const skirt = { slot: "LEGS", profile: "skirt", color: "red" } as const;
      const layered = { ...base, layers: [...base.layers, skirt] };
      expect(primaryBlade({ ...layered, body: "female" }, "battle")).toBe("fan");
      expect(primaryBlade({ ...layered, body: "male" }, "battle")).toBe("fan");
      expect(
        primaryBlade(
          {
            ...base,
            body: "male",
            layers: [...base.layers, { ...spare, profile: "spear" }],
          },
          "battle",
        ),
      ).toBe("fan");
    }
    // A turned fan and a raised spear clear the high scabbard.
    expect(
      primaryBlade(
        {
          ...base,
          body: "female",
          layers: [...base.layers, { ...spare, profile: "katana" }],
        },
        "battle",
      ),
    ).toBe(profile === "fan" || profile === "spear" ? profile : undefined);
  });

it("keeps both draws through a cut and its reply with a different grip", () => {
  const { guard, wield } = bladeDuel();
  for (const profile of ["sickle", "fan", "spear", "paired-daggers"]) {
    const grip = { ...wield(profile).spriteAppearance!, body: "male" as const };
    for (const blade of ["sword", "katana", "axe", "dagger"]) {
      const replyLook = wield(blade).spriteAppearance!;
      for (const [first, second] of [
        [grip, replyLook],
        [replyLook, grip],
      ] as const) {
        const actor = { ...wield(profile), spriteAppearance: first };
        const target = { ...guard, spriteAppearance: second };
        const reply = {
          ...target,
          spriteAction: { ...cue("slash"), id: "return", longitude: 0 },
        };
        const opening = frame(actor, target);
        const counter = frame({ ...actor, curHealth: actor.curHealth - 1 }, reply);
        const plan = liveFighterActions(actor, opening.usersState)!;
        expect(plan?.bladeTargets?.get(target.userId)).toBe("fitted");
        const replay = replayFighterActions([opening, counter]);
        expect(replay.get(actor.userId)?.bladeTargets).toEqual(plan.bladeTargets);
        expect(replay.get(target.userId)?.bladeTargets?.get(actor.userId)).toBe(
          "fitted",
        );
      }
      const mirror = {
        slot: "ITEM_1",
        profile: "weapon-f08fab6aa1",
        color: "silver",
      } as const;
      const raised = { ...replyLook, layers: [...replyLook.layers, mirror] };
      expect(supportsBladeDuel(grip, raised)).toBe(profile !== "fan");
      if (blade !== "sword" && blade !== "katana") continue;
      for (const spare of ["sword", "bow", "axe", "katana"]) {
        const strapped: SpriteAppearance = {
          ...replyLook,
          body: "male",
          layers: [
            ...replyLook.layers,
            { slot: "HAND_2", profile: spare, mirror: true, color: "gray" },
          ],
        };
        expect(supportsBladeDuel(grip, strapped)).toBe(
          !(blade === "katana" && spare === "axe"),
        );
      }
    }
  }
});

it("keeps the forward knife and shoulder strap out of the opposing cut", () => {
  const { wield } = bladeDuel();
  const grip = (profile: string) => ({
    ...wield(profile).spriteAppearance!,
    body: "male" as const,
  });
  const knives = grip("paired-daggers");
  for (const profile of ["paired-daggers", "sickle"]) {
    expect(supportsBladeDuel(knives, grip(profile))).toBe(false);
    expect(supportsBladeDuel(grip(profile), knives)).toBe(false);
    expect(bladeGuardMode(grip(profile), "paired-daggers")).toBeUndefined();
  }
  const fan = grip("fan");
  const spare = {
    slot: "HAND_2",
    profile: "sword",
    mirror: true,
    color: "gray",
  } as const;
  const strapped = { ...fan, layers: [...fan.layers, spare] };
  expect(supportsBladeDuel(strapped, grip("axe"))).toBe(true);
  expect(supportsBladeDuel({ ...strapped, body: "female" }, grip("axe"))).toBe(false);
  const helmet = { slot: "HEAD", profile: "helmet-horned", color: "gray" } as const;
  const wearer = grip("dagger");
  const high = { ...wearer, layers: [...wearer.layers, helmet] };
  expect(supportsBladeDuel(fan, high)).toBe(true);
  expect(supportsBladeDuel(grip("sickle"), high)).toBe(true);
  expect(supportsBladeDuel(knives, high)).toBe(true);
  expect(supportsBladeDuel(grip("axe"), high)).toBe(true);
  expect(supportsBladeDuel(high, grip("axe"))).toBe(true);
  expect(supportsBladeDuel(grip("axe"), { ...high, body: "female" })).toBe(false);
  expect(supportsBladeDuel(grip("katana"), high)).toBe(false);
  for (const profile of ["sword", "dagger", "spear"])
    expect(supportsBladeDuel(grip(profile), high)).toBe(true);
});

it("keeps the mirror and spare axe clear through a cut and its reply", () => {
  const { guard, wield } = bladeDuel();
  const sword = wield("sword").spriteAppearance!;
  const mirror = {
    slot: "ITEM_1",
    profile: "weapon-f08fab6aa1",
    color: "silver",
  } as const;
  const axe = { slot: "HAND_2", profile: "axe", mirror: true, color: "gray" } as const;
  for (const profile of ["fan", "sickle", "sword", "katana"] as const) {
    const first = wield(profile);
    const grip = { ...first.spriteAppearance!, body: "male" as const };
    const low = profile === "fan" || profile === "sickle";
    const target = {
      ...sword,
      body: "male" as const,
      layers: [...sword.layers, low ? mirror : axe],
    };
    const actor = { ...first, spriteAppearance: grip };
    const defender = { ...guard, spriteAppearance: target };
    const reply = {
      ...defender,
      spriteAction: { ...cue("slash"), id: "return", longitude: 0 },
    };
    expect(outsideCut(grip, target)?.lateral).toBeGreaterThan(0);
    expect(supportsBladeDuel(target, grip)).toBe(true);
    expect(supportsBladeDuel({ ...grip, body: "female" }, target)).toBe(false);
    const opening = [actor, defender];
    const live = liveFighterActions(actor, opening);
    expect(live?.bladeTargets?.get(defender.userId)).toBe("fitted");
    expect(liveFighterActions(first, [first, defender])?.bladeTargets).toBeUndefined();
    const passive = replayFighterActions([frame(actor, defender)]);
    expect(passive.get(actor.userId)?.bladeTargets).toEqual(live?.bladeTargets);
    expect(passive.get(defender.userId)?.cues.size).toBe(0);
    const replay = replayFighterActions([
      frame(actor, defender),
      frame({ ...actor, curHealth: actor.curHealth - 1 }, reply),
    ]);
    expect(replay.get(actor.userId)?.bladeTargets?.get(defender.userId)).toBe("fitted");
    expect(replay.get(defender.userId)?.bladeTargets?.get(actor.userId)).toBe("fitted");
    if (low) {
      expect(bladeGuardMode(target, profile)).toBeUndefined();
      const long = { ...grip, layers: [...grip.layers, { ...axe, profile: "katana" }] };
      expect(supportsBladeDuel(long, target)).toBe(true);
      expect(outsideCut(target, long)?.lateral).toBeGreaterThan(
        outsideCut({ ...target, layers: sword.layers }, long)!.lateral,
      );
      const lower = { ...target, body: "female" as const };
      expect(supportsBladeDuel(grip, lower)).toBe(profile === "sickle");
      expect(supportsBladeDuel(long, lower)).toBe(false);
    }
  }
});

it("keeps broad spares on the open shoulder through both draws", () => {
  const { guard, wield } = bladeDuel();
  const base = wield("katana").spriteAppearance!;
  for (const spare of ["fan", "club"]) {
    const strap = {
      slot: "HAND_2",
      profile: spare,
      mirror: true,
      color: "gray",
    } as const;
    const target = { ...base, body: "male" as const, layers: [...base.layers, strap] };
    const defender = { ...guard, spriteAppearance: target };
    for (const grip of ["sword", "katana"]) {
      const first = wield(grip);
      const actor = {
        ...first,
        spriteAppearance: { ...first.spriteAppearance!, body: "male" as const },
      };
      const ready = { ...actor, spriteAction: undefined };
      const counter = {
        ...defender,
        spriteAction: { ...cue("slash"), id: "return", longitude: 0 },
      };
      expect(outsideCut(actor.spriteAppearance, target)?.lateral).toBeGreaterThan(0);
      expect(supportsBladeDuel(actor.spriteAppearance, target)).toBe(true);
      expect(supportsBladeDuel(target, actor.spriteAppearance)).toBe(true);
      const plan = liveFighterActions(actor, [actor, defender], [ready, defender]);
      expect(plan?.sheathedGuards?.has(defender.userId)).toBe(true);
      const replay = replayFighterActions([
        frame(ready, defender),
        frame(actor, defender),
        frame(actor, counter),
      ]);
      expect(replay.get(actor.userId)?.bladeTargets?.get(defender.userId)).toBe(
        "fitted",
      );
      expect(replay.get(defender.userId)?.bladeTargets?.get(actor.userId)).toBe(
        "fitted",
      );
    }
  }
});

it("checks the fitted scarf against the known player cut", () => {
  const { wield } = bladeDuel();
  const base = wield("dagger").spriteAppearance!;
  const scarf = { slot: "ITEM_6", profile: "scarf", color: "red" } as const;
  const guard = { ...base, body: "male" as const, layers: [...base.layers, scarf] };
  const unarmed = {
    ...guard,
    layers: guard.layers.filter(({ slot }) => slot !== "HAND_1"),
  };
  expect(bladeGuardMode(guard, "sword")).toBe("stowed");
  expect(bladeGuardMode(unarmed, "sword")).toBeUndefined();
  expect(bladeGuardMode(guard, "sword", true)).toBeUndefined();
  const cut = wield("sword").spriteAppearance!;
  expect(bladeGuardMode(unarmed, "sword", false, cut)).toBe("counter");
  expect(supportsBladeDuel(cut, guard)).toBe(true);
  const hood = { slot: "HEAD", profile: "hood-horned", color: "red" } as const;
  expect(
    supportsBladeDuel({ ...cut, body: "male", layers: [...cut.layers, hood] }, guard),
  ).toBe(false);
  expect(supportsBladeDuel(cut, { ...guard, layers: [...guard.layers, hood] })).toBe(
    false,
  );
});

it("keeps a short thrust inside the fringe without crowding a drawn counter", () => {
  const { wield, guard } = bladeDuel();
  const attacker = { ...wield("dagger").spriteAppearance!, body: "female" as const };
  const lower = { ...guard.spriteAppearance!, body: "female" as const };
  expect(outsideCut(attacker, lower)).toEqual({
    seconds: 82 / 120,
    distance: 1.034,
    lateral: 0.025,
  });
  expect(outsideCut(attacker, attacker)?.lateral).toBe(0.12);
  expect(outsideCut(attacker, { ...lower, body: "male" })).toBeUndefined();
});

it("follows a dipping unarmed guard with the taller fighter's knife", () => {
  const { wield, guard } = bladeDuel();
  const knife = { ...wield("dagger").spriteAppearance!, body: "male" as const };
  const lower = guard.spriteAppearance!;
  const cut = outsideCut(knife, lower);
  if (!cut || typeof cut.distance === "number") throw new Error("Missing guard cycle");
  expect(cut.seconds).toBe(82 / 120);
  expect(sampleGuardSpacing(cut.distance, 0)).toBeCloseTo(1.191, 3);
  expect(sampleGuardSpacing(cut.distance, 0.42)).toBeCloseTo(1.149, 3);
  const fringe: SpriteAppearance = {
    ...lower,
    layers: [...lower.layers, { slot: "hair", profile: "hair-short", color: "black" }],
  };
  expect(outsideCut(knife, fringe)).toEqual(cut);
  expect(outsideCut(knife, wield("dagger").spriteAppearance!)?.distance).toBe(1.12);
});

it("meets the lower guard below the fringe with or without a weapon", () => {
  const { wield, guard } = bladeDuel();
  const bare = guard.spriteAppearance!;
  for (const profile of ["sword", "katana"]) {
    const attacker = { ...wield(profile).spriteAppearance!, body: "male" as const };
    expect(outsideCut(attacker, bare)).toEqual({
      seconds: 66 / 120,
      distance: 1.26,
      lateral: 0.3,
    });
    const drawn = wield("dagger").spriteAppearance!;
    const expected = {
      seconds: 70 / 120,
      distance: profile === "sword" ? 1.23 : 1.22,
      lateral: profile === "sword" ? 0.05 : 0.1,
    };
    expect(outsideCut(attacker, drawn)).toEqual(expected);
    expect(
      outsideCut(attacker, {
        ...drawn,
        layers: [
          ...drawn.layers,
          { slot: "hair", profile: "hair-long", color: "black" },
        ],
      }),
    ).toEqual(expected);
    const free: SpriteAppearance = {
      ...bare,
      layers: [...bare.layers, { slot: "hair", profile: "hair-short", color: "black" }],
    };
    expect(outsideCut(attacker, free)).toEqual(expected);
  }
  expect(outsideCut(wield("sword").spriteAppearance!, bare)).toBeUndefined();
});

it("keeps the thrust inside the fringe and clear of the raised hood", () => {
  const { wield } = bladeDuel();
  const knife = wield("dagger").spriteAppearance!;
  const sword = wield("sword").spriteAppearance!;
  const tall = { ...sword, body: "male" as const };
  const hood = { slot: "HEAD", profile: "hood-horned", color: "red" } as const;
  const raised = { ...tall, layers: [...sword.layers, hood] };
  for (const body of ["male", "female"] as const) {
    const striker = { ...knife, body };
    expect(outsideCut(striker, tall)).toBeUndefined();
    expect(supportsBladeDuel(striker, raised)).toBe(true);
    expect(outsideCut(striker, raised)).toEqual({
      seconds: 82 / 120,
      distance: body === "male" ? 1.17 : 1.114,
      lateral: body === "male" ? 0.05 : 0.035,
    });
    expect(outsideCut(striker, sword)).toEqual({
      seconds: 82 / 120,
      distance: body === "male" ? 1.12 : 1.064,
      lateral: body === "male" ? 0.1 : 0.12,
    });
  }
  const curved = {
    slot: "HAND_2",
    profile: "katana",
    mirror: true,
    color: "gray",
  } as const;
  const strapped = { ...tall, layers: [...sword.layers, curved] };
  expect(outsideCut(sword, strapped)).toEqual({
    seconds: 0.5,
    distance: 1.162,
    lateral: 0.5,
  });
});

it("tracks the horned guard through both cuts and checks the opposing stance", () => {
  const { wield, guard } = bladeDuel();
  const helmet = { slot: "HEAD", profile: "helmet-horned", color: "gray" } as const;
  const strap = {
    slot: "HAND_2",
    profile: "katana",
    color: "gray",
    mirror: true,
  } as const;
  const base = wield("katana").spriteAppearance!;
  const high = {
    ...base,
    body: "male" as const,
    layers: [...base.layers, helmet, strap],
  };
  const defender = { ...guard, spriteAppearance: high };
  const reply = {
    ...defender,
    spriteAction: { ...cue("slash"), id: "return", longitude: 0 },
  };
  for (const profile of ["sword", "dagger", "spear", "paired-daggers"] as const) {
    const first = wield(profile);
    const grip = { ...first.spriteAppearance!, body: "male" as const };
    const actor = { ...first, spriteAppearance: grip };
    expect(supportsBladeDuel(grip, high)).toBe(true);
    expect(supportsBladeDuel(high, grip)).toBe(true);
    expect(bladeGuardMode(high, profile)).toBeUndefined();
    const stowed = {
      ...high,
      layers: [
        ...base.layers,
        helmet,
        { slot: "THROWN", profile: "shuriken", color: "black" } as const,
      ],
    };
    expect(bladeGuardMode(stowed, profile, false, grip)).toBe("stowed");
    const resting = { ...guard, spriteAppearance: stowed };
    expect(
      liveFighterActions(actor, [actor, resting])?.sheathedGuards?.has(guard.userId),
    ).toBe(true);
    const lower = { ...grip, body: "female" as const };
    const clears = profile === "sword" || profile === "dagger";
    expect(bladeGuardMode(stowed, profile, false, lower)).toBe(
      clears ? "stowed" : undefined,
    );
    expect(supportsBladeDuel(lower, high)).toBe(clears);
    if (clears) {
      expect(outsideCut(lower, high)?.lateral).toBeGreaterThan(0);
      expect(
        liveFighterActions(first, [first, defender])?.sheathedGuards?.has(guard.userId),
      ).toBe(true);
    }
    expect(supportsBladeDuel(grip, { ...high, body: "female" })).toBe(false);
    const cut = outsideCut(grip, high);
    expect(cut?.lateral).toBeGreaterThan(0);
    const followsGuard = profile === "sword" || profile === "spear";
    expect(Array.isArray(cut?.distance)).toBe(followsGuard);
    if (followsGuard) expect(cut?.approachPower).toBeGreaterThan(1.25);
    const replay = replayFighterActions([
      frame(actor, defender),
      frame({ ...actor, curHealth: actor.curHealth - 1 }, reply),
    ]);
    expect(replay.get(actor.userId)?.bladeTargets?.get(defender.userId)).toBe("fitted");
    expect(replay.get(defender.userId)?.bladeTargets?.get(actor.userId)).toBe("fitted");
  }
  const sword = wield("sword").spriteAppearance!;
  const spear = wield("spear").spriteAppearance!;
  const tall = {
    ...spear,
    body: "male" as const,
    layers: [...spear.layers, { ...strap, profile: "sword" }],
  };
  const returning = { ...base, body: "male" as const };
  expect(supportsBladeDuel(tall, returning)).toBe(true);
  expect(bladeGuardMode(tall, "katana", false, returning)).toBe("stowed");
  expect(outsideCut(returning, tall)).toEqual(
    outsideCut(returning, {
      ...sword,
      body: "male",
      layers: [...sword.layers, { ...strap, profile: "axe" }],
    }),
  );
  const curved = { ...sword, body: "male" as const, layers: [...sword.layers, strap] };
  expect(supportsBladeDuel(curved, high)).toBe(true);
  expect(bladeGuardMode(curved, "katana", false, high)).toBe("stowed");
  expect(
    bladeGuardMode(curved, "katana", false, { ...high, layers: base.layers }),
  ).toBeUndefined();
});

it("waits for the katana tip to pass the horn before closing on an armed guard", () => {
  const { wield, guard } = bladeDuel();
  const first = wield("katana");
  const grip = { ...first.spriteAppearance!, body: "male" as const };
  const attacker = { ...first, spriteAppearance: grip };
  const high = {
    ...grip,
    layers: [
      { slot: "CHEST", profile: "leather", color: "black" } as const,
      ...grip.layers,
      { slot: "HEAD", profile: "helmet-horned", color: "black" } as const,
      { slot: "HAND_2", profile: "katana", color: "gray", mirror: true } as const,
    ],
  };
  const defender = { ...guard, spriteAppearance: high };
  expect(outsideCut(grip, high)).toMatchObject({ seconds: 71 / 120, distance: 1.268 });
  expect(bladeGuardMode(high, "katana", false, grip)).toBe("stowed");
  expect(
    liveFighterActions(attacker, [attacker, defender])?.sheathedGuards?.has(
      guard.userId,
    ),
  ).toBe(true);
  const knife = {
    ...defender,
    spriteAppearance: {
      ...high,
      layers: high.layers
        .map((item) => (item.slot === "HAND_1" ? { ...item, profile: "dagger" } : item))
        .concat([
          { slot: "FACE", profile: "mask", color: "black" },
          { slot: "THROWN", profile: "weapon-c8b41947d7", color: "black" },
        ]),
    },
  };
  const ready = { ...attacker, spriteAction: undefined };
  expect(liveFighterActions(knife, [ready, knife])?.cues.has("slash")).toBe(true);
  const replay = replayFighterActions([
    frame(attacker, defender),
    frame(
      { ...attacker, curHealth: attacker.curHealth - 1 },
      {
        ...defender,
        spriteAction: { ...cue("slash"), id: "return", longitude: 0 },
      },
    ),
  ]);
  expect(replay.get(attacker.userId)?.bladeTargets?.get(guard.userId)).toBe("fitted");
  expect(replay.get(guard.userId)?.bladeTargets?.get(attacker.userId)).toBe("fitted");
  for (const layer of [
    { slot: "beard", profile: "beard-full", color: "black" },
    { slot: "HEAD", profile: "hood-horned", color: "black" },
  ] as const) {
    const blocked = { ...grip, layers: [...grip.layers, layer] };
    expect(supportsBladeDuel(blocked, high)).toBe(false);
    expect(bladeGuardMode(high, "katana", false, blocked)).toBeUndefined();
  }
});

it("checks the whip and the short spare against the height of the returning cut", () => {
  const { wield, guard } = bladeDuel();
  const base = wield("katana").spriteAppearance!;
  const helmet = { slot: "HEAD", profile: "helmet-horned", color: "gray" } as const;
  const high = { ...base, body: "male" as const, layers: [...base.layers, helmet] };
  const defender = { ...guard, spriteAppearance: high };
  const reply = {
    ...defender,
    spriteAction: { ...cue("slash"), id: "return", longitude: 0 },
  };
  const dagger = wield("dagger");
  const spare = {
    slot: "HAND_2",
    profile: "hachiwara",
    mirror: true,
    color: "gray",
  } as const;
  const strapped = {
    ...dagger,
    spriteAppearance: {
      ...dagger.spriteAppearance!,
      layers: [...dagger.spriteAppearance!.layers, spare],
    },
  };
  for (const actor of [wield("whip"), strapped]) {
    expect(supportsBladeDuel(high, actor.spriteAppearance!)).toBe(true);
    const plan = liveFighterActions(actor, [actor, defender]);
    expect(plan?.sheathedGuards?.has(defender.userId)).toBe(true);
    const replay = replayFighterActions([
      frame(actor, defender),
      frame({ ...actor, curHealth: actor.curHealth - 1 }, reply),
    ]);
    expect(replay.get(actor.userId)?.bladeTargets?.get(defender.userId)).toBe("fitted");
    expect(replay.get(defender.userId)?.bladeTargets?.get(actor.userId)).toBe("fitted");
  }
  expect(
    supportsBladeDuel({ ...high, body: "female" }, wield("whip").spriteAppearance!),
  ).toBe(false);
  expect(supportsBladeDuel(high, wield("katana").spriteAppearance!)).toBe(false);
});

it("keeps the lower guard clear of the long cut and the returning spare", () => {
  const { wield, guard } = bladeDuel();
  const base = wield("sword").spriteAppearance!;
  const strap = {
    slot: "HAND_2",
    profile: "whip",
    mirror: true,
    color: "gray",
  } as const;
  const curved = { ...strap, profile: "katana" };
  for (const [profile, spare] of [
    ["katana", "paired-daggers"],
    ["sword", "paired-daggers"],
    ["axe", "axe"],
    ["axe", "dagger"],
  ] as const) {
    const first = wield(profile);
    const grip = { ...first.spriteAppearance!, body: "male" as const };
    const lower = {
      ...base,
      body: "female" as const,
      layers: [...base.layers, { ...strap, profile: spare }],
    };
    const actor = { ...first, spriteAppearance: grip };
    const defender = { ...guard, spriteAppearance: lower };
    expect(supportsBladeDuel(grip, lower)).toBe(true);
    expect(outsideCut(grip, lower)?.lateral).toBeGreaterThan(0);
    expect(
      liveFighterActions(actor, [actor, defender])?.sheathedGuards?.has(guard.userId),
    ).toBe(true);
    if (profile === "katana") {
      expect(
        supportsBladeDuel({ ...grip, layers: [...grip.layers, curved] }, lower),
      ).toBe(false);
    }
  }
});

it("keeps a drawable weapon sheathed under a low cut past the horns", () => {
  const { guard, wield } = bladeDuel();
  const base = wield("katana").spriteAppearance!;
  const helmet = { slot: "HEAD", profile: "helmet-horned", color: "gray" } as const;
  const high = { ...base, body: "male" as const, layers: [...base.layers, helmet] };
  const defender = { ...guard, spriteAppearance: high };
  const unarmed = {
    ...high,
    layers: high.layers.filter(({ slot }) => slot !== "HAND_1"),
  };
  for (const profile of ["fan", "sickle"] as const) {
    const actor = wield(profile);
    const ready = { ...actor, spriteAction: undefined };
    const plan = liveFighterActions(actor, [actor, defender], [ready, defender]);
    expect(plan?.sheathedGuards?.has(defender.userId)).toBe(true);
    const replay = replayFighterActions([
      frame(ready, defender),
      frame(actor, defender),
    ]);
    expect(replay.get(actor.userId)?.bladeTargets?.get(defender.userId)).toBe("fitted");
    expect(replay.get(defender.userId)?.cues.size).toBe(0);
    expect(bladeGuardMode(unarmed, profile)).toBeUndefined();
    expect(bladeGuardMode(unarmed, profile, false, actor.spriteAppearance)).toBe(
      "counter",
    );
    expect(bladeGuardMode(high, profile, true)).toBeUndefined();
  }
});

it("draws the axe only for a measured slash against a fitted player", () => {
  const { guard, wield } = bladeDuel();
  const axe = wield("axe");
  const base = axe.spriteAppearance!;
  const spare = {
    slot: "HAND_2",
    profile: "sword",
    color: "gray",
    mirror: true,
  } as const;
  const equipped = (
    body: SpriteAppearance["body"],
    ...items: SpriteAppearance["layers"]
  ) => ({
    ...axe,
    spriteAppearance: { ...base, body, layers: [...base.layers, ...items] },
  });
  for (const actor of [
    equipped("male"),
    equipped("male", spare),
    equipped(
      "male",
      { ...spare, profile: "katana" },
      { slot: "ITEM_2", profile: "shield", color: "blue" },
    ),
    equipped("male", { ...spare, profile: "dagger" }),
    equipped("female", spare),
    equipped("female", {
      slot: "ITEM_6",
      profile: "weapon-f08fab6aa1",
      color: "silver",
    }),
    equipped("female", { ...spare, profile: "whip" }),
    equipped("female", { ...spare, profile: "paired-daggers" }),
    equipped(
      "male",
      spare,
      { slot: "CHEST", profile: "plate", color: "black" },
      { slot: "WAIST", profile: "skirt", color: "black" },
    ),
  ]) {
    const resting = { ...actor, spriteAction: undefined };
    expect(primaryBlade(actor.spriteAppearance, "ambush")).toBe("axe");
    const drawn = actor.spriteAppearance.layers.some(
      (part) =>
        part.slot === "HAND_2" &&
        (part.profile === "whip" || part.profile === "paired-daggers"),
    );
    expect(!!liveFighterActions(resting, [resting, guard])?.bladeTargets).toBe(drawn);
    const plan = liveFighterActions(actor, [actor, guard])!;
    expect(plan.bladeTargets?.get(guard.userId)).toBe("fitted");
    expect(plan.cues).toEqual(new Set(["slash", "hurt", "die", "spellcast"]));
    expect(
      liveFighterActions(actor, [actor, { ...guard, isAi: true }]),
    ).toBeUndefined();
    const opening = frame(actor, guard);
    for (const animation of [
      "thrust",
      "block",
      "spellcast",
      "throw",
      "punch",
    ] as const) {
      const follow = { ...actor, spriteAction: cue(animation) };
      expect(supportsLiveFighter(follow, plan, [follow, guard])).toBe(
        animation === "spellcast",
      );
      const replay = replayFighterActions([opening, frame(follow, guard)]).get(
        actor.userId,
      );
      expect(!!replay).toBe(
        animation === "spellcast" ||
          (!drawn && (animation === "block" || animation === "punch")),
      );
      if (replay && animation !== "spellcast")
        expect(replay.stowed?.plan.cues.has(animation)).toBe(true);
    }
  }
  for (const actor of [
    equipped("male", { slot: "ITEM_2", profile: "shield", color: "blue" }),
    equipped("male", spare, { slot: "WAIST", profile: "skirt", color: "black" }),
    equipped("female", { ...spare, profile: "dagger" }),
    equipped("female", spare, { slot: "WAIST", profile: "skirt", color: "black" }),
    equipped("male", { ...spare, mirror: false }),
  ]) {
    expect(liveFighterActions(actor, [actor, guard])).toBeUndefined();
    expect(replayFighterActions([frame(actor, guard)]).has(actor.userId)).toBe(false);
  }
});

it("requires a single sheathed weapon and a fitted defender for blade contact", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  for (const profile of ["sword", "dagger"]) {
    const spare = { slot: "HAND_2", profile, mirror: true, color: "gray" } as const;
    const main = { slot: "HAND_1", profile, color: "gray" } as const;
    const equipped = (...items: SpriteAppearance["layers"]) => ({
      ...guard,
      spriteAppearance: { ...base, layers: [...base.layers, ...items] },
    });
    const attacker = wield(profile);
    const duel = (defender: ReturnedUserState) =>
      replayFighterActions([frame(attacker, defender)]);
    for (const target of [equipped(main), equipped(spare)]) {
      const offHand = target.spriteAppearance.layers.includes(spare);
      const plan = duel(target);
      expect(plan.get(attacker.userId)?.bladeTargets?.get(target.userId)).toBe(
        "fitted",
      );
      expect(plan.get(target.userId)?.cues.size).toBe(0);
      expect(supportsLiveGuards([target], attacker.direction)).toBe(false);
      const sheaths = new Set<string>();
      expect(supportsLiveGuards([target], attacker.direction, sheaths)).toBe(true);
      expect(sheaths.has(target.userId)).toBe(true);
      const jab = replayFighterActions([
        frame({ ...attacker, spriteAction: cue("punch") }, target),
      ]);
      expect(jab.has(attacker.userId)).toBe(true);
      expect(jab.get(attacker.userId)?.sheathedGuards).toEqual(sheaths);
      expect(jab.get(target.userId)?.cues.size).toBe(0);
      const changed = replayFighterActions([
        frame({ ...attacker, spriteAction: cue("punch") }, target),
        frame(
          { ...attacker, spriteAction: undefined },
          equipped(offHand ? main : spare),
        ),
      ]);
      expect(changed.has(attacker.userId)).toBe(false);
      const carry = liveFighterActions(target, [target, attacker]);
      expect(carry?.cues.has("die")).toBe(true);
      expect(carry?.bladeTargets).toBeUndefined();
      if (carry) {
        expect(
          supportsLiveFighter({ ...target, spriteAction: cue("spellcast") }, carry, [
            attacker,
          ]),
        ).toBe(true);
        expect(
          supportsLiveFighter({ ...target, spriteAction: cue("slash") }, carry, [
            attacker,
          ]),
        ).toBe(false);
      }
    }
    const counter = {
      ...equipped(main),
      spriteAction: { ...cue("slash"), longitude: 0 },
    };
    expect(duel(counter).has(attacker.userId)).toBe(false);
    const curved = equipped({ ...main, profile: "katana" });
    expect(duel(curved).get(curved.userId)?.bladeTargets?.get(attacker.userId)).toBe(
      "fitted",
    );
    for (const invalid of [
      equipped({ ...spare, mirror: false }),
      equipped({ ...main, mirror: true }),
      equipped(main, spare),
      equipped(main, main),
      equipped(spare, spare),
      equipped({ ...spare, profile: "club" }),
    ])
      expect(duel(invalid).has(attacker.userId)).toBe(false);
  }
});

it.each([
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-8Zb-tCyDv56qXWMtYR52O-main-863a4993bae9.webp",
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-76agufMNnRmDMqFvfCNhC-main-f66abae157c0.webp",
])("uses the fitted stance for measured cuts against %s", (avatar) => {
  const { guard, wield } = bladeDuel();
  const foe = { ...guard, isAi: true, avatar, spriteAppearance: undefined };
  for (const weapon of ["sword", "katana", "axe", "dagger", "fan"]) {
    const strike = wield(weapon);
    const opening = frame({ ...strike, spriteAction: undefined }, foe);
    const battle = frame(strike, foe);
    const live = liveFighterActions(strike, battle.usersState);
    const replay = replayFighterActions([opening, battle]);
    const expected = weapon === "dagger" || weapon === "fan" ? undefined : "fitted";
    expect(live?.bladeTargets?.get(foe.userId)).toBe(expected);
    expect(replay.get(strike.userId)?.bladeTargets?.get(foe.userId)).toBe(expected);
    expect(replay.has(foe.userId)).toBe(true);
  }
});

it("recognizes a field dagger on a thrust counter after the player attacks", () => {
  const { guard, wield } = bladeDuel();
  const strike = wield("sword");
  const player = { ...strike, spriteAction: undefined };
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-7oiYCe2ls73QiFhQVRnEf-main-fe5b2d202b62.webp";
  const enemy = {
    ...guard,
    avatar,
    isAi: true,
    isOriginal: true,
    spriteAppearance: {
      ...resolveNpcOutfit({ avatar })!.appearance,
      npcOutfit: true as const,
    },
  };
  const thrust = { ...enemy, spriteAction: { ...cue("thrust"), longitude: 0 } };
  const before = [strike, enemy];
  const reply = [strike, thrust];
  const plan = liveFighterActions(player, [player, enemy])!;
  expect(
    supportsLiveFighter(
      strike,
      plan,
      reply,
      strike.spriteAction?.id,
      before,
      () => true,
    ),
  ).toBe(true);
  expect(
    supportsLiveFighter(
      thrust,
      liveFighterActions(enemy, [player, enemy])!,
      reply,
      undefined,
      before,
      () => true,
    ),
  ).toBe(true);
  const replay = replayFighterActions([
    frame(player, enemy),
    frame(...before),
    frame(...reply),
  ]);
  expect(replay.get(enemy.userId)?.cues.has("thrust")).toBe(true);
  expect(replay.get(player.userId)?.bladeTargets?.get(enemy.userId)).toBe("fitted");
});

it("keeps both weapons drawn for a captured field duel in either attack order", () => {
  const { guard, wield } = bladeDuel();
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp";
  const enemy = {
    ...guard,
    avatar,
    isAi: true,
    isOriginal: true,
    spriteAppearance: {
      ...resolveNpcOutfit({ avatar })!.appearance,
      npcOutfit: true as const,
    },
  };
  const counter = {
    ...enemy,
    spriteAction: { ...cue("slash"), id: "reply", longitude: 0 },
  };
  for (const weapon of ["sword", "dagger", "katana"]) {
    const strike = wield(weapon);
    const player = { ...strike, spriteAction: undefined };
    const open = frame(player, enemy);
    const clash = frame(strike, counter);
    const entrants = open.usersState;
    for (const [actor, target] of [
      [player, enemy],
      [enemy, player],
    ] as const) {
      const plan = liveFighterActions(actor, entrants)!;
      expect(plan?.bladeTargets?.get(target.userId)).toBe("fitted");
      expect(plan?.cues.has("slash")).toBe(true);
      expect(
        supportsLiveGuards(entrants, actor.direction, new Set(plan.sheathedGuards)),
      ).toBe(true);
      for (const first of [frame(strike, enemy), frame(player, counter)]) {
        const prior = first.usersState.find((u) => u.userId === actor.userId)!;
        const next = actor.isAi ? counter : strike;
        expect(
          supportsLiveFighter(prior, plan, first.usersState, undefined, entrants),
        ).toBe(true);
        expect(
          supportsLiveFighter(
            next,
            plan,
            clash.usersState,
            prior.spriteAction?.id,
            first.usersState,
            () => true,
          ),
        ).toBe(true);
        const replay = replayFighterActions([open, first, clash]);
        expect(replay.get(actor.userId)?.bladeTargets?.get(target.userId)).toBe(
          "fitted",
        );
      }
    }
    const fall = replayFighterActions([
      open,
      frame(strike, { ...enemy, curHealth: 0 }),
    ]);
    expect(fall.get(enemy.userId)?.cues).toEqual(new Set(["slash", "hurt", "die"]));
    expect(fall.get(player.userId)?.bladeTargets?.get(enemy.userId)).toBe("fitted");
    expect(replayFighterActions([open, clash]).size).toBe(0);
    for (const changed of [
      { isMasked: true },
      { isSummon: true },
      { risesAgain: true },
      { longitude: 2 },
      { spriteAppearance: undefined },
    ]) {
      const other = { ...enemy, ...changed };
      expect(
        replayFighterActions([open, frame(strike, other)]).has(player.userId),
      ).toBe(false);
    }
  }
});

it("uses the encounter stance only for exact measured blade and outfit pairs", () => {
  const { guard, wield } = bladeDuel();
  const sword = wield("sword");
  const dagger = wield("dagger");
  const soldier = {
    ...guard,
    isAi: true,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-YjFWldMKZ3HrNYLJRYOBH-main-aa597564d23e.webp",
    spriteAppearance: undefined,
  };
  const warden = {
    ...soldier,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp",
  };
  const outfit = resolveNpcOutfit(warden)!.appearance;
  const reach = (
    actor: ReturnedUserState,
    target: ReturnedUserState,
    opening = target,
  ) => {
    const plan = replayFighterActions([
      frame({ ...actor, spriteAction: undefined }, opening),
      frame(actor, target),
    ]);
    expect(plan.has(target.userId)).toBe(false);
    return plan.get(actor.userId)?.bladeTargets?.get(target.userId);
  };
  const curator = {
    ...soldier,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1zEgkU9zAeIyOpxu1GPto-main-27c9c15a089a.webp",
  };
  for (const [armed, target, distance] of [
    [sword, soldier, 1.05],
    [dagger, curator, 1.1],
  ] as const) {
    const opening = { ...armed, spriteAction: undefined };
    const users = [opening, target];
    expect(liveFighterActions(target, users)).toBeUndefined();
    expect(liveFighterActions(opening, users)?.bladeTargets?.get(target.userId)).toBe(
      distance,
    );
    expect(reach(armed, target)).toBe(distance);
    expect(replayFighterActions([frame(opening, target)]).has(target.userId)).toBe(
      false,
    );
  }
  for (const body of ["male", "female"] as const) {
    const outfit = sword.spriteAppearance!;
    const armed = {
      ...sword,
      spriteAppearance: {
        ...outfit,
        body,
        layers: [
          ...outfit.layers,
          { slot: "ITEM_1", profile: "shield", color: "blue" } as const,
          { slot: "HEAD", profile: "crown", color: "gold" } as const,
        ],
      },
    };
    const plan = liveFighterActions(armed, [armed, soldier]);
    expect(plan?.bladeTargets?.has(soldier.userId)).toBe(true);
    expect(plan?.cues.has("die")).toBe(true);
    const replay = replayFighterActions([
      frame(armed, soldier),
      frame({ ...armed, curHealth: 0 }, soldier),
    ]);
    expect(replay.get(armed.userId)?.bladeTargets?.has(soldier.userId)).toBe(true);
  }
  const bearded = {
    ...sword,
    spriteAppearance: {
      ...sword.spriteAppearance!,
      body: "male" as const,
      layers: [
        ...sword.spriteAppearance!.layers,
        { slot: "hair", profile: "hair-long", color: "black" } as const,
        { slot: "beard", profile: "beard-full", color: "black" } as const,
      ],
    },
  };
  const raised = liveFighterActions(bearded, [bearded, soldier])!;
  expect(raised.bladeTargets?.has(soldier.userId)).toBe(true);
  expect(raised.cues.has("block")).toBe(true);
  for (const [actor, enemy, distance] of [
    [sword, soldier, 1.05],
    [dagger, warden, 1.09],
  ] as const) {
    const opening = { ...actor, spriteAction: undefined };
    const plan = liveFighterActions(opening, [opening, enemy])!;
    expect(plan.bladeTargets?.get(enemy.userId)).toBe(distance);
    expect(plan.cues.has("die")).toBe(true);
    expect(plan.cues.has("hurt")).toBe(true);
    expect(supportsLiveFighter(actor, plan, [actor, enemy])).toBe(true);
    const moved = { ...enemy, longitude: 2 };
    expect(supportsLiveFighter(actor, plan, [moved], actor.spriteAction?.id)).toBe(
      true,
    );
    expect(supportsLiveFighter(actor, plan, [moved], "earlier")).toBe(false);
    const fallen = { ...enemy, curHealth: 0 };
    expect(supportsLiveFighter(actor, plan, [fallen], "earlier")).toBe(true);
    expect(liveFighterActions(opening, [fallen])).toBeUndefined();
    const reconnect = liveFighterActions(opening, [
      enemy,
      { ...fallen, userId: "fallen" },
    ]);
    expect(reconnect?.bladeTargets?.size).toBe(1);
    for (const action of ["block", "thrust", "punch", "spellcast", "throw"] as const) {
      const expected =
        action === "spellcast" ||
        (actor === sword ? action === "block" : action === "thrust");
      expect(
        supportsLiveFighter({ ...actor, spriteAction: cue(action) }, plan, [enemy]),
      ).toBe(expected);
    }
    const arrived = { ...enemy, userId: "arrival", longitude: 2 };
    expect(supportsLiveFighter(actor, plan, [enemy, arrived])).toBe(false);
    expect(
      supportsLiveFighter({ ...actor, curHealth: 0 }, plan, [enemy, arrived]),
    ).toBe(true);
    expect(
      supportsLiveFighter(actor, plan, [
        enemy,
        { ...arrived, direction: actor.direction },
      ]),
    ).toBe(true);
    for (const target of [
      { ...enemy, isSummon: true },
      { ...enemy, risesAgain: true },
      { ...enemy, longitude: 2 },
      { ...enemy, isMasked: true },
      { ...enemy, spriteAppearance: guard.spriteAppearance },
      guard,
    ]) {
      expect(liveFighterActions(actor, [target])).toBeUndefined();
      expect(supportsLiveFighter(actor, plan, [target])).toBe(false);
    }
  }
  const defeated = { ...warden, curHealth: 0 };
  expect(reach(dagger, defeated, warden)).toBe(1.09);
  expect(reach(dagger, { ...defeated, leftBattle: true }, warden)).toBe(1.09);
  expect(reach(dagger, defeated)).toBeUndefined();
  const live = { ...soldier, userId: "other" };
  const start = { ...dagger, spriteAction: undefined };
  const deadFirst = [frame(start, defeated, live), frame(dagger, defeated, live)];
  expect(replayFighterActions(deadFirst).has(dagger.userId)).toBe(false);
  const moved = { ...warden, longitude: 2 };
  for (const [before, after] of [
    [moved, warden],
    [warden, moved],
  ] as const) {
    expect(
      replayFighterActions([
        frame(start, before, { ...live, longitude: after.longitude }),
        frame(dagger, after, { ...live, longitude: before.longitude }),
      ]).has(dagger.userId),
    ).toBe(false);
  }
  expect(reach(dagger, warden)).toBe(1.09);
  expect(
    reach(
      { ...dagger, spriteAppearance: { ...dagger.spriteAppearance!, body: "male" } },
      warden,
    ),
  ).toBe(1.15);
  expect(reach(sword, warden)).toBeUndefined();
  // This guard's crest is the only point the slash would reach.
  expect(
    reach(sword, {
      ...soldier,
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-6soBZac1Wtx0Rj5A6RChu-main-89462e9d0206.webp",
    }),
  ).toBeUndefined();
  expect(reach(dagger, soldier)).toBeUndefined();
  expect(reach(dagger, warden, soldier)).toBeUndefined();
  const dyed = {
    ...outfit,
    layers: outfit.layers.map((layer) => ({ ...layer, color: "black" as const })),
  };
  expect(reach(dagger, { ...warden, spriteAppearance: dyed }, warden)).toBe(1.09);
  for (const change of [
    { isSummon: true },
    { isMasked: true },
    { hidden: true },
    { risesAgain: true },
    { isOriginal: false },
    { avatar: null, spriteAppearance: outfit },
    { spriteAppearance: { ...outfit, layers: outfit.layers.slice(1) } },
    {
      spriteAppearance: {
        ...outfit,
        layers: outfit.layers.map((layer) =>
          layer.slot === "HAND_1" ? { ...layer, mirror: true } : layer,
        ),
      },
    },
  ] satisfies Partial<ReturnedUserState>[])
    expect(reach(dagger, { ...warden, ...change })).toBeUndefined();
});

it("prepares dagger recoil even when healing cancels the damage in the same frame", () => {
  const { guard, wield } = bladeDuel();
  const dagger = wield("dagger");
  const userId = dagger.userId;
  const start = frame({ ...dagger, spriteAction: undefined }, guard);
  const frames = [start, frame(dagger, guard)];
  const result = (amounts: number[]) =>
    replayFighterActions(frames, [
      { replay: { format: 2, kind: "start", state: start } },
      {
        replay: {
          format: 2,
          kind: "step",
          previousVersion: start.version,
          hits: amounts.map((amount) => ({ userId, amount })),
        },
      },
    ]).get(userId)?.cues;
  expect(result([-12, 12])).toEqual(new Set(["slash", "hurt"]));
  expect(result([-0.1, 12])).toEqual(new Set(["slash"]));
});

it("retains the sword grip through replay blocks with long hair and a beard", () => {
  const { guard, wield } = bladeDuel();
  const actor = wield("sword");
  const look = actor.spriteAppearance!;
  const permits = (
    hair: string,
    beard: string,
    next: "slash" | "block",
    masked = false,
  ) => {
    const equipped = {
      ...actor,
      spriteAppearance: {
        ...look,
        body: "male" as const,
        layers: [
          ...look.layers,
          { slot: "hair", profile: hair, color: "black" } as const,
          { slot: "beard", profile: beard, color: "black" } as const,
          ...(masked
            ? [{ slot: "HEAD", profile: "mask", color: "black" } as const]
            : []),
        ],
      },
    };
    return replayFighterActions([
      frame(equipped, guard),
      frame({ ...equipped, spriteAction: cue(next) }, guard),
    ]).has(actor.userId);
  };
  for (const beard of ["beard-full", "beard-long"]) {
    expect(permits("hair-long", beard, "block")).toBe(true);
    expect(permits("hair-long", beard, "slash")).toBe(true);
    expect(permits("hair-short", beard, "block")).toBe(true);
    expect(permits("hair-long", beard, "block", true)).toBe(true);
  }
  expect(permits("hair-long", "beard-short", "block")).toBe(true);
});

it("keeps the primary grip and a mirrored spare throughout a replay", () => {
  const { guard, wield } = bladeDuel();
  const plan = (primary: string, spare: string, mirror = true) => {
    const actor = wield(primary);
    const look = actor.spriteAppearance!;
    const equipped = {
      ...actor,
      spriteAppearance: {
        ...look,
        body: "male" as const,
        layers: [
          ...look.layers,
          { slot: "HAND_2", profile: spare, color: "black", mirror } as const,
        ],
      },
    };
    return replayFighterActions([
      frame(equipped, guard),
      frame({ ...equipped, curHealth: 0 }, guard),
    ]).get(actor.userId);
  };
  expect(plan("sword", "dagger")?.cues.has("die")).toBe(true);
  expect(plan("dagger", "sword")?.cues.has("hurt")).toBe(true);
  expect(plan("sword", "sword")?.bladeTargets?.get(guard.userId)).toBe("fitted");
  expect(plan("sword", "sword", false)).toBeUndefined();
  expect(plan("sword", "katana")?.cues.has("die")).toBe(true);
  expect(plan("dagger", "dagger")).toBeUndefined();
});

it("keeps a spare on its strap when the main sword draws in battle", () => {
  const { guard, wield } = bladeDuel();
  const sword = wield("sword"),
    axe = wield("axe").spriteAppearance!;
  for (const body of ["male", "female"] as const) {
    for (const profile of [
      "axe",
      "katana",
      "paired-daggers",
      "bow",
      "sickle",
      "whip",
    ]) {
      const base = sword.spriteAppearance!;
      const outfit = {
        ...base,
        body,
        layers: [
          ...base.layers,
          { slot: "HAND_2", profile, mirror: true, color: "gray" },
        ],
      };
      const actor = { ...sword, spriteAppearance: outfit };
      const eligible =
        body === "male" ||
        profile === "axe" ||
        profile === "katana" ||
        profile === "bow" ||
        profile === "whip" ||
        profile === "paired-daggers";
      const plan = liveFighterActions(actor, [actor, guard]);
      expect(plan?.bladeTargets?.has(guard.userId) ?? false).toBe(eligible);
      expect(primaryBlade(outfit, "ambush")).toBe(eligible ? "sword" : undefined);
      expect(supportsBladeDuel(outfit, axe)).toBe(
        body === "male" || profile === "paired-daggers",
      );
      if (plan) {
        expect(supportsLiveFighter(actor, plan, [actor, guard])).toBe(true);
        expect(plan.cues.has("block")).toBe(true);
      }
    }
  }
});

it("keeps shoulder spares and the high crown clear when both players draw", () => {
  const { wield } = bladeDuel();
  const opening = wield("katana").spriteAppearance!;
  const reply = wield("sword").spriteAppearance!;
  for (const profile of ["whip", "sickle", "paired-daggers", "katana", "bow"]) {
    const outfit: SpriteAppearance = {
      ...reply,
      body: "male",
      layers: [
        ...reply.layers,
        { slot: "HEAD", profile: "crown", color: "gold" },
        { slot: "HAND_2", profile, mirror: true, color: "gray" },
      ],
    };
    expect(primaryBlade(outfit, "battle")).toBe("sword");
    expect(primaryBlade(outfit, "ambush")).toBe("sword");
    expect(supportsBladeDuel(opening, outfit)).toBe(true);
    expect(supportsBladeDuel(outfit, opening)).toBe(true);
    expect(supportsBladeDuel(opening, { ...outfit, body: "female" })).toBe(false);
  }
});

it.each([
  ["female", "katana", "bow"],
  ["female", "katana", "katana"],
  ["male", "katana", "club"],
  ["male", "axe", "whip"],
  ["male", "dagger", "bow"],
  ["female", "dagger", "hachiwara"],
] as const)("checks the %s %s draw with a spare %s", (body, primary, profile) => {
  const { guard, wield } = bladeDuel();
  const fighter = wield(primary);
  const base = fighter.spriteAppearance!;
  const outfit: SpriteAppearance = {
    ...base,
    body,
    layers: [...base.layers, { slot: "HAND_2", profile, mirror: true, color: "gray" }],
  };
  const attacker = { ...fighter, spriteAppearance: outfit };
  expect(
    liveFighterActions(attacker, [attacker, guard])?.bladeTargets?.has(guard.userId),
  ).toBe(true);
  expect(primaryBlade(outfit, "ambush")).toBe(primary);
  expect(
    primaryBlade(
      { ...outfit, layers: [...outfit.layers, { ...outfit.layers.at(-1)! }] },
      "battle",
    ),
  ).toBeUndefined();
});

it("keeps both forearm guards below a high cut through a jab reply", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  for (const profile of ["weapon-f08fab6aa1", "shield"]) {
    const guardPlate = { slot: "ITEM_1", profile, color: "silver" } as const;
    const target = {
      ...guard,
      spriteAppearance: { ...base, layers: [...base.layers, guardPlate] },
    };
    const reply = { ...target, spriteAction: { ...cue("punch"), longitude: 0 } };
    for (const weapon of ["sword", "dagger", "katana", "axe"]) {
      const first = wield(weapon);
      const live = liveFighterActions(first, [first, target]);
      expect(live?.bladeTargets?.get(target.userId)).toBe("fitted");
      const replay = replayFighterActions([frame(first, target), frame(first, reply)]);
      expect(replay.get(first.userId)?.bladeTargets).toEqual(live?.bladeTargets);
      expect(replay.get(target.userId)?.cues.has("punch")).toBe(true);
    }
    const hook = wield("sickle");
    expect(liveFighterActions(hook, [hook, target])?.bladeTargets).toBeUndefined();
    expect(replayFighterActions([frame(hook, target)]).size).toBe(0);
  }
});

it("supports the forearm mirror through sword blocks and both blade falls", () => {
  const { guard, wield } = bladeDuel();
  for (const body of ["male", "female"] as const) {
    for (const profile of ["sword", "dagger"]) {
      const actor = wield(profile);
      const look = actor.spriteAppearance!;
      const equipped = {
        ...actor,
        spriteAppearance: {
          ...look,
          body,
          layers: [
            ...look.layers,
            { slot: "ITEM_1", profile: "weapon-f08fab6aa1", color: "silver" } as const,
          ],
        },
      };
      const plan = (change: Partial<ReturnedUserState>) =>
        replayFighterActions([
          frame(equipped, guard),
          frame({ ...equipped, ...change }, guard),
        ]).has(equipped.userId);
      expect(plan({ curHealth: equipped.curHealth - 1 })).toBe(true);
      expect(plan({ curHealth: 0 })).toBe(true);
      expect(plan({ spriteAction: cue("block") })).toBe(true);
    }
  }
});

it.each(["dagger", "weapon-c8b41947d7"] as const)(
  "spends the last %s on a cast between cuts without changing the blade grip",
  (profile) => {
    const { guard, wield } = bladeDuel();
    const cut = wield(profile === "dagger" ? "katana" : "sword");
    const empty: SpriteAppearance = {
      ...cut.spriteAppearance!,
      layers: [
        ...cut.spriteAppearance!.layers,
        ...(profile === "dagger"
          ? [{ slot: "HAND_2", profile: "trident", mirror: true, color: "silver" }]
          : []),
      ],
    };
    const loaded: SpriteAppearance = {
      ...empty,
      layers: [...empty.layers, { slot: "THROWN", profile, color: "gray" }],
    };
    const attack = { ...cut, spriteAppearance: loaded };
    const cast = { ...cut, spriteAppearance: empty, spriteAction: cue("spellcast") };
    const next = {
      ...cut,
      spriteAppearance: empty,
      spriteAction: { ...cue("slash"), id: "again" },
    };
    const first = frame(attack, guard);
    const plan = liveFighterActions(attack, first.usersState);
    expect(plan?.star?.appearance).toBe(loaded);
    expect(keepsStarLoadout(cast, true, false, "slash", plan?.star)).toBe(true);
    expect(keepsStarLoadout(next, true, false, "slash", plan?.star)).toBe(false);
    const frames = [first, frame(cast, guard), frame(next, guard)];
    const replay = replayFighterActions(frames).get(cut.userId);
    expect(replay?.star).toEqual(plan?.star);
    expect(replay?.bladeTargets?.get(guard.userId)).toBe("fitted");
    expect(replay?.cues.has("throw")).toBe(false);
    expect(replayFighterActions([...frames, first]).has(cut.userId)).toBe(false);
  },
);

it("tracks the held and stowed grip across a block, a spent throw and a replay seek", () => {
  const { guard, wield } = bladeDuel();
  const base = wield("axe");
  const kit = base.spriteAppearance!;
  const opening = {
    ...base,
    spriteAction: undefined,
    spriteAppearance: {
      ...kit,
      layers: [
        ...kit.layers,
        { slot: "THROWN", profile: "shuriken", color: "gray" } as const,
      ],
    },
  };
  const attack = { ...opening, spriteAction: cue("slash") };
  const block = { ...opening, spriteAction: cue("block") };
  const empty = { ...base, spriteAction: cue("throw") };
  const idle = { ...base, spriteAction: undefined };
  const returnCut = { ...base, spriteAction: { ...cue("slash"), id: "again" } };
  const second = { ...base, spriteAction: { ...cue("throw"), id: "empty" } };
  const actors = [opening, attack, block, empty, idle, returnCut];
  const frames = actors.map((actor, version) => ({ ...frame(actor, guard), version }));
  const replay = replayFighterActions(frames).get(base.userId)!;
  expect(replay.bladeTargets?.get(guard.userId)).toBe("fitted");
  expect(replay.cues.has("throw")).toBe(false);
  expect(replayGrip(replay, returnCut, 5)).toBe(replay);
  expect(replayGrip(replay, idle, 4).bladeTargets).toBeUndefined();
  expect(replayGrip(replay, empty, 3).cues.has("throw")).toBe(true);
  expect(replayGrip(replay, block, 2).cues.has("block")).toBe(true);
  // The windup uses the previous version and the incoming cue.
  expect(replayGrip(replay, attack, 0)).toBe(replay);
  expect(replayGrip(replay, opening, 0).bladeTargets).toBeUndefined();
  expect(replayFighterActions([...frames, frame(second, guard)]).has(base.userId)).toBe(
    false,
  );
  const ready = liveFighterActions(opening, [opening, guard])!;
  const drawn = liveGripChange(attack, ready, [attack, guard])!;
  expect(drawn.bladeTargets?.get(guard.userId)).toBe("fitted");
  expect(drawn.star).toBe(ready.star);
  const stowed = liveGripChange(empty, drawn, [empty, guard])!;
  expect(stowed.cues.has("throw")).toBe(true);
  expect(stowed.bladeTargets).toBeUndefined();
  const next = liveGripChange(returnCut, stowed, [returnCut, guard])!;
  expect(next.bladeTargets?.get(guard.userId)).toBe("fitted");
  expect(next.star?.spent).toBe(ready.star?.spent);
});

it("plans a drawn main-hand blade with its fitted guard through repeated cues and seeks", () => {
  const { guard, wield } = bladeDuel();
  const sword = wield("sword");
  const dagger = wield("dagger");
  for (const actor of [
    sword,
    wield("katana"),
    wield("axe"),
    dagger,
    wield("dagger", "thrust"),
  ]) {
    const start = frame({ ...actor, spriteAction: undefined }, guard);
    const strike = frame(actor, guard);
    const plan = replayFighterActions([start, strike, strike]);
    expect(plan.get(actor.userId)?.cues).toEqual(
      new Set([actor.spriteAction!.animation]),
    );
    expect(plan.get(guard.userId)?.cues.size).toBe(0);
    expect(liveFighterActions(actor)).toBeUndefined();
    const fallen = frame({ ...actor, curHealth: 0 }, guard);
    const terminal = replayFighterActions([start, strike, fallen, fallen]);
    expect(terminal.get(actor.userId)?.cues).toEqual(
      new Set<SpriteAction["animation"]>([
        actor.spriteAction!.animation,
        "die",
        ...(actor === sword ? [] : ["hurt" as const]),
      ]),
    );
    expect(terminal.get(actor.userId)?.bladeTargets?.get(guard.userId)).toBe("fitted");
    expect(replayFighterActions([start, strike, fallen, start]).has(actor.userId)).toBe(
      false,
    );
    const withAction = (animation: "spellcast" | "punch") =>
      replayFighterActions([
        start,
        strike,
        frame({ ...actor, spriteAction: cue(animation) }, guard),
      ]);
    expect(withAction("spellcast").get(actor.userId)?.cues.has("spellcast")).toBe(true);
    const mixed = withAction("punch").get(actor.userId)!;
    expect(mixed.stowed?.plan.cues.has("punch")).toBe(true);
    expect(mixed.cues.has("punch")).toBe(false);
    for (const target of [
      { ...guard, longitude: 3 },
      { ...guard, isMasked: true },
      { ...guard, spriteAppearance: appearance },
      sword,
    ])
      expect(replayFighterActions([frame(actor, target)]).has(actor.userId)).toBe(
        false,
      );
    expect(replayFighterActions([strike, frame(actor)]).size).toBe(0);
  }
  for (const unsupported of [
    wield("sword", "thrust"),
    wield("katana", "thrust"),
    wield("axe", "thrust"),
  ])
    expect(replayFighterActions([frame(unsupported, guard)]).size).toBe(0);
  const followUp = (actor: ReturnedUserState, change: Partial<ReturnedUserState>) =>
    replayFighterActions([
      frame(actor, guard),
      frame({ ...actor, ...change }, guard),
    ]).has(actor.userId);
  expect(followUp(sword, { spriteAction: cue("block") })).toBe(true);
  expect(followUp(sword, { curHealth: sword.curHealth - 1 })).toBe(true);
  expect(followUp(dagger, { spriteAction: cue("block") })).toBe(true);
  expect(
    replayFighterActions([
      frame(dagger, guard),
      frame({ ...dagger, curHealth: dagger.curHealth - 1 }, guard),
    ]).get(dagger.userId)?.cues,
  ).toEqual(new Set(["slash", "hurt"]));
});

it("keeps the equipped fighter through a cast under horns or loose hair", () => {
  const { wield, guard } = bladeDuel();
  for (const [profile, layer] of [
    ["katana", { slot: "HEAD", profile: "helmet-horned", color: "black" }],
    ["dagger", { slot: "hair", profile: "hair-cowlick", color: "black" }],
  ] as const) {
    const equipped = wield(profile);
    const look = equipped.spriteAppearance!;
    const actor = {
      ...equipped,
      spriteAppearance: {
        ...look,
        body: "male" as const,
        layers: [...look.layers, layer],
      },
    };
    const plan = liveFighterActions(actor, [actor, guard]);
    expect(plan?.cues.has("slash")).toBe(true);
    expect(plan?.cues.has("spellcast")).toBe(true);
    const cast = { ...actor, spriteAction: cue("spellcast") };
    expect(supportsLiveFighter(cast, plan!, [cast, guard])).toBe(true);
    const replay = replayFighterActions([
      frame(actor, guard),
      frame(cast, guard),
      frame(actor, guard),
    ]);
    expect(replay.get(actor.userId)?.cues).toEqual(new Set(["slash", "spellcast"]));
  }
});

it("pairs drawn blades for a two-player replay through the final blow", () => {
  const { wield, guard } = bladeDuel();
  const a = wield("sword");
  const b = {
    ...guard,
    spriteAppearance: { ...a.spriteAppearance!, body: "male" as const },
  };
  const reply = { ...cue("slash"), id: "reply", longitude: 0 };
  const opening = { ...a, spriteAction: undefined };
  const exchange = (target: ReturnedUserState) => [
    frame(opening, target),
    frame(a, target),
    frame({ ...a, curHealth: 0 }, { ...target, spriteAction: reply }),
  ];
  const frames = exchange(b);
  const plan = replayFighterActions(frames);
  expect(plan.get(a.userId)?.cues).toEqual(new Set(["slash", "die"]));
  expect(plan.get(b.userId)?.cues).toEqual(new Set(["slash"]));
  for (const [actor, target] of [
    [a, b],
    [b, a],
  ] as const) {
    expect(plan.get(actor.userId)?.bladeTargets?.get(target.userId)).toBe("fitted");
    expect(plan.get(actor.userId)?.sheathedGuards).toEqual(new Set([target.userId]));
  }
  for (const profile of ["dagger", "katana", "axe"]) {
    const opponent = { ...b, spriteAppearance: wield(profile).spriteAppearance };
    const pair = replayFighterActions(exchange(opponent));
    expect(pair.get(b.userId)?.bladeTargets?.get(a.userId)).toBe("fitted");
    expect(pair.get(a.userId)?.bladeTargets?.get(b.userId)).toBe("fitted");
  }
  const offhand = {
    ...b,
    spriteAppearance: {
      ...b.spriteAppearance,
      layers: [
        ...b.spriteAppearance.layers,
        { slot: "HAND_2", profile: "dagger", mirror: true, color: "gray" },
      ],
    },
  };
  expect(replayFighterActions(exchange(offhand)).size).toBe(2);
  // A passive guard needs both weapons on its straps until the counter.
  expect(replayFighterActions([frame(a, offhand)]).size).toBe(2);
  const protectedGuard = (layer: SpriteAppearance["layers"][number]) => ({
    ...b,
    spriteAppearance: {
      ...b.spriteAppearance,
      layers: [...b.spriteAppearance.layers, layer],
    },
  });
  for (const profile of ["weapon-f08fab6aa1", "shield"]) {
    const equipped = protectedGuard({ slot: "ITEM_1", profile, color: "silver" });
    expect(replayFighterActions(exchange(equipped)).size).toBe(2);
    expect(replayFighterActions([frame(a, equipped)]).size).toBe(2);
  }
  const crowned = protectedGuard({ slot: "HEAD", profile: "crown", color: "gold" });
  expect(replayFighterActions(exchange(crowned)).size).toBe(2);
  expect(replayFighterActions([frame(a, crowned)]).size).toBe(2);
  const spare = protectedGuard({
    slot: "HAND_2",
    profile: "sword",
    mirror: true,
    color: "gray",
  });
  expect(replayFighterActions(exchange(spare)).size).toBe(2);
  const horned = protectedGuard({
    slot: "HEAD",
    profile: "helmet-horned",
    color: "silver",
  });
  expect(replayFighterActions(exchange(horned)).size).toBe(2);
  expect(replayFighterActions([frame(opening, b, caster), ...frames]).size).toBe(0);
  expect(
    replayFighterActions([frame(opening, b), frame(a, { ...b, spriteAction: reply })])
      .size,
  ).toBe(0);
  for (const defender of [offhand, spare, crowned, horned]) {
    expect(
      liveFighterActions(a, [a, defender])?.bladeTargets?.get(defender.userId),
    ).toBe("fitted");
  }
});

it("keeps a second sheath out of the low axe swing until the sword is drawn", () => {
  const { wield, guard } = bladeDuel();
  const cut = wield("axe");
  const kit = wield("katana").spriteAppearance!;
  const target = {
    ...guard,
    spriteAppearance: {
      ...kit,
      body: "female" as const,
      layers: [
        ...kit.layers,
        { slot: "HAND_2", profile: "sword", mirror: true, color: "gray" } as const,
      ],
    },
  };
  const users = [cut, target];
  expect(supportsBladeDuel(cut.spriteAppearance!, target.spriteAppearance)).toBe(true);
  expect(liveFighterActions(cut, users)).toBeUndefined();
  expect(
    liveFighterActions(
      cut,
      users,
      undefined,
      (id) => id === target.userId,
    )?.bladeTargets?.get(target.userId),
  ).toBe("fitted");
});

it("starts the katana guard with a clear shoulder unless the belt needs a free hand", () => {
  const { wield, guard } = bladeDuel();
  const starter = resolveSpriteAppearance({ gender: "Female" });
  const cut = {
    ...wield("katana"),
    spriteAppearance: {
      ...starter,
      layers: [
        ...starter.layers,
        { slot: "HAND_1", profile: "katana", color: "gray" } as const,
      ],
    },
  };
  const kit = wield("sword").spriteAppearance!;
  const ready = { ...cut, spriteAction: undefined };
  const makeGuard = (...extra: SpriteAppearance["layers"]) => ({
    ...guard,
    spriteAppearance: {
      ...kit,
      body: "male" as const,
      layers: [
        ...kit.layers,
        { slot: "HAND_2", profile: "katana", mirror: true, color: "gray" } as const,
        ...extra,
      ],
    },
  });
  const defender = makeGuard();
  expect(liveFighterActions(cut, [cut, defender])).toBeUndefined();
  expect(
    liveFighterActions(defender, [ready, defender])?.bladeTargets?.has(ready.userId),
  ).toBe(true);
  const opening = frame(ready, defender);
  const last = frame(cut, { ...defender, curHealth: 0 });
  for (const order of [
    [opening, last],
    [frame(defender, ready), frame({ ...defender, curHealth: 0 }, cut)],
  ]) {
    const replay = replayFighterActions(order);
    expect(replay.get(defender.userId)?.bladeTargets?.get(cut.userId)).toBe("fitted");
    expect(replay.get(defender.userId)?.cues.has("die")).toBe(true);
    expect(replay.get(cut.userId)?.bladeTargets?.get(defender.userId)).toBe("fitted");
  }
  const thrower = makeGuard({ slot: "THROWN", profile: "shuriken", color: "gray" });
  const plan = liveFighterActions(thrower, [ready, thrower]);
  expect(plan?.star?.appearance).toEqual(thrower.spriteAppearance);
  expect(plan?.bladeTargets).toBeUndefined();
});

it("opens with a fitted grip when the collar or spare cannot share the guard", () => {
  const { wield, guard } = bladeDuel();
  for (const [body, blade, gear] of [
    ["female", "sword", [{ slot: "ITEM_1", profile: "scarf", color: "gray" }]],
    [
      "male",
      "spear",
      [{ slot: "HAND_2", profile: "fan", color: "gray", mirror: true }],
    ],
    [
      "male",
      "katana",
      [
        { slot: "HEAD", profile: "hood-horned", color: "gray" },
        { slot: "KEYSTONE", profile: "crown", color: "gold" },
      ],
    ],
  ] as const) {
    const actor = wield(blade);
    const look = actor.spriteAppearance!;
    const ready = {
      ...actor,
      spriteAction: undefined,
      spriteAppearance: { ...look, body, layers: [...look.layers, ...gear] },
    };
    const plan = liveFighterActions(ready, [ready, guard]);
    expect(plan?.bladeTargets?.get(guard.userId)).toBe("fitted");
    expect(
      liveFighterActions(ready, [ready, guard, caster])?.bladeTargets,
    ).toBeUndefined();
  }
});

it("keeps low cuts clear of a strapped spare and the forward forearm", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  const spare = {
    slot: "HAND_2",
    profile: "sword",
    color: "gray",
    mirror: true,
  } as const;
  const equipped = (...items: SpriteAppearance["layers"]) => ({
    ...guard,
    spriteAppearance: { ...base, layers: [...base.layers, ...items] },
  });
  const reply = equipped(spare);
  for (const blade of ["sickle", "fan"]) {
    const cut = wield(blade);
    const opening = frame(cut, reply);
    const jab = frame(cut, {
      ...reply,
      spriteAction: { ...cue("punch"), longitude: 0 },
    });
    expect(
      liveFighterActions(cut, opening.usersState)?.bladeTargets?.get(reply.userId),
    ).toBe("fitted");
    expect(replayFighterActions([opening, jab]).size).toBe(2);
    for (const blocked of [
      equipped({ ...spare, mirror: false }),
      equipped({ ...spare, profile: "spear" }),
      equipped(spare, { slot: "ITEM_1", profile: "weapon-f08fab6aa1", color: "gray" }),
    ]) {
      expect(liveFighterActions(cut, [cut, blocked])).toBeUndefined();
      expect(replayFighterActions([frame(cut, blocked)]).has(cut.userId)).toBe(false);
    }
  }
});

it("starts a duel with the spear in hand if the bow occupies its strap", () => {
  const { guard, wield } = bladeDuel();
  const armed = wield("spear");
  const fighter = {
    ...armed,
    spriteAppearance: {
      ...armed.spriteAppearance!,
      body: "male" as const,
      layers: [
        ...armed.spriteAppearance!.layers,
        { slot: "HAND_2", profile: "bow", mirror: true, color: "gray" } as const,
      ],
    },
  };
  const ready = { ...fighter, spriteAction: undefined };
  const counter = { ...guard, spriteAction: { ...cue("punch"), longitude: 0 } };
  const opening = frame(ready, guard);
  const strike = frame(fighter, guard);
  const reply = frame(fighter, counter);
  const live = liveFighterActions(ready, opening.usersState);
  expect(live?.bladeTargets?.get(guard.userId)).toBe("fitted");
  expect(supportsLiveGuards(opening.usersState, guard.direction, new Set())).toBe(true);
  expect(
    supportsLiveGuards(
      [...opening.usersState, { ...guard, userId: "ally" }],
      guard.direction,
      new Set(),
    ),
  ).toBe(false);
  if (!live) throw new Error("Missing drawn spear");
  expect(supportsLiveFighter(fighter, live, strike.usersState)).toBe(true);
  expect(
    supportsLiveFighter(
      fighter,
      live,
      reply.usersState,
      fighter.spriteAction!.id,
      strike.usersState,
    ),
  ).toBe(true);
  const replay = replayFighterActions([opening, strike, reply]);
  expect(replay.size).toBe(2);
  expect(replay.get(fighter.userId)?.bladeTargets).toEqual(live.bladeTargets);
  expect(replayFighterActions([opening, frame(ready, counter)]).has(guard.userId)).toBe(
    false,
  );
});

it("keeps a bow sheathed for a jab only while its wearer uses fitted motions", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  for (const slot of ["HAND_1", "HAND_2"] as const) {
    const bow = {
      slot,
      profile: "bow",
      color: "brown",
      mirror: slot === "HAND_2",
    } as const;
    const wearer = {
      ...guard,
      spriteAppearance: { ...base, layers: [...base.layers, bow] },
    };
    const plan = liveFighterActions(wearer);
    if (!plan) throw new Error("Missing stowed bow plan");
    expect(plan.cues.has("punch")).toBe(true);
    expect(plan.cues.has("die")).toBe(true);
    expect(supportsLiveFighter({ ...wearer, spriteAction: cue("shoot") }, plan)).toBe(
      false,
    );
    const sheaths = new Set<string>();
    expect(supportsLiveGuards([wearer], "left")).toBe(false);
    expect(supportsLiveGuards([wearer], "left", sheaths)).toBe(true);
    expect(sheaths.has(guard.userId)).toBe(true);
    const attacker = wield("sword");
    const cut = frame(attacker, wearer);
    const counter = frame(attacker, {
      ...wearer,
      spriteAction: { ...cue("punch"), longitude: 0 },
    });
    const target = wearer.spriteAppearance;
    expect(outsideCut(attacker.spriteAppearance!, target)).toBeDefined();
    expect(
      liveFighterActions(attacker, cut.usersState)?.bladeTargets?.get(guard.userId),
    ).toBe("fitted");
    expect(replayFighterActions([cut, counter]).size).toBe(2);
    const hit = frame({ ...attacker, spriteAction: cue("punch") }, wearer);
    expect(replayFighterActions([hit]).get(attacker.userId)?.sheathedGuards).toEqual(
      sheaths,
    );
    const shooting = frame(
      { ...attacker, spriteAction: undefined },
      { ...wearer, spriteAction: cue("shoot") },
    );
    for (const opening of [cut, hit]) {
      const archers = replayFighterActions([opening, shooting]);
      expect(archers.has(attacker.userId)).toBe(true);
      expect(archers.get(wearer.userId)?.cues.has("shoot")).toBe(true);
    }
    const archer = { ...wearer, spriteAction: cue("shoot") };
    const shot = liveGripChange(archer, plan, shooting.usersState)!;
    expect(shot.cues.has("shoot")).toBe(true);
    expect(shot.cues.has("punch")).toBe(false);
    expect(supportsLiveFighter(archer, shot, shooting.usersState)).toBe(true);
    const jab = { ...wearer, spriteAction: { ...cue("punch"), longitude: 0 } };
    expect(liveGripChange(jab, shot, [jab, attacker])?.cues.has("punch")).toBe(true);
    const replay = replayFighterActions([counter, shooting]).get(wearer.userId)!;
    expect(replayGrip(replay, archer, 0).cues.has("shoot")).toBe(true);
    expect(replayGrip(replay, jab, 0).cues.has("punch")).toBe(true);
    const wrongHand = {
      ...archer,
      spriteAppearance: {
        ...base,
        layers: [...base.layers, { ...bow, mirror: !bow.mirror }],
      },
    };
    expect(liveGripChange(wrongHand, plan, [wrongHand, attacker])).toBeUndefined();
    expect(replayFighterActions([frame(wrongHand, attacker)]).has(wearer.userId)).toBe(
      false,
    );
  }
});

it("keeps a drawn dagger clear of the lead fist through jabs and blocks", () => {
  const { guard, wield } = bladeDuel();
  const knife = wield("dagger");
  const look = knife.spriteAppearance!;
  const ready = {
    ...knife,
    spriteAction: undefined,
    spriteAppearance: {
      ...look,
      layers: [
        ...look.layers,
        { slot: "hair", profile: "hairstyle-1cfcf00a94", color: "black" },
        { slot: "HAND_2", profile: "armarmour", mirror: true, color: "black" },
        { slot: "HEAD", profile: "headband", color: "black" },
      ],
    },
  };
  const attack = { ...ready, spriteAction: cue("slash") };
  const punch = { ...ready, spriteAction: cue("punch") };
  const block = { ...ready, spriteAction: { ...cue("block"), longitude: 0 } };
  const opening = liveFighterActions(ready, [ready, guard])!;
  expect(opening.armedGuard).toBe(true);
  for (const action of [attack, punch, block]) {
    expect(liveGripChange(action, opening, [action, guard])).toBeUndefined();
    expect(nextLiveFighter(action, opening, [action, guard])).toBe(opening);
  }
  for (const turns of [
    [ready, punch, block],
    [ready, attack, punch, block],
  ]) {
    const plan = replayFighterActions(turns.map((turn) => frame(turn, guard))).get(
      ready.userId,
    )!;
    expect(plan.armedGuard).toBe(true);
    expect(plan.cues.has("slash")).toBe(true);
    expect(plan.stowed).toBeUndefined();
  }
  const armed = { ...guard, spriteAppearance: wield("sword").spriteAppearance };
  expect(nextLiveFighter(punch, opening, [punch, armed])).toBeUndefined();
});

it("tracks the sword, offhand bow and free hands through windup and idle seeks", () => {
  const { guard, wield } = bladeDuel();
  const armed = wield("sword");
  const look = armed.spriteAppearance!;
  const ready = {
    ...armed,
    spriteAction: undefined,
    spriteAppearance: {
      ...look,
      body: "male" as const,
      layers: [
        ...look.layers,
        { slot: "HAND_2", profile: "bow", mirror: true, color: "brown" },
      ],
    },
  };
  const attack = { ...ready, spriteAction: cue("slash") };
  const shot = { ...ready, spriteAction: cue("shoot") };
  const jab = { ...ready, spriteAction: cue("punch") };
  const counter = { ...attack, spriteAction: { ...cue("slash"), id: "counter" } };
  const states = [ready, attack, shot, ready, counter, jab];
  const frames = states.map((user, version) => ({ ...frame(user, guard), version }));
  const loaded = liveFighterActions(attack, [attack, guard])!;
  const bow = liveGripChange(shot, loaded, [shot, guard])!;
  expect(bow.cues.has("shoot")).toBe(true);
  expect(bow.bladeTargets).toBeUndefined();
  expect(
    liveGripChange(counter, bow, [counter, guard])?.bladeTargets?.get(guard.userId),
  ).toBe("fitted");
  expect(
    liveGripChange(shot, loaded, [shot, guard, { ...guard, userId: "second" }]),
  ).toBeUndefined();
  const replay = replayFighterActions(frames).get(ready.userId)!;
  expect(replayGrip(replay, ready, 0).cues.has("punch")).toBe(true);
  expect(replayGrip(replay, attack, 0).cues.has("slash")).toBe(true);
  expect(replayGrip(replay, shot, 1).cues.has("shoot")).toBe(true);
  expect(replayGrip(replay, ready, 3).cues.has("shoot")).toBe(true);
  expect(replayGrip(replay, counter, 3).cues.has("slash")).toBe(true);
  expect(replayGrip(replay, jab, 4).cues.has("punch")).toBe(true);
});

it.each(["Female", "Male"] as const)(
  "sheathes the %s hook between bow shots and redraws it against an unarmed player",
  (gender) => {
    const { guard, wield } = bladeDuel();
    const base = resolveSpriteAppearance({ gender });
    const male = base.body === "male";
    const layer = (slot: string, profile: string) => ({
      slot,
      profile,
      color: "black",
    });
    const ready = {
      ...wield("hachiwara"),
      spriteAction: undefined,
      spriteAppearance: {
        ...base,
        layers: [
          ...base.layers.map((item) =>
            item.slot === "head"
              ? { ...item, profile: male ? "head-elderly" : "head-sharp" }
              : item,
          ),
          ...(male ? [] : [layer("tattoo", "tattoo")]),
          layer("CHEST", "shirt"),
          layer("FEET", "boots"),
          layer("HAND_1", "hachiwara"),
          { ...layer("HAND_2", "bow"), mirror: true },
          layer("HEAD", "headband"),
          ...(male ? [layer("ITEM_1", "scarf")] : []),
          layer("LEGS", "pants"),
          layer("THROWN", "weapon-c8b41947d7"),
          layer("WAIST", "belt"),
        ],
      },
    };
    const attack = { ...ready, spriteAction: cue("slash") };
    const shot = { ...ready, spriteAction: cue("shoot") };
    const jab = { ...ready, spriteAction: cue("punch") };
    const again = { ...ready, spriteAction: { ...cue("shoot"), id: "again" } };
    const finish = { ...ready, spriteAction: { ...cue("slash"), id: "finish" } };
    const states = [ready, attack, shot, jab, again, finish];
    for (const body of ["Male", "Female"] as const) {
      const rival = {
        ...guard,
        spriteAppearance: resolveSpriteAppearance({ gender: body }),
      };
      const loaded = liveFighterActions(attack, [attack, rival])!;
      expect(loaded.bladeTargets?.get(rival.userId)).toBe("fitted");
      const fallen = { ...rival, curHealth: 0 };
      const next = { ...rival, userId: "next", longitude: 3 };
      const joined = [ready, fallen, next];
      const retained = nextLiveFighter(ready, loaded, joined, "slash", [
        attack,
        fallen,
      ]);
      expect(retained?.bladeTargets?.get(next.userId)).toBe("fitted");
      expect(
        nextLiveFighter(
          ready,
          loaded,
          [ready, fallen, { ...next, longitude: 2 }],
          "slash",
          [attack, fallen],
        ),
      ).toBeUndefined();
      expect(
        nextLiveFighter(
          ready,
          loaded,
          [
            ready,
            fallen,
            { ...next, spriteAppearance: wield("sword").spriteAppearance },
          ],
          "slash",
          [attack, fallen],
        ),
      ).toBeUndefined();
      const bow = liveGripChange(shot, loaded, [shot, rival])!;
      expect(bow.cues.has("shoot")).toBe(true);
      const free = liveGripChange(jab, bow, [jab, rival])!;
      expect(free.cues.has("punch")).toBe(true);
      const redraw = liveGripChange(again, free, [again, rival])!;
      expect(
        liveGripChange(finish, redraw, [finish, rival])?.bladeTargets?.get(
          rival.userId,
        ),
      ).toBe("fitted");
      const frames = states.map((user, version) => ({
        ...frame(user, rival),
        version,
      }));
      const replay = replayFighterActions(frames).get(ready.userId)!;
      expect(replayGrip(replay, shot, 1).cues.has("shoot")).toBe(true);
      expect(replayGrip(replay, jab, 2).cues.has("punch")).toBe(true);
      expect(replayGrip(replay, again, 3).cues.has("shoot")).toBe(true);
      expect(replayGrip(replay, finish, 4).cues.has("slash")).toBe(true);
    }
    const armed = { ...guard, spriteAppearance: wield("sword").spriteAppearance };
    expect(liveFighterActions(attack, [attack, armed])?.bladeTargets).toBeUndefined();
  },
);

it("keeps the spare strapped between a jab and a shot in both orders", () => {
  const { guard, wield } = bladeDuel();
  const target = { ...wield("sword"), spriteAction: undefined };
  const base = guard.spriteAppearance!;
  const bow = { slot: "HAND_1", profile: "bow", color: "brown" };
  for (const profile of ["sword", "axe", "dagger"]) {
    const spare = { slot: "HAND_2", profile, mirror: true, color: "gray" };
    const wearer = {
      ...guard,
      spriteAppearance: {
        ...base,
        body: "male" as const,
        layers: [...base.layers, bow, spare],
      },
    };
    const jab = { ...wearer, spriteAction: { ...cue("punch"), longitude: 0 } };
    const shot = { ...wearer, spriteAction: { ...cue("shoot"), longitude: 0 } };
    const plan = liveFighterActions(wearer, [target, wearer])!;
    const draw = liveGripChange(shot, plan, [target, shot])!;
    expect(draw.cues.has("shoot")).toBe(true);
    expect(liveGripChange(jab, draw, [target, jab])?.cues.has("punch")).toBe(true);
    for (const order of [
      [jab, shot],
      [shot, jab],
    ]) {
      const replay = replayFighterActions(
        order.map((actor) => frame(target, actor)),
      ).get(guard.userId)!;
      expect(replayGrip(replay, shot, 0).cues.has("shoot")).toBe(true);
      expect(replayGrip(replay, jab, 0).cues.has("punch")).toBe(true);
    }
  }
});

it("keeps back mounts when casting alone and supports a follow-up slash in replay", () => {
  const { guard, wield } = bladeDuel();
  for (const profile of ["axe", "whip", "fan", "paired-daggers", "sickle"]) {
    const wearer = wield(profile);
    const actor = {
      ...wearer,
      spriteAppearance: { ...wearer.spriteAppearance!, body: "male" as const },
      spriteAction: cue("spellcast"),
    };
    const plan = liveFighterActions(actor);
    if (!plan) throw new Error("Missing stowed weapon");
    expect(plan.cues.has("die")).toBe(true);
    expect(supportsLiveFighter({ ...actor, spriteAction: cue("slash") }, plan)).toBe(
      false,
    );
    const casting = frame(actor, guard);
    const hit = frame({ ...actor, curHealth: actor.curHealth - 1 }, guard);
    const down = frame({ ...actor, curHealth: 0 }, guard);
    expect(replayFighterActions([casting, hit, down]).get(actor.userId)?.cues).toEqual(
      new Set(["spellcast", "die"]),
    );
    expect(
      replayFighterActions([
        casting,
        frame({ ...actor, spriteAction: cue("slash") }, guard),
      ]).get(actor.userId)?.cues,
    ).toEqual(new Set(["slash", "spellcast"]));
  }
});

it("keeps a back-mounted pair strapped through incoming punches and cuts", () => {
  const { guard, wield } = bladeDuel();
  const base = guard.spriteAppearance!;
  const main = { slot: "HAND_1", profile: "axe", color: "gray" } as const;
  const spare = {
    slot: "HAND_2",
    profile: "sword",
    color: "gray",
    mirror: true,
  } as const;
  const target = (...items: SpriteAppearance["layers"]) => ({
    ...guard,
    spriteAppearance: {
      ...base,
      body: "male" as const,
      layers: [...base.layers, ...items],
    },
  });
  const attacker = { ...wield("sword"), spriteAction: cue("punch") };
  for (const defender of [
    target(main, spare),
    target(spare, main),
    target({ ...main, profile: "sword" }, spare),
  ]) {
    const plan = liveFighterActions(defender, [attacker, defender]);
    if (!plan) throw new Error("Missing stowed pair");
    expect(plan.cues.has("die")).toBe(true);
    expect(plan.bladeTargets).toBeUndefined();
    expect(supportsLiveFighter({ ...defender, spriteAction: cue("slash") }, plan)).toBe(
      false,
    );
    expect(supportsLiveGuards([defender], "left")).toBe(false);
    const replay = replayFighterActions([frame(attacker, defender)]);
    expect(replay.get(attacker.userId)?.sheathedGuards).toEqual(
      new Set([defender.userId]),
    );
    expect(replay.get(defender.userId)?.cues.size).toBe(0);
    expect(
      replayFighterActions([frame(wield("sword"), defender)]).get(defender.userId)?.cues
        .size,
    ).toBe(0);
  }
  for (const invalid of [
    target(main, spare, main),
    target(spare, main, spare),
    target(main, { ...spare, mirror: false }),
    target({ ...main, profile: "dagger" }, { ...spare, profile: "dagger" }),
  ])
    expect(liveFighterActions(invalid, [attacker, invalid])).toBeUndefined();
});

const lowGuards = [
  ["cindermaw-hound", "https://ui0arpl8sm.ufs.sh/f/9O50ShzZITygntGh-0_RT.png"],
  [
    "isonade",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzpFzeu2CToatIj3q1EcUVmCM7KRrQ2d4ObS0H",
  ],
  [
    "aery",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-dpp9mShY4DbLT5Ae58SCf-main-a14c4122985c.webp",
  ],
  [
    "mutated-spider",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-cljwj43ij000008ml4c2xho09-main-553094dd3b5c.webp",
  ],
  [
    "tundra-reindeer",
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJQliNhS6jhzBPya1rwfCIqOTU0cV5xgsMeo3u",
  ],
  [
    "titanboa",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Gvl__65z9lZRZtPZP_zQR-main-9ccdf820b920.webp",
  ],
  [
    "uramaru",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-PqybaYn519lgLjF8SDp3O-main-1816d18ab8f8.webp",
  ],
  [
    "sandstalker",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LIRaoHHoP0huRdr0vpsPm-main-bbad7f074162.webp",
  ],
] as const;
it.each(lowGuards)("retains the %s kick in live and replay", (profile, avatar) => {
  const target = makeBattleUser("hound", {
    isAi: true,
    isOriginal: true,
    direction: "right",
    longitude: 1,
    latitude: 0,
    avatar,
  });
  for (const gender of ["Male", "Female"] as const) {
    const kick = {
      profile,
      id: target.userId,
      sandals: true,
      ...(((profile === "isonade" || profile === "sandstalker") && gender === "Male") ||
      profile === "titanboa" ||
      profile === "uramaru"
        ? { contact: 0.6 }
        : {}),
    };
    const spriteAppearance = resolveSpriteAppearance({ gender });
    const user = makeBattleUser("hero", {
      direction: "left",
      longitude: 0,
      latitude: 0,
      spriteAppearance,
    });
    const attack = { ...user, spriteAction: cue("punch") };
    const live = liveKickPlan(user, [user, target]);
    expect(live?.kick).toEqual(kick);
    expect(supportsLiveGuards([user, target], "left")).toBe(false);
    expect(supportsLiveFighter(attack, live!, [attack, target])).toBe(true);
    const start = frame(user, target),
      hit = frame(attack, target);
    expect(
      replayFighterActions([start, hit, start, hit]).get(user.userId)?.kick,
    ).toEqual(kick);
    for (const style of [
      "Messy Hair",
      "Loose Locs",
      "Swept Back Waves",
      "Waist Length Hair",
    ]) {
      const styled = {
        ...user,
        spriteAppearance: resolveSpriteAppearance({ gender, attributes: [style] }),
      };
      const ready = frame(styled, target);
      const strike = frame({ ...styled, spriteAction: cue("punch") }, target);
      expect(liveKickPlan(styled, [styled, target])?.kick).toEqual(kick);
      expect(replayFighterActions([ready, strike]).get(styled.userId)?.kick).toEqual(
        kick,
      );
    }
    const invalid = [
      { ...target, isSummon: true },
      { ...target, risesAgain: true },
      { ...target, isAi: false },
      { ...target, longitude: 2 },
      { ...target, avatar: "unknown" },
    ];
    for (const foe of invalid) {
      expect(supportsLiveFighter(attack, live!, [attack, foe])).toBe(false);
      expect(replayFighterActions([start, frame(attack, foe)]).has(user.userId)).toBe(
        false,
      );
    }
    const change = {
      ...attack,
      spriteAppearance: {
        ...spriteAppearance,
        layers: [
          ...spriteAppearance.layers,
          { slot: "HAND_1", profile: "sword", color: "black" } as const,
        ],
      },
    };
    expect(supportsLiveFighter(change, live!, [change, target])).toBe(false);
    expect(
      liveKickPlan(user, [user, target, { ...target, userId: "second" }]),
    ).toBeUndefined();
    expect(
      liveKickPlan({ ...user, spriteAction: cue("slash") }, [user, target]),
    ).toBeUndefined();
    expect(
      replayFighterActions([frame(user, { ...target, longitude: 2 }), hit]).has(
        user.userId,
      ),
    ).toBe(false);
  }
});

it.each(["Male", "Female"] as const)(
  "uses the equipped %s shoe for a kick with a stowed blade",
  (gender) => {
    const target = makeBattleUser("hound", {
      isAi: true,
      isOriginal: true,
      direction: "right",
      longitude: 1,
      latitude: 0,
      avatar: lowGuards[0][1],
    });
    const base = resolveSpriteAppearance({ gender });
    const equip = (...extra: SpriteAppearance["layers"]) =>
      makeBattleUser("hero", {
        direction: "left",
        longitude: 0,
        latitude: 0,
        spriteAppearance: {
          ...base,
          layers: [
            ...base.layers,
            { slot: "CHEST", profile: "kitsune-armor", color: "black" },
            { slot: "HAND_1", profile: "armarmour", color: "black" },
            { slot: "WAIST", profile: "belt", color: "black" },
            ...extra,
          ],
        },
      });
    const spare = {
      slot: "HAND_2",
      profile: "katana",
      mirror: true,
      color: "silver",
    } as const;
    for (const profile of ["sandals", "boots", "footarmour"]) {
      const shoe = { slot: "FEET", profile, color: "black" } as const;
      const user = equip(spare, shoe);
      const hit = { ...user, spriteAction: cue("punch") };
      const expected = {
        id: target.userId,
        profile: "cindermaw-hound",
        sandals: profile === "sandals",
      };
      expect(liveKickPlan(user, [user, target])?.kick).toEqual(expected);
      expect(
        replayFighterActions([frame(user, target), frame(hit, target)]).get(user.userId)
          ?.kick,
      ).toEqual(expected);
    }
    for (const slot of ["LEGS", "WAIST"] as const) {
      const split = equip({ ...spare, profile: "sickle" });
      const layers = split.spriteAppearance!.layers.filter(
        (part) => part.slot !== slot,
      );
      split.spriteAppearance = {
        ...split.spriteAppearance!,
        layers: [...layers, { slot, profile: "skirt", color: "black" }],
      };
      const attack = { ...split, spriteAction: cue("punch") };
      const plan = liveKickPlan(split, [split, target]);
      expect(plan?.kick?.profile).toBe("cindermaw-hound");
      expect(
        replayFighterActions([frame(split, target), frame(attack, target)]).get(
          split.userId,
        )?.kick,
      ).toEqual(plan?.kick);
    }
    const sword = equip({ ...spare, profile: "sword" });
    const plan = liveKickPlan(sword, [sword, target]);
    expect(plan?.kick?.profile).toBe("cindermaw-hound");
    const strike = { ...sword, spriteAction: cue("punch") };
    expect(
      replayFighterActions([frame(sword, target), frame(strike, target)]).get(
        sword.userId,
      )?.kick,
    ).toEqual(plan?.kick);
    const bow = {
      ...sword,
      spriteAppearance: {
        ...sword.spriteAppearance!,
        layers: sword.spriteAppearance!.layers.map((layer) =>
          layer.slot === "HAND_1" ? { ...layer, profile: "bow" } : layer,
        ),
      },
    };
    expect(liveKickPlan(bow, [bow, target])?.kick).toEqual(plan?.kick);
    const knife = equip(spare, { slot: "THROWN", profile: "dagger", color: "silver" });
    expect(!!liveKickPlan(knife, [knife, target])).toBe(gender === "Male");
    for (const invalid of [
      equip({ ...spare, mirror: false }),
      equip(spare, spare),
      equip(spare, { slot: "FEET", profile: "tabi", color: "black" }),
    ])
      expect(liveKickPlan(invalid, [invalid, target])).toBeUndefined();
  },
);

it.each(["shuriken", "weapon-c8b41947d7"])(
  "keeps a low strike and the last %s on one fighter through release and replay",
  (profile) => {
    const target = makeBattleUser("hound", {
      isAi: true,
      isOriginal: true,
      direction: "right",
      longitude: 1,
      latitude: 0,
      avatar: "https://ui0arpl8sm.ufs.sh/f/9O50ShzZITygntGh-0_RT.png",
    });
    const base = resolveSpriteAppearance({ gender: "Male" });
    const empty: SpriteAppearance = {
      ...base,
      layers: [
        ...base.layers.filter(({ slot }) => slot !== "head" && slot !== "hair"),
        { slot: "head", profile: "head-sharp", color: "light" },
        { slot: "hair", profile: "hair-long", color: "black" },
        { slot: "scar", profile: "scar", color: "brown" },
        { slot: "tattoo", profile: "tattoo", color: "blue" },
        { slot: "glasses", profile: "glasses", color: "black" },
      ],
    };
    const armed: SpriteAppearance = {
      ...empty,
      layers: [...empty.layers, { slot: "THROWN", profile, color: "gray" }],
    };
    const user = makeBattleUser("hero", {
      direction: "left",
      longitude: 0,
      latitude: 0,
      spriteAppearance: armed,
    });
    const first = { ...user, spriteAction: cue("punch") };
    const release = { ...user, spriteAction: cue("throw"), spriteAppearance: empty };
    const next = { ...release, spriteAction: { ...cue("punch"), id: "second" } };
    const live = liveKickPlan(user, [user, target]);
    expect(live?.kick).toBeDefined();
    expect(live?.star?.appearance).toEqual(armed);
    expect(live?.cues.has("throw")).toBe(true);
    for (const state of [first, release, next])
      expect(supportsLiveFighter(state, live!, [state, target])).toBe(true);
    expect(keepsStarLoadout(release, true, false)).toBe(true);
    expect(keepsStarLoadout(next, true, true)).toBe(true);
    const frames = [user, first, release, next].map((state) => frame(state, target));
    const plan = replayFighterActions(frames).get(user.userId);
    expect(plan?.kick).toEqual(live?.kick);
    expect(plan?.star).toEqual(live?.star);
    expect(plan?.cues).toEqual(new Set(["punch", "throw"]));
    const extra = { ...release, spriteAction: { ...cue("throw"), id: "extra" } };
    expect(
      replayFighterActions([...frames, frame(extra, target)]).has(user.userId),
    ).toBe(false);
    for (const layer of [
      { slot: "CHEST", profile: "robe" },
      { slot: "THROWN", profile: "dagger" },
      { slot: "hair", profile: "hair-short" },
      { slot: "tattoo", profile: "sword" },
    ]) {
      const look = {
        ...armed,
        layers: [...armed.layers, { ...layer, color: "black" }],
      };
      const changed = { ...user, spriteAppearance: look };
      expect(liveKickPlan(changed, [changed, target])).toBeUndefined();
    }
  },
);

it.each(["whip", "saber", "flail", "trident", "club", "hachiwara"])(
  "uses the %s grip in live and replay combat",
  (profile) => {
    const { guard, wield } = bladeDuel();
    const wielder = wield(profile);
    for (const body of ["male", "female"] as const) {
      const outfit = { ...wielder.spriteAppearance!, body };
      const actor = { ...wielder, spriteAppearance: outfit };
      if (body === "female" && (profile === "trident" || profile === "club")) {
        expect(primaryBlade(outfit, "battle")).toBeUndefined();
        continue;
      }
      expect(primaryBlade(outfit, "battle")).toBe(profile);
      expect(primaryBlade(outfit, "ambush")).toBeUndefined();
      const plan = liveFighterActions(actor, [actor, guard]);
      expect(plan?.cues).toEqual(new Set(["slash", "hurt", "die", "spellcast"]));
      expect(plan?.bladeTargets?.has(guard.userId)).toBe(true);
      const ready = { ...actor, spriteAction: undefined };
      const replay = replayFighterActions([
        frame(ready, guard),
        frame(actor, { ...guard, curHealth: guard.curHealth - 1 }),
      ]);
      expect(replay.get(actor.userId)?.cues.has("slash")).toBe(true);
    }
  },
);

it("keeps a second sheath on the shoulder only for the measured hook outfit", () => {
  const carrier: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "shirt", profile: "shirt", color: "white" },
      { slot: "legs", profile: "pants", color: "black" },
      { slot: "feet", profile: "sandals", color: "black" },
      { slot: "head", profile: "head-soft", color: "light", eyes: "blue" },
      { slot: "hair", profile: "hair-long", color: "black" },
      { slot: "piercing", profile: "piercing", color: "gold" },
      { slot: "HAND_1", profile: "hachiwara", color: "gray" },
      { slot: "HAND_2", profile: "dagger", color: "gray", mirror: true },
      { slot: "THROWN", profile: "shuriken", color: "gray" },
    ],
  };
  expect(primaryBlade(carrier, "battle")).toBe("hachiwara");
  expect(primaryBlade(carrier, "ambush")).toBeUndefined();
  const { guard, wield } = bladeDuel();
  const actor = { ...wield("hachiwara"), spriteAppearance: carrier };
  const avatar =
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-main-fc89ab2aee37.webp";
  const npc = {
    ...guard,
    avatar,
    isAi: true,
    spriteAppearance: {
      ...resolveNpcOutfit({ avatar })!.appearance,
      npcOutfit: true as const,
    },
  };
  expect(liveFighterActions(actor, [actor, npc])?.bladeTargets?.get(npc.userId)).toBe(
    "fitted",
  );
  const toss = { ...actor, spriteAction: cue("throw") };
  const again = { ...actor, spriteAction: { ...cue("slash"), id: "again" } };
  for (const gender of ["Female", "Male"] as const) {
    const rival = { ...guard, spriteAppearance: resolveSpriteAppearance({ gender }) };
    const plan = liveFighterActions(actor, [actor, rival])!;
    expect(plan.bladeTargets?.get(rival.userId)).toBe("fitted");
    const free = liveGripChange(toss, plan, [toss, rival])!;
    expect(free.cues.has("throw")).toBe(true);
    expect(liveGripChange(again, free, [again, rival])?.bladeTargets).toEqual(
      plan.bladeTargets,
    );
    const replay = replayFighterActions([
      frame({ ...actor, spriteAction: undefined }, rival),
      frame(actor, rival),
      frame(toss, rival),
      frame(again, rival),
    ]).get(actor.userId)!;
    expect(replayGrip(replay, toss, 1).cues.has("throw")).toBe(true);
    expect(replayGrip(replay, again, 2).bladeTargets).toEqual(plan.bladeTargets);
  }
  const armed = { ...guard, spriteAppearance: wield("sword").spriteAppearance };
  expect(liveFighterActions(actor, [actor, armed])?.bladeTargets).toBeUndefined();
  expect(
    primaryBlade({ ...carrier, layers: carrier.layers.slice(0, -1) }, "battle"),
  ).toBeUndefined();
});

it("keeps the hook above the scarf while blocking and drawing from the belt", () => {
  const { guard, wield } = bladeDuel();
  const base = resolveSpriteAppearance({ gender: "Male" });
  const carrier: SpriteAppearance = {
    ...base,
    layers: [
      ...base.layers.map((item) =>
        item.slot === "head" ? { ...item, profile: "head-soft" } : item,
      ),
      { slot: "HAND_1", profile: "hachiwara", color: "silver" },
      { slot: "HAND_2", profile: "armarmour", mirror: true, color: "black" },
      { slot: "ITEM_1", profile: "scarf", color: "black" },
      { slot: "ITEM_4", profile: "beads", color: "purple" },
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "red" },
    ],
  };
  const look = {
    body: carrier.body,
    hair: { profile: "hair-short", color: "brown" },
    dyes: {},
    parts: ["shirt", "pants", "sandals", "armarmour", "beads", "scarf"],
    attachments: wornFittedAttachments(carrier),
  } as const;
  expect(prepareCombatOutfit(look, "combat")?.throwingGuard).toBe(true);
  const slash = { ...wield("hachiwara"), spriteAppearance: carrier };
  const block = { ...slash, spriteAction: cue("block") };
  const ready = { ...slash, spriteAction: undefined };
  const plan = liveFighterActions(ready, [ready, guard])!;
  expect(plan.bladeTargets).toBeUndefined();
  expect(plan.cues.has("block")).toBe(true);
  expect(
    liveGripChange(slash, plan, [slash, guard])?.bladeTargets?.get(guard.userId),
  ).toBe("fitted");
  const replay = replayFighterActions([
    frame(ready, guard),
    frame(slash, guard),
    frame(block, guard),
  ]).get(slash.userId)!;
  expect(replayGrip(replay, block, 1).cues.has("block")).toBe(true);
});

it("keeps the counter outside the strapped bow when the hook opens drawn", () => {
  const { guard, wield } = bladeDuel();
  const carrier: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "shirt", profile: "shirt", color: "purple" },
      { slot: "legs", profile: "pants", color: "blue" },
      { slot: "feet", profile: "sandals", color: "black" },
      { slot: "head", profile: "head-elderly", color: "light", eyes: "blue" },
      { slot: "hair", profile: "hair-short", color: "brown" },
      { slot: "CHEST", profile: "shirt", color: "black" },
      { slot: "FEET", profile: "boots", color: "black" },
      { slot: "HAND_1", profile: "hachiwara", color: "silver" },
      { slot: "HAND_2", profile: "bow", color: "brown", mirror: true },
      { slot: "HEAD", profile: "headband", color: "black" },
      { slot: "ITEM_1", profile: "scarf", color: "black" },
      { slot: "LEGS", profile: "pants", color: "gray" },
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" },
      { slot: "WAIST", profile: "belt", color: "black" },
    ],
  };
  const actor = {
    ...wield("hachiwara"),
    spriteAppearance: carrier,
    spriteAction: undefined,
  };
  const avatar =
    "https://uploadthing.b-cdn.net/f/ai-sprite-20261018-yWmaHQTYMsvqZpChkoqKz-main-f20427d3ec7c.webp";
  const npc = {
    ...guard,
    avatar,
    isAi: true,
    spriteAppearance: {
      ...resolveNpcOutfit({ avatar })!.appearance,
      npcOutfit: true as const,
    },
  };
  expect(liveFighterActions(actor, [actor, npc])?.bladeTargets?.get(npc.userId)).toBe(
    "fitted",
  );
  expect(encounterCut(npc.spriteAppearance, carrier, true, true)?.approachPower).toBe(
    8,
  );
  expect(liveFighterActions(actor, [actor, guard])?.bladeTargets).toBeUndefined();
});

it.each([
  ["hood-horned", 400],
  ["helmet-horned", -20],
] as const)(
  "turns the feathered guard past a %s during a downward cut",
  (profile, lateralMm) => {
    const attack = bladeDuel().wield("katana");
    const look = attack.spriteAppearance!;
    const carrier: SpriteAppearance = {
      ...look,
      body: "female",
      layers: [
        ...look.layers.filter(({ slot }) => slot !== "HEAD" && slot !== "LEGS"),
        { slot: "HEAD", profile, color: "black" },
        { slot: "LEGS", profile: "skirt", color: "black" },
      ],
    };
    const user = { ...attack, spriteAppearance: carrier };
    const target = {
      ...rockGolem(),
      avatar:
        "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIze7ZeAL9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
    };
    const battle = frame(user, target);
    const plan = liveCreatureBladePlan(user, battle.usersState);
    const cut = plan?.bladeTargets?.get(target.userId);
    if (typeof cut !== "object") throw new Error("Missing katana approach");
    expect(cut.downward).toBe(true);
    expect(replayFighterActions([battle]).get(user.userId)?.bladeTargets).toEqual(
      plan?.bladeTargets,
    );
    expect(fittedCreatureCounter(target, "female", cut, carrier)?.lateralMm).toBe(
      lateralMm,
    );
  },
);

it("keeps both daggers clear of the tail on a low creature return", () => {
  const slash = bladeDuel().wield("dagger");
  const look = slash.spriteAppearance!;
  const carrier: SpriteAppearance = {
    ...look,
    body: "female",
    layers: [
      ...look.layers.filter(({ slot }) => slot !== "CHEST" && slot !== "HAND_2"),
      { slot: "CHEST", profile: foxTailShorts, color: "green" },
      { slot: "HAND_2", profile: "dagger", color: "black", mirror: true },
    ],
  };
  const user = { ...slash, spriteAppearance: carrier };
  const guard = { ...rockGolem(), avatar: lowBladeTargets["mutated-spider"] };
  const battle = frame(user, guard);
  const plan = liveCreatureBladePlan(user, battle.usersState);
  const cut = plan?.bladeTargets?.get(guard.userId);
  if (typeof cut !== "object") throw new Error("Missing dagger approach");
  expect(cut.downward).toBe(true);
  expect(replayFighterActions([battle]).get(user.userId)?.bladeTargets).toEqual(
    plan?.bladeTargets,
  );
  expect(fittedCreatureCounter(guard, "female", cut, carrier)?.lateralMm).toBe(-220);
});

it("keeps the creature return clear of the stowed hook and round shield", () => {
  const carrier: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "black" },
      { slot: "shirt", profile: "shirt", color: "black" },
      { slot: "legs", profile: "pants", color: "black" },
      { slot: "feet", profile: "sandals", color: "brown" },
      { slot: "head", profile: "head-hard", color: "black" },
      { slot: "hair", profile: "hair-short", color: "red" },
      { slot: "tattoo", profile: "tattoo", color: "black" },
      { slot: "scar", profile: "scar", color: "black" },
      { slot: "CHEST", profile: "necklace", color: "blue" },
      { slot: "FEET", profile: "sandals", color: "brown" },
      { slot: "HAND_1", profile: "sickle", color: "black" },
      { slot: "HAND_2", profile: "hachiwara", color: "silver", mirror: true },
      { slot: "HEAD", profile: "necklace", color: "green" },
      { slot: "ITEM_1", profile: "shield", color: "blue" },
      { slot: "ITEM_5", profile: "gem", color: "blue" },
    ],
  };
  const user = { ...bladeDuel().wield("sickle"), spriteAppearance: carrier };
  const target = {
    ...rockGolem(),
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-PBuzkf3DOag-MxWqQ2d9H-main-8a5106812fde.webp",
  };
  const plan = liveCreatureBladePlan(user, [user, target]);
  const replay = replayFighterActions([frame(user, target)]);
  expect(replay.get(user.userId)?.bladeTargets).toEqual(plan?.bladeTargets);
  const cut = plan?.bladeTargets?.get(target.userId);
  expect(typeof cut).toBe("object");
  if (typeof cut !== "object") return;
  expect(fittedCreatureCounter(target, "male", cut, carrier)?.lateralMm).toBe(80);
  expect(fittedCreatureCounter(target, "male", cut, appearance)).not.toEqual(
    cut.carriedCounter?.hook,
  );
});

it("checks each grip against the captured jab guard through a counter", () => {
  const { guard, wield } = bladeDuel();
  const check = (
    file: string,
    profile: string,
    clears: boolean,
    body: SpriteAppearance["body"] = "female",
  ) => {
    const avatar = `https://uploadthing.b-cdn.net/f/${file}`;
    const npc = {
      ...guard,
      avatar,
      isAi: true,
      isOriginal: true,
      spriteAppearance: {
        ...resolveNpcOutfit({ avatar })!.appearance,
        npcOutfit: true as const,
      },
    };
    const striker = wield(profile);
    const actor = {
      ...striker,
      spriteAppearance: { ...striker.spriteAppearance!, body },
    };
    const struck = { ...npc, curHealth: npc.curHealth - 1 };
    const jab = { ...struck, spriteAction: { ...cue("punch"), longitude: 0 } };
    const live = liveFighterActions(actor, [actor, npc]);
    const replay = replayFighterActions([
      frame({ ...actor, spriteAction: undefined }, npc),
      frame(actor, struck),
      frame({ ...actor, curHealth: actor.curHealth - 1 }, jab),
    ]);
    for (const plan of [live, replay.get(actor.userId)])
      expect(plan?.bladeTargets?.get(npc.userId) === "fitted", profile).toBe(clears);
    if (clears) expect(replay.get(npc.userId)?.cues.has("punch")).toBe(true);
  };
  const mantle = "Hzww9EQvYURJ73xeseXKPBOUWGyFuM4DlL1v5HNTZhkte0z6";
  for (const grip of ["dagger", "fan", "spear", "saber", "whip", "sickle"])
    check(mantle, grip, true);
  const cask = "ai-sprite-20261019-v3-bkncKN-sTAXeXbcdbaqG_-main-fc89ab2aee37.webp";
  check(cask, "hachiwara", true);
  check(cask, "hachiwara", true, "male");
  check(cask, "paired-daggers", true);
  check(cask, "dagger", true);
  check(cask, "axe", true);
  check(cask, "flail", true);
  check(cask, "club", true, "male");
  check(cask, "trident", true, "male");
  check(cask, "club", false);
  check(cask, "sickle", true);
  check(cask, "whip", true, "male");
  const guardLook = resolveNpcOutfit({
    avatar: `https://uploadthing.b-cdn.net/f/${cask}`,
  })!.appearance;
  const captured = { ...guardLook, npcOutfit: true as const };
  const outside = outsideJabGrips(captured);
  expect(outsideJabGrips({ ...guardLook, npcOutfit: undefined })).toBeUndefined();
  expect(
    outsideJabGrips({ ...captured, layers: captured.layers.slice(1) }),
  ).toBeUndefined();
  const cut = (profile: string) =>
    encounterCut(wield(profile).spriteAppearance!, captured, false, false, outside);
  expect(outside).toContain("hachiwara");
  expect(cut("paired-daggers")).toBeUndefined();
  expect(cut("sickle")).toMatchObject({
    seconds: 52 / 120,
    distance: 0.77,
    lateral: 0.46,
    approachPower: 10,
  });
  expect(cut("whip")).toEqual({ approachPower: 4, recoveryPower: 2.4 });
  expect(cut("flail")).toMatchObject({
    distance: 0.95,
    lateral: 0.15,
    recoveryPower: 6,
  });
  expect(cut("axe")).toMatchObject({ seconds: 61 / 120, distance: 1.1, lateral: 0.29 });
  expect(cut("dagger")).toEqual({
    seconds: 82 / 120,
    distance: 1.114,
    lateral: 0.035,
    approachPower: 4,
    recoveryPower: 2.4,
  });
  const linen = "ai-sprite-20261018-ne75niX4whUEkou0bYcTC-main-b8443238b426.webp";
  check(linen, "paired-daggers", true);
  check(linen, "paired-daggers", true, "male");
});

it("steps below the daybreak crown with the trident and paired daggers", () => {
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-2ynvJXB7NSFaa-Ygyuy_c-main-3905dd4ba72b.webp";
  const guard = {
    ...resolveNpcOutfit({ avatar })!.appearance,
    npcOutfit: true as const,
  };
  const attacker = {
    ...bladeDuel().wield("trident").spriteAppearance!,
    body: "male" as const,
  };
  expect(
    encounterCut(attacker, guard, false, false, outsideJabGrips(guard)),
  ).toMatchObject({
    lean: 0.27,
    distance: 1.54,
    lateral: -0.02,
  });
  const paired = bladeDuel().wield("paired-daggers").spriteAppearance!;
  expect(
    encounterCut(paired, guard, false, false, outsideJabGrips(guard)),
  ).toMatchObject({ lean: 0.17, distance: 1.23, lateral: 0.12 });
  const changed = { ...guard, layers: guard.layers.slice(1) };
  expect(
    encounterCut(attacker, changed, false, false, outsideJabGrips(changed)),
  ).toBeUndefined();
});

it("requires the captured apron uniform when the portrait is shared", () => {
  const uniform: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "head", profile: "head-hard", color: "light", eyes: "blue" },
      { slot: "hair", profile: "hair-short", color: "gray" },
      { slot: "beard", profile: "beard-full", color: "gray" },
      { slot: "legs", profile: "panelled-field-trousers", color: "black" },
      { slot: "feet", profile: "shoes-9c8907d1e0", color: "black" },
      { slot: "CHEST", profile: "leather-work-apron", color: "black" },
      { slot: "SHOULDERS", profile: "field-shoulder-guards", color: "silver" },
      { slot: "ARMS", profile: "armarmour", color: "silver" },
      { slot: "HAND", profile: "gloves", color: "black" },
    ],
    npcOutfit: true,
  };
  const paired = {
    ...bladeDuel().wield("paired-daggers").spriteAppearance!,
    body: "male" as const,
  };
  expect(
    encounterCut(paired, uniform, false, false, outsideJabGrips(uniform)),
  ).toMatchObject({ lean: 0.33, distance: 1.59, lateral: -0.06 });
  const player = makeBattleUser("player", {
    latitude: 0,
    longitude: 1,
    direction: "left",
    spriteAppearance: appearance,
  });
  const guard = makeBattleUser("guard", {
    avatar: IMG_AVATAR_DEFAULT,
    isAi: true,
    isOriginal: true,
    latitude: 0,
    longitude: 0,
    direction: "right",
    spriteAppearance: uniform,
  });
  const opener = frame(player, guard);
  const plan = liveFighterActions(guard, opener.usersState)!;
  expect(plan?.cues).toEqual(new Set(["punch", "die", "block", "spellcast"]));
  const counter = { ...guard, spriteAction: cue("punch") };
  expect(supportsLiveFighter(counter, plan)).toBe(true);
  expect(
    replayFighterActions([
      opener,
      frame(player, counter),
      frame(player, { ...guard, curHealth: 0 }),
    ]).get(guard.userId)?.cues,
  ).toEqual(new Set(["punch", "die"]));
  const changes: Partial<ReturnedUserState>[] = [
    { spriteAppearance: undefined },
    { spriteAppearance: { ...uniform, npcOutfit: undefined } },
    { spriteAppearance: { ...uniform, layers: uniform.layers.slice(0, -1) } },
    {
      spriteAppearance: {
        ...uniform,
        layers: uniform.layers.map((x) =>
          x.slot === "ARMS" ? { ...x, mirror: true } : x,
        ),
      },
    },
    { isSummon: true },
    { risesAgain: true },
    { isOriginal: false },
    { isMasked: true },
    { avatar: "https://ui0arpl8sm.ufs.sh/f/NZKVM_yx5ZHfXSRvzYvX4.webp" },
  ];
  for (const change of changes) {
    const other = { ...guard, ...change };
    expect(supportsLiveFighter(other, plan)).toBe(false);
    expect(replayFighterActions([frame(player, other)]).has(guard.userId)).toBe(false);
  }
});

const rockGolem = () =>
  makeBattleUser("golem", {
    longitude: 1,
    latitude: 0,
    direction: "right",
    isAi: true,
    isOriginal: true,
    spriteAppearance: undefined,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TVKloRX_SAakD6WBcQd1S-main-087f928c2f99.webp",
  });

const titanboa = () => ({
  ...rockGolem(),
  avatar:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Gvl__65z9lZRZtPZP_zQR-main-9ccdf820b920.webp",
});

it.each([
  ["male", "sword", 79],
  ["male", "katana", 79],
  ["male", "axe", 80],
  ["male", "dagger", 73],
  ["female", "sword", 79],
  ["female", "axe", 80],
  ["female", "dagger", 72],
] as const)(
  "keeps the downward %s %s grip and target clock through a counter",
  (body, weapon, tick) => {
    const attack = bladeDuel().wield(weapon);
    const striker = {
      ...attack,
      spriteAppearance: { ...attack.spriteAppearance!, body },
    };
    const guard =
      body === "male"
        ? titanboa()
        : {
            ...rockGolem(),
            avatar:
              "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-PqybaYn519lgLjF8SDp3O-main-1816d18ab8f8.webp",
          };
    const ready = { ...striker, spriteAction: undefined };
    const opening = frame(ready, guard);
    const grip = liveCreatureBladePlan(ready, opening.usersState);
    if (!grip) throw new Error("Missing downward grip");
    expect(grip.downward).toBe(true);
    expect(grip.cues.has("block")).toBe(false);
    expect(grip.bladeTargets?.get(guard.userId)).toMatchObject({
      downward: true,
      frame: tick,
    });
    const first = frame(striker, guard);
    const counter = frame(
      { ...ready, curHealth: ready.curHealth - 1 },
      { ...guard, spriteAction: { ...cue("punch"), longitude: 0 } },
    );
    const again = frame(
      { ...striker, spriteAction: { ...cue("slash"), id: "again" } },
      guard,
    );
    expect(
      nextLiveFighter(striker, grip, first.usersState, undefined, opening.usersState),
    ).toBe(grip);
    const plan = replayFighterActions([opening, first, counter, again]).get(
      ready.userId,
    );
    expect(plan?.downward).toBe(true);
    expect(plan?.cues.has("hurt")).toBe(true);
    expect(plan?.bladeTargets).toEqual(grip.bladeTargets);
    expect(
      replayFighterActions([
        opening,
        first,
        frame({ ...ready, spriteAction: cue("block") }, guard),
      ]).get(ready.userId)?.downward,
    ).toBeFalsy();
  },
);

it.each([
  ["male", "dagger", 78],
  ["female", "dagger", 75],
  ["male", "paired-daggers", 80],
  ["female", "paired-daggers", 80],
] as const)(
  "keeps the short %s %s cut against a low guard in live and replay combat",
  (body, weapon, tick) => {
    const attack = bladeDuel().wield(weapon);
    const guard = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-_-LABA3r7vwogsQ4O3ALq-main-32ffee104eae.webp",
    };
    const striker = {
      ...attack,
      spriteAppearance: { ...attack.spriteAppearance!, body },
    };
    const ready = { ...striker, spriteAction: undefined };
    const opening = frame(ready, guard);
    const live = liveCreatureBladePlan(ready, opening.usersState);
    expect(live?.downward).toBe(true);
    expect(live?.bladeTargets?.get(guard.userId)).toMatchObject({
      downward: true,
      frame: tick,
    });
    expect(live?.cues.has("thrust")).toBe(weapon === "dagger");
    const counter = frame(ready, {
      ...guard,
      spriteAction: { ...cue("punch"), longitude: 0 },
    });
    const again = frame(
      {
        ...striker,
        spriteAction: { ...cue(weapon === "dagger" ? "thrust" : "slash"), id: "again" },
      },
      guard,
    );
    const replay = replayFighterActions([
      opening,
      frame(striker, guard),
      counter,
      again,
    ]).get(ready.userId);
    expect(replay?.downward).toBe(true);
    expect(replay?.bladeTargets).toEqual(live?.bladeTargets);
    expect(replay?.cues.has("block")).toBe(false);
    const tucked = {
      ...ready,
      spriteAppearance: {
        ...ready.spriteAppearance,
        layers: [
          ...ready.spriteAppearance.layers,
          { slot: "hair", profile: "hairstyle-8ce97878bc", color: "black" },
        ],
      },
    };
    const tuckedPlan = liveCreatureBladePlan(tucked, [tucked, guard]);
    if (body === "male" && weapon === "dagger") expect(tuckedPlan?.downward).toBe(true);
    else expect(tuckedPlan).toBeUndefined();
  },
);

it("draws for a finishing cut and stows for a free-hand block against a low guard", () => {
  const axe = bladeDuel().wield("axe");
  const kit = resolveSpriteAppearance({ gender: "Male" });
  const ready = {
    ...axe,
    spriteAction: undefined,
    spriteAppearance: {
      ...kit,
      layers: [
        ...kit.layers,
        { slot: "HAND_1", profile: "axe", color: "gray" } as const,
      ],
    },
  };
  const target = {
    ...rockGolem(),
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-oY4j0GzdZ_VUQSU45lPKx-main-df6c29e810c1.webp",
  };
  const start = frame(ready, target);
  const opening = liveFighterActions(ready, start.usersState)!;
  expect(opening.bladeTargets).toBeUndefined();
  const strike = { ...ready, spriteAction: cue("slash") };
  const block = { ...ready, spriteAction: cue("block") };
  const next = { ...ready, spriteAction: { ...cue("slash"), id: "return" } };
  const drawn = liveGripChange(strike, opening, [strike, target], start.usersState)!;
  expect(drawn.downward).toBe(true);
  const free = liveGripChange(block, drawn, [block, target], [strike, target]);
  expect(free?.cues.has("block")).toBe(true);
  expect(free?.bladeTargets).toBeUndefined();
  const playback = replayFighterActions([
    start,
    frame(strike, target),
    frame(block, target),
    frame(next, target),
  ]).get(ready.userId);
  expect(playback?.downward).toBe(true);
  expect(replayGrip(playback!, next, 3)).toBe(playback!);
  expect(replayGrip(playback!, block, 2).bladeTargets).toBeUndefined();
  expect(replayGrip(playback!, strike, 1)).toBe(playback!);
  const finish = [strike, { ...target, curHealth: 0 }];
  expect(liveGripChange(strike, opening, finish, start.usersState)?.downward).toBe(
    true,
  );
  expect(liveGripChange(strike, opening, finish)).toBeUndefined();
  for (const prior of [
    { ...target, latitude: 1 },
    { ...target, curHealth: 0 },
    { ...target, userId: "other" },
    rockGolem(),
  ]) {
    expect(liveGripChange(strike, opening, finish, [ready, prior])).toBeUndefined();
  }
});

const lowBladeTargets = {
  kugatsunagi:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-87b1bO9k4SI81KBYNoM8M-main-902d7ba56063.webp",
  tsukihana:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0AWnoVjMebJo1-QzkaaOA-main-f0016bc3fe3d.webp",
  "sad-puppy":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-oY4j0GzdZ_VUQSU45lPKx-main-df6c29e810c1.webp",
  "yasei-no-seirei":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-PABaty97w16YWPOW65iT0-main-815013fbde9f.webp",
  "poison-salamander":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-WsxviOuT_lkmv2TErd8L3-main-e96bb579be70.webp",
  nuee: "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-oqeo5ssoyR4XlfOEWENbp-main-53d044f23599.webp",
  "mega-triceranuggy":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-o3f0Z2uojGwDelp3fFnxU-main-554948137db1.webp",
  "red-deer":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJpmpakTbKBAOsGCHyl3Sk0mZFrgWPUdjMJ75D",
  "ava-jolly-terror": "https://ui0arpl8sm.ufs.sh/f/jq1lL9CqYjogDEUtUX3FC.webp",
  blazdrift:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-QkeO3FM0wjewDRCcWzUFP-main-1f83d89a38be.webp",
  thalmyr:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0EnSqDfISrmyrSLM7HgLW-main-535331f82dec.webp",
  "mr-waddles":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-a0FYTNLNsLO50Ltl9X-A5-main-358b9c0da3cd.webp",
  "subaku-demon":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-zNKfCfR5EoZfF5Ulf0fLC-main-c8c30a858625.webp",
  gobblefather:
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzUKZm0L4tgG54rhZmyW79QeA2jMJuavVRloUz",
  "kappa-creature":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-9zteAgVlXWDTDzxSS4Jxm-main-f289124ddeeb.webp",
  "lord-pengu":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-R_mDOir0ApMKBiui3aLiw-main-ed714b749625.webp",
  titanboa: titanboa().avatar,
  "bristleback-boar":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJZO9XkcGaYQrBIUTu69nkMxWmS4ah0O7LVCp8",
  jellyfish:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1WAgDucRwcwGZ_yQ9r0uN-main-d65185a35b24.webp",
  "ancient-wood-golem":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-N9CRRwZYydlBAxxDlQ4-q-main-f13491a639d9.webp",
  "garden-sentinel":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-_OluNOjftyWpMim3pKLrn-main-9890c06171f4.webp",
  "feathered-enforcer":
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIze7ZeAL9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
  "somen-shoko":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-VvStGchROaGF7RBpdhIKP-main-65f52c97494c.webp",
  "seichin-no-mamori":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-OyR05D8xKtgJ99WJx905t-main-9dfd0e8e047a.webp",
  "jelly-chakra-beast":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-msKodzIJSH2J_BO-1FCIN-main-e70949e38b48.webp",
  "sabaku-no-yurei":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-adfgg3B6xMCtw5mf2FTxA-main-3de71b7d6efb.webp",
  "iron-resonator": "https://ui0arpl8sm.ufs.sh/f/content-uA3WLXrH9hNbHAnNkLD6Q.webp",
  "ashen-wisp": "https://ui0arpl8sm.ufs.sh/f/fzjKW_Cmyx1Jg4StJYuoe.png",
  "the-silence": "https://ui0arpl8sm.ufs.sh/f/che_pl5-gAh1TVUwE3g7w.webp",
  sayo: "https://ui0arpl8sm.ufs.sh/f/OLKd4WHp6L6sfKryD87dU.webp",
  moonprowler:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-m5TczoVfGqq-Cd4w3S1_H-main-15e856d42bea.webp",
  "warped-taka":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-kPCr_dLz14u5Ky1WhjRAb-main-e54c32933f91.webp",
  kaeruun:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018--DHFxpBupYMiCUxTOekGf-main-90889d0e393a.webp",
  "baby-wocky":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-lrkoOwoDW2utSOeO_poNG-main-fc27ef0546ab.webp",
  "red-fox":
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJ7doh07TXKPBOUWGyFuM4DlL1v5HNTZhkte0z",
  "meadow-rabbit":
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJaRTOkIYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk",
  "rust-ferret":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-R9JRTtK3cZubEWUMbEkfL-main-462575c801e7.webp",
  "seal-charge":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-wTgO-Q32caSSd0is1QIS7-main-067335f147b0.webp",
  "golden-tortoise":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-y07BRyFf73zFzoEJIWwNY-main-7837a8ef1bf5.webp",
  "dune-camel":
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJnQltfp5mojJ0EqeDCvBrNmZaXVdY97gSpOWi",
  "mutated-spider":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-cljwj43ij000008ml4c2xho09-main-553094dd3b5c.webp",
  "tsukuyomi-totem":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-cR_GDxFwU24HDem77k9NV-main-c14f26860ee8.webp",
  "watatsumi-totem":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FrcrpaFGmQ1HTrZnAgpxI-main-61c4db5fba5b.webp",
  "shrine-guardian":
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-MJMzOE67Cx2YP3NX8SAbh-main-62275f8e945c.webp",
  glasshade:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-8q6pd_yZyYVcVPHUHVkoF-main-014a341b5ebd.webp",
  spintret:
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-T4iLiYblNMxBHmyCfVp3K-main-9a0021fec3b2.webp",
};

it.each([
  ["fan", "katana", "seal-charge"],
  ["katana", "katana", "seal-charge"],
  ["katana", "trident", "seal-charge"],
  ["katana", "trident", "ashen-wisp"],
] as const)(
  "keeps the %s guard with a spare %s against %s",
  (blade, spare, profile) => {
    const slash = bladeDuel().wield(blade);
    const target = { ...rockGolem(), avatar: lowBladeTargets[profile] };
    const kit: SpriteAppearance = {
      ...slash.spriteAppearance!,
      body: "female",
      layers: [
        ...slash.spriteAppearance!.layers,
        { slot: "HAND_2", profile: spare, color: "gray", mirror: true },
        spare === "trident"
          ? { slot: "THROWN", profile: "dagger", color: "black" }
          : { slot: "LEGS", profile: foxTailSkirt, color: "black" },
      ],
    };
    const striker = { ...slash, spriteAppearance: kit };
    const ready = { ...striker, spriteAction: undefined };
    const opening = frame(ready, target);
    const live = liveCreatureBladePlan(ready, opening.usersState);
    const cut = live?.bladeTargets?.get(target.userId);
    expect(cut).toMatchObject({ downward: true });
    const replay = replayFighterActions([opening, frame(striker, target)]);
    expect(replay.get(striker.userId)?.bladeTargets?.get(target.userId)).toEqual(cut);
  },
);

it.each(["fan", "dagger"] as const)(
  "keeps the %s equipped with a high guard in live combat and replay",
  (blade) => {
    const strike = bladeDuel().wield(blade);
    const target = { ...rockGolem(), avatar: lowBladeTargets["seal-charge"] };
    const kit: SpriteAppearance =
      blade === "dagger"
        ? {
            version: 1,
            body: "female",
            layers: [
              { slot: "body", profile: "body", color: "light" },
              { slot: "shirt", profile: "shirt", color: "black" },
              { slot: "legs", profile: "pants", color: "black" },
              { slot: "feet", profile: "sandals", color: "black" },
              { slot: "head", profile: "head-soft", color: "light", eyes: "blue" },
              { slot: "hair", profile: "hair-ponytail", color: "yellow" },
              { slot: "HAND_1", profile: "dagger", color: "black" },
              { slot: "HAND_2", profile: "bow", color: "black", mirror: true },
              { slot: "HEAD", profile: longFoxEars, color: "black" },
              { slot: "ITEM_2", profile: "mask", color: "black" },
              { slot: "ITEM_4", profile: "scarf", color: "black" },
              { slot: "KEYSTONE", profile: "piercing", color: "blue" },
              { slot: "LEGS", profile: foxTailPants, color: "black" },
              { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gold" },
              { slot: "WAIST", profile: "belt", color: "purple" },
            ],
          }
        : {
            ...strike.spriteAppearance!,
            body: "female",
            layers: [
              ...strike.spriteAppearance!.layers,
              { slot: "HAND_2", profile: "katana", mirror: true, color: "gray" },
              { slot: "HEAD", profile: "helmet-horned", color: "black" },
            ],
          };
    const user = { ...strike, spriteAppearance: kit };
    const opening = frame({ ...user, spriteAction: undefined }, target);
    const plan = liveCreatureBladePlan(user, opening.usersState);
    expect(plan?.downward).toBe(true);
    expect(
      replayFighterActions([opening, frame(user, target)]).get(user.userId)
        ?.bladeTargets,
    ).toEqual(plan?.bladeTargets);
  },
);

it("keeps the sickle drawn beside a horned helmet and a belted skirt", () => {
  const strike = bladeDuel().wield("sickle");
  const target = { ...rockGolem(), avatar: lowBladeTargets["seal-charge"] };
  const kit: SpriteAppearance = {
    version: 1,
    body: "male",
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "shirt", profile: "shirt", color: "black" },
      { slot: "legs", profile: "pants", color: "black" },
      { slot: "feet", profile: "sandals", color: "brown" },
      { slot: "head", profile: "head-sharp", color: "light", eyes: "blue" },
      { slot: "hair", profile: "hair-short", color: "black" },
      { slot: "beard", profile: "beard-stubble", color: "black" },
      { slot: "bandana", profile: "bandana", color: "black" },
      { slot: "piercing", profile: "piercing", color: "silver" },
      {
        slot: "CHEST",
        profile: "leather",
        color: "brown",
        materialColors: { metal: "gold" },
      },
      { slot: "FEET", profile: "boots", color: "brown" },
      { slot: "HAND_1", profile: "sickle", color: "black" },
      { slot: "HAND_2", profile: "whip", color: "black", mirror: true },
      { slot: "HEAD", profile: "helmet-horned", color: "gold" },
      { slot: "KEYSTONE", profile: "piercing", color: "blue" },
      { slot: "LEGS", profile: "pants", color: "brown" },
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "red" },
      { slot: "WAIST", profile: "skirt", color: "brown" },
    ],
  };
  const user = { ...strike, spriteAppearance: kit };
  const opening = frame({ ...user, spriteAction: undefined }, target);
  const plan = liveCreatureBladePlan(user, opening.usersState);
  expect(plan?.downward).toBe(true);
  expect(
    replayFighterActions([opening, frame(user, target)]).get(user.userId)?.bladeTargets,
  ).toEqual(plan?.bladeTargets);
});

it("keeps the bow strapped through a descending hook strike and its replay", () => {
  const target = { ...rockGolem(), avatar: lowBladeTargets["meadow-rabbit"] };
  const attack = bladeDuel().wield("hachiwara");
  const kit: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "black" },
      { slot: "shirt", profile: "shirt", color: "black" },
      { slot: "legs", profile: "pants", color: "black" },
      { slot: "feet", profile: "sandals", color: "brown" },
      { slot: "head", profile: "head-sharp", color: "black", eyes: "brown" },
      { slot: "hair", profile: "hair-short", color: "black" },
      { slot: "tattoo", profile: "tattoo", color: "black" },
      { slot: "CHEST", profile: "shirt", color: "black" },
      { slot: "FEET", profile: "boots", color: "black" },
      {
        slot: "HAND_1",
        profile: "hachiwara",
        color: "silver",
        materialColors: { trim: "gold" },
      },
      { slot: "HAND_2", profile: "bow", color: "brown", mirror: true },
      { slot: "HEAD", profile: "headband", color: "black" },
      { slot: "LEGS", profile: "pants", color: "gray" },
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" },
      { slot: "WAIST", profile: "belt", color: "black" },
    ],
  };
  const striker = { ...attack, spriteAppearance: kit };
  const ready = { ...striker, spriteAction: undefined };
  const opening = frame(ready, target);
  const live = liveCreatureBladePlan(ready, opening.usersState);
  const cut = live?.bladeTargets?.get(target.userId);
  expect(cut).toMatchObject({ downward: true, frame: 76 });
  const replay = replayFighterActions([opening, frame(striker, target)]);
  expect(replay.get(striker.userId)?.bladeTargets?.get(target.userId)).toEqual(cut);
});

it.each([
  ["male", "hachiwara", "meadow-rabbit", 76],
  ["female", "hachiwara", "meadow-rabbit", 76],
  ["male", "katana", "meadow-rabbit", 76],
  ["male", "katana", "red-fox", 76],
  ["male", "katana", "baby-wocky", 76],
  ["male", "flail", "meadow-rabbit", 75],
  ["male", "club", "meadow-rabbit", 75],
  ["male", "trident", "meadow-rabbit", 75],
  ["male", "trident", "red-fox", 77],
  ["male", "club", "dune-camel", 72],
  ["male", "flail", "dune-camel", 72],
  ["male", "saber", "meadow-rabbit", 75],
  ["male", "saber", "red-fox", 74],
  ["male", "sickle", "meadow-rabbit", 73],
  ["male", "sickle", "baby-wocky", 73],
  ["male", "spear", "meadow-rabbit", 74],
  ["male", "spear", "red-fox", 77],
  ["female", "dagger", "dune-camel", 76],
  ["female", "sickle", "mutated-spider", 75],
  ["female", "sickle", "rust-ferret", 73],
  ["female", "hachiwara", "shrine-guardian", 76],
  ["female", "hachiwara", "glasshade", 71],
  ["male", "hachiwara", "glasshade", 73],
  ["male", "hachiwara", "kaeruun", 75],
  ["female", "hachiwara", "ancient-wood-golem", 74],
  ["male", "hachiwara", "garden-sentinel", 75],
  ["female", "hachiwara", "mr-waddles", 74],
  ["female", "hachiwara", "subaku-demon", 76],
  ["female", "hachiwara", "gobblefather", 74],
  ["male", "sickle", "seal-charge", 76],
  ["female", "sickle", "seal-charge", 75],
  ["male", "spear", "seal-charge", 77],
  ["male", "spear", "dune-camel", 75],
  ["female", "fan", "shrine-guardian", 74],
  ["female", "spear", "seal-charge", 77],
  ["male", "club", "seal-charge", 77],
  ["male", "flail", "seal-charge", 77],
  ["male", "fan", "seal-charge", 79],
  ["female", "fan", "seal-charge", 79],
  ["female", "axe", "seal-charge", 78],
  ["male", "sickle", "golden-tortoise", 73],
  ["female", "sickle", "golden-tortoise", 72],
  ["female", "spear", "golden-tortoise", 75],
  ["male", "club", "golden-tortoise", 76],
  ["male", "flail", "golden-tortoise", 75],
  ["male", "paired-daggers", "rust-ferret", 78],
  ["female", "paired-daggers", "rust-ferret", 75],
  ["female", "paired-daggers", "dune-camel", 70],
  ["female", "paired-daggers", "jelly-chakra-beast", 70],
  ["female", "paired-daggers", "spintret", 71],
  ["female", "paired-daggers", "baby-wocky", 74],
  ["female", "paired-daggers", "tsukihana", 71],
  ["female", "paired-daggers", "red-deer", 69],
  ["female", "paired-daggers", "mega-triceranuggy", 72],
  ["female", "paired-daggers", "nuee", 71],
  ["female", "paired-daggers", "poison-salamander", 71],
  ["female", "paired-daggers", "jellyfish", 70],
  ["female", "paired-daggers", "iron-resonator", 74],
  ["female", "paired-daggers", "blazdrift", 69],
  ["female", "paired-daggers", "gobblefather", 74],
  ["male", "paired-daggers", "ava-jolly-terror", 73],
  ["female", "paired-daggers", "sad-puppy", 73],
  ["male", "paired-daggers", "sad-puppy", 73],
  ["female", "paired-daggers", "yasei-no-seirei", 72],
  ["female", "paired-daggers", "kugatsunagi", 74],
  ["female", "paired-daggers", "feathered-enforcer", 73],
  ["female", "paired-daggers", "somen-shoko", 71],
  ["male", "paired-daggers", "titanboa", 71],
  ["male", "paired-daggers", "bristleback-boar", 74],
  ["male", "paired-daggers", "lord-pengu", 74],
  ["female", "paired-daggers", "kappa-creature", 73],
  ["male", "paired-daggers", "baby-wocky", 75],
  ["female", "paired-daggers", "shrine-guardian", 74],
  ["female", "paired-daggers", "moonprowler", 73],
  ["male", "paired-daggers", "warped-taka", 70],
  ["male", "saber", "rust-ferret", 77],
  ["male", "trident", "rust-ferret", 78],
  ["female", "hachiwara", "the-silence", 71],
  ["male", "hachiwara", "the-silence", 73],
  ["male", "hachiwara", "iron-resonator", 73],
  ["male", "hachiwara", "ashen-wisp", 72],
  ["male", "hachiwara", "sayo", 70],
  ["male", "sickle", "dune-camel", 70],
  ["female", "sickle", "dune-camel", 69],
  ["male", "sickle", "mutated-spider", 78],
  ["male", "sickle", "tsukuyomi-totem", 73],
  ["male", "sickle", "watatsumi-totem", 69],
  ["female", "sickle", "watatsumi-totem", 69],
  ["male", "sickle", "shrine-guardian", 70],
  ["female", "sickle", "shrine-guardian", 69],
  ["female", "sickle", "glasshade", 69],
  ["male", "sickle", "spintret", 75],
  ["female", "sickle", "spintret", 74],
  ["female", "sickle", "sabaku-no-yurei", 72],
  ["female", "sickle", "jellyfish", 70],
  ["male", "whip", "spintret", 68],
  ["female", "whip", "spintret", 68],
] as const)(
  "lands the %s %s against %s on downward frame %i live and in replay",
  (body, weapon, profile, tick) => {
    const target = { ...rockGolem(), avatar: lowBladeTargets[profile] };
    const slash = bladeDuel().wield(weapon);
    const striker = {
      ...slash,
      spriteAppearance: { ...slash.spriteAppearance!, body },
    };
    const ready = { ...striker, spriteAction: undefined };
    const opening = frame(ready, target);
    const live = liveCreatureBladePlan(ready, opening.usersState);
    const cut = live?.bladeTargets?.get(target.userId);
    expect(cut).toMatchObject({ downward: true, frame: tick });
    if (
      weapon === "paired-daggers" &&
      body === "female" &&
      (profile === "spintret" || profile === "tsukihana" || profile === "baby-wocky")
    )
      expect(cut).toMatchObject({ lowGrip: true, counter: { guardTurn: 42 } });
    if (weapon === "paired-daggers" && profile === "shrine-guardian")
      expect(cut).toMatchObject({
        lowGrip: { reverseOffhand: true },
        counter: { closeStep: true, turn: -33 },
      });
    if (profile === "titanboa")
      expect(cut).toMatchObject({
        lowGrip: { reverseOffhand: true },
        lean: 0.16,
        counter: { closeStep: true },
      });
    if (weapon === "paired-daggers" && profile === "feathered-enforcer")
      expect(cut).toMatchObject({
        lowGrip: { reverseOffhand: true },
        counter: { closeStep: true, turn: -48 },
      });
    if (profile === "ava-jolly-terror")
      expect(cut).toMatchObject({
        lowGrip: { reverseOffhand: true },
        counter: { lean: -0.12, toeReach: 0.108 },
      });
    if (profile === "blazdrift")
      expect(cut).toMatchObject({ counter: { lean: -0.12, toeReach: 0 } });
    if (profile === "moonprowler" || profile === "warped-taka")
      expect(cut).toMatchObject({ lowGrip: { reverseOffhand: true } });
    if (weapon === "sickle" && profile === "jellyfish")
      expect(cut).toMatchObject({ lowGrip: { inward: true } });
    if (profile === "the-silence" || profile === "sayo")
      expect(cut).toMatchObject({ lowGrip: true, lean: 0.1 });
    if (
      weapon === "sickle" &&
      (profile === "spintret" || profile === "sabaku-no-yurei")
    )
      expect(cut).toMatchObject({ lowGrip: true });
    const replay = replayFighterActions([opening, frame(striker, target)]);
    expect(replay.get(striker.userId)?.bladeTargets?.get(target.userId)).toEqual(cut);
  },
);

it.each([
  ["male", "sword"],
  ["male", "katana"],
  ["male", "axe"],
  ["female", "sword"],
  ["female", "katana"],
  ["male", "sickle"],
  ["female", "sickle"],
  ["male", "whip"],
  ["female", "whip"],
] as const)(
  "keeps the %s %s clear of the shark's leading edge in live and replay combat",
  (body, weapon) => {
    const target = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-4RhSfEUz7JERt9N8txxIi-main-0ca879ee5c75.webp",
    };
    const attack = bladeDuel().wield(weapon);
    const striker = {
      ...attack,
      spriteAppearance: { ...attack.spriteAppearance!, body },
    };
    const ready = { ...striker, spriteAction: undefined };
    const opening = frame(ready, target);
    const plan = liveCreatureBladePlan(ready, opening.usersState);
    const cut = plan?.bladeTargets?.get(target.userId);
    if (typeof cut !== "object") throw new Error("Missing shark contact");
    expect(cut.downward).toBe(true);
    if (weapon === "whip")
      expect(cut).toMatchObject({ lashDip: 1.22, frame: body === "male" ? 70 : 69 });
    else if (weapon === "sickle")
      expect(cut).toMatchObject({ lowGrip: true, frame: 80 });
    else expect(Math.min(...cut.mm) / 1000).toBeGreaterThan(4 / Math.sqrt(3));
    const replay = replayFighterActions([opening, frame(striker, target)]);
    expect(replay.get(striker.userId)?.bladeTargets).toEqual(plan?.bladeTargets);
  },
);

it("clears horned headgear on downward cuts unless the counter meets it", () => {
  const check = (
    body: "male" | "female",
    guard: ReturnedUserState,
    profile: "helmet-horned" | "hood-horned" = "helmet-horned",
    weapon = "katana",
  ) => {
    const slash = bladeDuel().wield(weapon);
    const striker = {
      ...slash,
      spriteAppearance: {
        ...slash.spriteAppearance!,
        body,
        layers: [
          ...slash.spriteAppearance!.layers,
          { slot: "HEAD", profile, color: "black" } as const,
        ],
      },
    };
    const opening = frame({ ...striker, spriteAction: undefined }, guard);
    const live = liveCreatureBladePlan(striker, [striker, guard]);
    const replay = replayFighterActions([opening, frame(striker, guard)]).get(
      striker.userId,
    );
    expect(replay?.downward).toBe(live?.downward);
    return live;
  };
  const hound = {
    ...rockGolem(),
    avatar: "https://ui0arpl8sm.ufs.sh/f/9O50ShzZITygntGh-0_RT.png",
  };
  const fox = { ...rockGolem(), avatar: lowBladeTargets["red-fox"] };
  expect(check("male", fox, "helmet-horned", "flail")?.downward).toBe(true);
  expect(check("male", fox, "helmet-horned", "saber")?.downward).toBe(true);
  expect(check("male", fox, "hood-horned", "saber")).toBeUndefined();
  const ferret = { ...rockGolem(), avatar: lowBladeTargets["rust-ferret"] };
  expect(check("male", ferret, "helmet-horned", "club")?.downward).toBe(true);
  expect(check("male", ferret, "helmet-horned", "paired-daggers")?.downward).toBe(true);
  expect(check("male", ferret, "hood-horned", "paired-daggers")).toBeUndefined();
  expect(check("male", fox, "helmet-horned", "paired-daggers")?.downward).toBe(true);
  const prowler = { ...rockGolem(), avatar: lowBladeTargets.moonprowler };
  expect(check("male", prowler, "helmet-horned", "paired-daggers")?.downward).toBe(
    true,
  );
  const nyxara = {
    ...rockGolem(),
    avatar: "https://ui0arpl8sm.ufs.sh/f/rOMXD5Vz5M6u7wWalTdDT.png",
  };
  expect(
    check("male", nyxara, "helmet-horned", "paired-daggers")?.bladeTargets?.get(
      nyxara.userId,
    ),
  ).toMatchObject({
    downward: true,
    carriedCounter: { "helmet-horned": { lateralMm: -820 } },
  });
  expect(check("male", hound)?.downward).toBe(true);
  expect(check("female", hound)?.downward).toBe(true);
  expect(check("male", hound, "hood-horned")?.downward).toBe(true);
  expect(check("female", hound, "hood-horned")?.downward).toBe(true);
  expect(
    check("male", {
      ...rockGolem(),
      avatar: "https://ui0arpl8sm.ufs.sh/f/jq1lL9CqYjogDEUtUX3FC.webp",
    })?.downward,
  ).toBe(true);
});

it.each([
  ["flail", "meadow-rabbit", "flail", 74],
  ["flail", "titanboa", "flail", 72],
  ["saber", "meadow-rabbit", "armarmour", 75],
] as const)(
  "fits a low %s cut against %s past a horned hood and skirt",
  (blade, target, spare, tick) => {
    const guard =
      target === "titanboa"
        ? titanboa()
        : { ...rockGolem(), avatar: lowBladeTargets[target] };
    const user = bladeDuel().wield(blade);
    const check = (hood: string) => {
      const striker = {
        ...user,
        spriteAppearance: {
          ...user.spriteAppearance!,
          body: "female" as const,
          layers: [
            ...user.spriteAppearance!.layers,
            { slot: "HEAD", profile: hood, color: "black" } as const,
            { slot: "LEGS", profile: "skirt", color: "black" } as const,
            { slot: "HAND_2", profile: spare, color: "black", mirror: true } as const,
          ],
        },
      };
      const live = liveCreatureBladePlan(striker, [striker, guard]);
      const replay = replayFighterActions([
        frame({ ...striker, spriteAction: undefined }, guard),
        frame(striker, guard),
      ]).get(striker.userId);
      expect(replay?.bladeTargets).toEqual(live?.bladeTargets);
      return live?.bladeTargets?.get(guard.userId);
    };
    expect(check("hood-horned")).toMatchObject({ downward: true, frame: tick });
    expect(check("helmet-horned")).toBeUndefined();
  },
);

it("keeps downward cuts above loose or tucked waist panels", () => {
  const check = (
    body: "male" | "female",
    blade: string,
    legs: string,
    knife = false,
  ) => {
    const user = bladeDuel().wield(blade);
    const guard =
      blade === "paired-daggers" || blade === "club"
        ? { ...rockGolem(), avatar: lowBladeTargets["rust-ferret"] }
        : titanboa();
    const striker = {
      ...user,
      spriteAppearance: {
        ...user.spriteAppearance!,
        body,
        layers: [
          ...user.spriteAppearance!.layers,
          { slot: "LEGS", profile: legs, color: "black" } as const,
          { slot: "WAIST", profile: "skirt", color: "black" } as const,
          ...(knife
            ? [{ slot: "THROWN", profile: "dagger", color: "black" } as const]
            : []),
        ],
      },
    };
    const live = liveCreatureBladePlan(striker, [striker, guard]);
    const replay = replayFighterActions([
      frame({ ...striker, spriteAction: undefined }, guard),
      frame(striker, guard),
    ]).get(striker.userId);
    expect(replay?.downward).toBe(live?.downward);
    return live;
  };
  expect(check("male", "trident", "pants")?.downward).toBe(true);
  expect(check("male", "trident", "pants", true)?.downward).toBe(true);
  expect(check("male", "club", "pants")?.downward).toBe(true);
  expect(check("male", "club", "pants", true)).toBeUndefined();
  expect(check("male", "club", "legarmour")).toBeUndefined();
  expect(check("male", "trident", "legarmour")).toBeUndefined();
  expect(check("male", "paired-daggers", "pants")?.downward).toBe(true);
  expect(check("male", "paired-daggers", "legarmour")?.downward).toBe(true);
  expect(check("female", "paired-daggers", "legarmour")).toBeUndefined();
  expect(check("male", "katana", "pants")?.downward).toBe(true);
  expect(check("male", "katana", "legarmour")?.downward).toBe(true);
  expect(check("male", "sword", "pants")?.downward).toBe(true);
  expect(check("male", "sword", "legarmour")?.downward).toBe(true);
  expect(check("female", "sword", "pants")).toBeUndefined();
  expect(check("female", "katana", "pants")).toBeUndefined();
});

it.each(["male", "female"] as const)(
  "checks shoulder and belt clearance on the %s downward sickle cut",
  (body) => {
    const target = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TYhE00BWPfvZNpcLgf1xB-main-cbcfc46afad1.webp",
    };
    const attack = bladeDuel().wield("sickle");
    const look = attack.spriteAppearance!;
    const check = (layers: typeof look.layers) => {
      const striker = { ...attack, spriteAppearance: { ...look, body, layers } };
      const opening = frame({ ...striker, spriteAction: undefined }, target);
      const live = liveCreatureBladePlan(striker, [striker, target]);
      const replay = replayFighterActions([opening, frame(striker, target)]).get(
        striker.userId,
      );
      expect(replay?.downward).toBe(live?.downward);
      return live;
    };
    expect(check(look.layers)?.downward).toBe(true);
    for (const extra of [
      { slot: "THROWN", profile: "dagger", color: "black" },
      { slot: "ITEM_4", profile: "bow", color: "black" },
      { slot: "HAND_2", profile: "bow", mirror: true, color: "black" },
    ] as const) {
      const plan = check([...look.layers, extra]);
      if (body === "male") expect(plan?.downward).toBe(true);
      else expect(plan).toBeUndefined();
    }
  },
);

it.each(["sword", "katana", "paired-daggers"])(
  "keeps the offhand bow above the female %s draw in live combat and replay",
  (weapon) => {
    const seal = { ...rockGolem(), avatar: lowBladeTargets["seal-charge"] };
    const slash = bladeDuel().wield(weapon);
    const look = slash.spriteAppearance!;
    const check = (slot: "HAND_2" | "ITEM_4", target = seal) => {
      const striker = {
        ...slash,
        spriteAppearance: {
          ...look,
          body: "female" as const,
          layers: [
            ...look.layers,
            { slot, profile: "bow", mirror: slot === "HAND_2", color: "black" },
          ],
        },
      };
      const opening = frame({ ...striker, spriteAction: undefined }, target);
      const live = liveCreatureBladePlan(striker, [striker, target]);
      const replay = replayFighterActions([opening, frame(striker, target)]);
      expect(replay.get(striker.userId)?.bladeTargets).toEqual(live?.bladeTargets);
      return live;
    };
    expect(check("HAND_2")?.downward).toBe(true);
    expect(check("ITEM_4")).toBeUndefined();
    if (weapon === "sword") {
      const target = {
        ...seal,
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-0AWnoVjMebJo1-QzkaaOA-main-f0016bc3fe3d.webp",
      };
      expect(check("HAND_2", target)?.bladeTargets?.get(target.userId)).toMatchObject({
        frame: 75,
        carriedCounter: { bow: { lean: 0.18, toeReach: 0 } },
      });
    } else {
      const spirit = { ...seal, avatar: lowBladeTargets["sabaku-no-yurei"] };
      const plan = check("HAND_2", spirit);
      if (weapon === "katana")
        expect(plan?.bladeTargets?.get(spirit.userId)).toMatchObject({
          frame: 75,
          carriedCounter: { bow: { lean: 0.14, toeReach: 0 } },
        });
      else
        expect(plan?.bladeTargets?.get(spirit.userId)).toMatchObject({
          frame: 76,
          counter: { turn: -12, lateralMm: -160 },
        });
    }
    if (weapon === "paired-daggers") {
      const shaper = {
        ...seal,
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-xGwIYBJ_qB6iidL3GAhy8-main-2d9d7402c73f.webp",
      };
      expect(check("HAND_2", shaper)?.bladeTargets?.get(shaper.userId)).toMatchObject({
        carriedCounter: { bow: { approachPower: 2 } },
      });
    }
  },
);

it.each([
  ["club", "titanboa", 82, "male"],
  ["flail", "titanboa", 83, "male"],
  ["axe", "sandstalker", 80, "male"],
  ["dagger", "isonade", 79, "female"],
  ["dagger", "isonade", 80, "male"],
  ["dagger", "sandstalker", 81, "female"],
  ["dagger", "sandstalker", 83, "male"],
  ["fan", "isonade", 79, "female"],
  ["fan", "isonade", 82, "male"],
  ["fan", "sandstalker", 87, "female"],
  ["fan", "sandstalker", 85, "male"],
  ["paired-daggers", "titanboa", 71, "female"],
  ["paired-daggers", "isonade", 80, "female"],
  ["paired-daggers", "isonade", 78, "male"],
  ["paired-daggers", "sandstalker", 76, "female"],
  ["paired-daggers", "sandstalker", 78, "male"],
  ["paired-daggers", "uramaru", 71, "male"],
  ["paired-daggers", "uramaru", 75, "female"],
  ["sickle", "isonade", 91, "male"],
  ["sickle", "isonade", 90, "female"],
  ["sickle", "titanboa", 71, "female"],
  ["sickle", "uramaru", 72, "female"],
  ["sickle", "uramaru", 71, "male"],
  ["sickle", "sandstalker", 93, "female"],
  ["sickle", "sandstalker", 94, "male"],
  ["hachiwara", "titanboa", 80, "female"],
  ["hachiwara", "titanboa", 72, "male"],
  ["hachiwara", "isonade", 79, "female"],
  ["hachiwara", "isonade", 79, "male"],
  ["hachiwara", "sandstalker", 79, "female"],
  ["hachiwara", "sandstalker", 88, "male"],
] as const)(
  "rolls the %s into a low strike against %s on frame %i with the %s rig",
  (blade, profile, tick, body) => {
    const avatar = lowGuards.find(([name]) => name === profile)?.[1];
    if (!avatar) throw new Error("Missing low guard");
    const target = { ...rockGolem(), avatar };
    const user = bladeDuel().wield(blade);
    const striker = {
      ...user,
      spriteAppearance: { ...user.spriteAppearance!, body },
    };
    const live = liveCreatureBladePlan(striker, [striker, target]);
    const replay = replayFighterActions([
      frame({ ...striker, spriteAction: undefined }, target),
      frame(striker, target),
    ]).get(striker.userId);
    expect(replay?.bladeTargets).toEqual(live?.bladeTargets);
    expect(live?.bladeTargets?.get(target.userId)).toMatchObject({
      downward: true,
      lowGrip: blade === "sickle" && profile === "isonade" ? { steep: true } : true,
      frame: tick,
      ...(blade === "club" ? { approachPower: 4.2 } : {}),
      ...(blade === "paired-daggers" &&
      (profile === "isonade" ||
        profile === "sandstalker" ||
        (profile === "uramaru" && body === "female"))
        ? { lean: 0.39 }
        : {}),
      ...(blade === "sickle" && profile === "sandstalker"
        ? { lean: 0.3, toeReach: body === "male" ? 0.705 : 0.602 }
        : {}),
      ...(blade === "hachiwara" && body === "female" && profile === "titanboa"
        ? { approachPower: 8 }
        : {}),
    });
  },
);

it.each([
  { slot: "ITEM_3", profile: "weapon-f08fab6aa1" },
  { slot: "HAND_2", profile: "axe", mirror: true },
] as const)("turns the shrine guardian past a sickle carrier's $profile", (layer) => {
  const target = { ...rockGolem(), avatar: lowBladeTargets["shrine-guardian"] };
  const attack = bladeDuel().wield("sickle");
  const look = attack.spriteAppearance!;
  const striker = {
    ...attack,
    spriteAppearance: {
      ...look,
      body: "male" as const,
      layers: [...look.layers, { ...layer, color: "gray" }],
    },
  };
  const opening = frame({ ...striker, spriteAction: undefined }, target);
  const live = liveCreatureBladePlan(striker, [striker, target]);
  const replay = replayFighterActions([opening, frame(striker, target)]);
  expect(replay.get(striker.userId)?.bladeTargets).toEqual(live?.bladeTargets);
  expect(live?.bladeTargets?.get(target.userId)).toMatchObject({
    frame: 70,
    counter: { turn: 35, lateralMm: 480 },
  });
});

it("takes the measured bow return around a mirror while keeping the other guard clear", () => {
  const target = titanboa();
  const slash = bladeDuel().wield("sword");
  const look = slash.spriteAppearance!;
  const mirror = {
    slot: "ITEM_4",
    profile: "weapon-f08fab6aa1",
    color: "gray",
  } as const;
  const bow = { slot: "HAND_2", profile: "bow", mirror: true, color: "black" } as const;
  const check = (layers: typeof look.layers) => {
    const striker = {
      ...slash,
      spriteAppearance: { ...look, body: "female" as const, layers },
    };
    const opening = frame({ ...striker, spriteAction: undefined }, target);
    const live = liveCreatureBladePlan(striker, [striker, target]);
    const replay = replayFighterActions([opening, frame(striker, target)]);
    expect(replay.get(striker.userId)?.bladeTargets).toEqual(live?.bladeTargets);
    const cut = live?.bladeTargets?.get(target.userId);
    if (typeof cut !== "object") return;
    return fittedCreatureCounter(target, "female", cut, striker.spriteAppearance);
  };
  expect(check([...look.layers, mirror, bow])).toEqual({
    mm: [1334],
    turn: 20,
    lateralMm: 160,
  });
  expect(check([...look.layers, mirror])).toEqual({ mm: [1363], turn: 30 });
});

it.each(["punch", "slash"] as const)(
  "keeps the low %s approach with distant support until an ally enters the exchange",
  (action) => {
    const guard = titanboa();
    const striker = bladeDuel().wield("sword");
    const attack = {
      ...striker,
      spriteAppearance:
        action === "punch"
          ? resolveSpriteAppearance({ gender: "Male" })
          : { ...striker.spriteAppearance!, body: "male" as const },
      spriteAction: cue(action),
    };
    const ready = { ...attack, spriteAction: undefined };
    const ally = {
      ...ready,
      userId: "ally",
      longitude: 4,
      spriteAction: cue("spellcast"),
    };
    const pet = {
      ...ally,
      userId: "pet",
      isSummon: true,
      isAi: true,
      controllerId: ally.userId,
      latitude: 2,
      spriteAction: cue("walk"),
    };
    const plan = action === "punch" ? liveKickPlan : liveCreatureBladePlan;
    const open = frame(ally, guard, ready, pet);
    const live = plan(ready, open.usersState);
    const hit = frame(attack, ally, pet, guard);
    expect(live).toBeDefined();
    expect(
      nextLiveFighter(attack, live!, hit.usersState, undefined, open.usersState),
    ).toBe(live!);
    const fixed = replayFighterActions([open, hit]).get(ready.userId);
    expect(fixed).toBeDefined();
    if (action === "punch") expect(fixed?.kick?.id).toBe(guard.userId);
    else expect(fixed?.downward).toBe(true);
    const cross = frame(attack, ally, { ...pet, longitude: -2, latitude: 0 }, guard);
    expect(
      nextLiveFighter(attack, live!, cross.usersState, undefined, open.usersState),
    ).toBeUndefined();
    expect(replayFighterActions([open, cross]).has(ready.userId)).toBe(false);
    for (const intruder of [
      { ...pet, longitude: 2, latitude: 0 },
      { ...pet, longitude: 0, latitude: 1 },
      { ...pet, controllerId: "missing" },
      { ...pet, battleFootprintRadius: 1 },
      { ...pet, direction: "right" as const },
      { ...pet, spriteAction: cue("punch") },
    ]) {
      const changed = frame(attack, ally, intruder, guard);
      expect(plan(attack, changed.usersState)).toBeUndefined();
      expect(
        nextLiveFighter(attack, live!, changed.usersState, undefined, open.usersState),
      ).toBeUndefined();
      expect(replayFighterActions([open, hit, changed]).has(ready.userId)).toBe(false);
    }
  },
);

it("reserves downward cuts for a single stationary guard and a clear weapon path", () => {
  const source = bladeDuel().wield("sword");
  const striker = {
    ...source,
    spriteAppearance: { ...source.spriteAppearance!, body: "male" as const },
  };
  const guard = titanboa();
  const opening = frame({ ...striker, spriteAction: undefined }, guard);
  for (const layer of [
    { slot: "LEGS", profile: "skirt" },
    { slot: "HEAD", profile: "helmet-horned" },
    { slot: "HEAD", profile: "hood-horned" },
  ] as const) {
    const dressed = {
      ...striker,
      spriteAppearance: {
        ...striker.spriteAppearance,
        layers: [...striker.spriteAppearance.layers, { ...layer, color: "gray" }],
      },
    };
    const clears = layer.profile === "helmet-horned";
    expect(liveCreatureBladePlan(dressed, [dressed, guard])?.downward).toBe(
      clears ? true : undefined,
    );
    expect(
      replayFighterActions([
        frame({ ...dressed, spriteAction: undefined }, guard),
        frame(dressed, guard),
      ]).has(dressed.userId),
    ).toBe(clears);
  }
  const second = { ...guard, userId: "second", latitude: 1 };
  expect(liveCreatureBladePlan(striker, [striker, guard, second])).toBeUndefined();
  expect(
    replayFighterActions([opening, frame(striker, guard, second)]).has(striker.userId),
  ).toBe(false);
  const grip = liveCreatureBladePlan(striker, [striker, guard])!;
  expect(
    nextLiveFighter(striker, grip, [striker, guard], undefined, [
      striker,
      { ...guard, latitude: 1 },
    ]),
  ).toBeUndefined();
});

it.each([
  ["female", "sword"],
  ["male", "sickle"],
  ["male", "dagger"],
  ["female", "dagger"],
  ["male", "axe"],
  ["female", "axe"],
] as const)(
  "matches the %s %s draw against the training dummy in live combat and replay",
  (body, profile) => {
    const target = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-tra93opw09262024jut5ufa8f-main-5ef5c0a7c909.webp",
    };
    const fighter = bladeDuel().wield(profile);
    const look = fighter.spriteAppearance!;
    const ready = {
      ...fighter,
      spriteAction: undefined,
      spriteAppearance: {
        ...look,
        body,
        layers: look.layers.map((item) =>
          item.slot === "HAND_1"
            ? { ...item, slot: "HAND_2" as const, mirror: true }
            : item,
        ),
      },
    };
    const strike = { ...ready, spriteAction: cue("slash") };
    const opening = frame(ready, target);
    const hit = frame(strike, target);
    const grip = liveFighterActions(ready, opening.usersState)!;
    const drawn = liveGripChange(strike, grip, hit.usersState, opening.usersState);
    const replay = replayFighterActions([opening, hit]).get(ready.userId);
    expect(drawn?.bladeTargets?.get(target.userId)).toBeObject();
    expect(replay?.bladeTargets).toEqual(drawn?.bladeTargets);
    expect(replay?.drawnAppearance).toEqual(drawn?.drawnAppearance);
    const stored = ready.spriteAppearance.layers.find(
      (layer) => layer.slot === "HAND_2",
    )!;
    expect(stored.mirror).toBe(true);
    expect(drawn?.drawnAppearance?.layers).toContainEqual({
      ...stored,
      slot: "HAND_1",
      mirror: false,
    });
    const punch = { ...ready, spriteAction: cue("punch") };
    const freed = liveGripChange(punch, drawn!, [punch, target], hit.usersState);
    expect(freed?.cues.has("punch")).toBe(true);
    expect(freed?.drawnAppearance).toBeUndefined();
    const last = { ...strike, spriteAction: { ...cue("slash"), id: "last" } };
    const finish = frame(last, { ...target, curHealth: 0 });
    const jab = frame(punch, target);
    const final = liveGripChange(last, freed!, finish.usersState, jab.usersState);
    expect(final?.drawnAppearance).toEqual(drawn?.drawnAppearance);
    expect(liveGripChange(last, freed!, finish.usersState)).toBeUndefined();
    const recording = replayFighterActions([opening, hit, jab, finish]).get(
      ready.userId,
    )!;
    expect(replayGrip(recording, punch, 2).drawnAppearance).toBeUndefined();
    expect(replayGrip(recording, last, 3).drawnAppearance).toEqual(
      drawn?.drawnAppearance,
    );
    for (const bad of [[{ ...stored, mirror: false }], [stored, stored]]) {
      const wrong = {
        ...strike,
        spriteAppearance: {
          ...look,
          body,
          layers: [...look.layers.filter((layer) => layer.slot !== "HAND_1"), ...bad],
        },
      };
      expect(
        liveFighterActions(wrong, [wrong, target])?.drawnAppearance,
      ).toBeUndefined();
      expect(
        replayFighterActions([frame(wrong, target)]).get(wrong.userId)?.drawnAppearance,
      ).toBeUndefined();
    }
  },
);

it("plans the same measured creature cut on draw, follow-up and replay", () => {
  const { wield } = bladeDuel();
  const target = rockGolem();
  expect(supportsLiveGuards([target], "left")).toBe(true);
  for (const weapon of [
    "sword",
    "katana",
    "dagger",
    "fan",
    "spear",
    "whip",
    "axe",
    "paired-daggers",
    "saber",
    "flail",
    "club",
    "trident",
  ]) {
    for (const body of ["male", "female"] as const) {
      if (body === "female" && ["saber", "flail", "club", "trident"].includes(weapon))
        continue;
      const first = wield(weapon);
      const start = {
        ...first,
        spriteAppearance: { ...first.spriteAppearance!, body },
        spriteAction: undefined,
      };
      const strike = { ...start, spriteAction: cue("slash") };
      const next = {
        ...start,
        spriteAction: { ...cue(weapon === "dagger" ? "thrust" : "slash"), id: "next" },
      };
      const opening = frame(start, target);
      const plan = liveCreatureBladePlan(start, opening.usersState);
      const cut = plan?.bladeTargets?.get(target.userId);
      if (!plan || typeof cut !== "object")
        throw new Error(`No cut for ${body} ${weapon}`);
      expect(cut.downward).toBeUndefined();
      if (weapon === "paired-daggers")
        expect(cut.lateralMm).toBe(body === "male" ? -300 : undefined);
      expect(cut.mm.length).toBeGreaterThan(1);
      expect(
        supportsLiveFighter(
          strike,
          plan,
          [strike, target],
          undefined,
          opening.usersState,
        ),
      ).toBe(true);
      expect(
        supportsLiveFighter(next, plan, [next, target], "slash", [strike, target]),
      ).toBe(true);
      const replay = replayFighterActions([
        opening,
        frame(strike, target),
        frame(next, target),
      ]);
      expect(replay.get(start.userId)?.bladeTargets).toEqual(plan.bladeTargets);
      expect(replay.has(target.userId)).toBe(false);
    }
  }
});

it("keeps the mirror out of the low return strike in live combat and replay", () => {
  const puppy = {
    ...rockGolem(),
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-oY4j0GzdZ_VUQSU45lPKx-main-df6c29e810c1.webp",
  };
  const check = (
    target: ReturnedUserState,
    withMirror: boolean,
    body: "male" | "female" = "male",
    blade: "sword" | "fan" = "sword",
  ) => {
    const attack = bladeDuel().wield(blade);
    const look = attack.spriteAppearance!;
    const mirror = {
      slot: "ITEM_4",
      profile: "weapon-f08fab6aa1",
      color: "gray",
    } as const;
    const user = {
      ...attack,
      spriteAppearance: {
        ...look,
        body,
        layers: withMirror ? [...look.layers, mirror] : look.layers,
      },
    };
    const battle = frame(user, target);
    const plan = liveCreatureBladePlan(user, battle.usersState);
    const replay = replayFighterActions([battle]).get(user.userId);
    expect(replay?.bladeTargets).toEqual(plan?.bladeTargets);
    const cut = plan?.bladeTargets?.get(target.userId);
    if (!plan || typeof cut !== "object") return;
    const reply = { ...target, spriteAction: { ...cue("punch"), longitude: 0 } };
    expect(
      nextLiveFighter(
        user,
        plan,
        [user, reply],
        user.spriteAction?.id,
        battle.usersState,
      ),
    ).toBe(plan);
    return {
      cut,
      counter: fittedCreatureCounter(target, body, cut, user.spriteAppearance),
    };
  };
  const spirit = {
    ...puppy,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mMdDmmbqF3FPC4GsM_b4n-main-ebf381be4318.webp",
  };
  const fan = check(spirit, true, "female", "fan");
  const bare = check(spirit, false, "female", "fan");
  expect(fan?.cut).toEqual(bare?.cut);
  expect(fan?.counter).toMatchObject({ turn: 48, lateralMm: -495, approachPower: 4.5 });
  expect(bare?.counter).toMatchObject({ turn: 18 });
  const ordinary = check(puppy, false);
  expect(ordinary?.cut).toMatchObject({ downward: true, blockedByMirror: true });
  expect(ordinary?.counter).toBeUndefined();
  const mirrored = check(puppy, true);
  expect(mirrored?.cut).toEqual(ordinary?.cut);
  expect(mirrored?.counter?.mm.length).toBeGreaterThan(1);
  const bear = {
    ...puppy,
    avatar:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzVSXEzemvaQu94EYJs8HpxVzofny6iPtbgCZ",
  };
  const claw = check(bear, true);
  expect(claw?.cut).toEqual(check(bear, false)?.cut);
  expect(claw?.counter?.mm).toHaveLength(8);
  const hatchling = {
    ...puppy,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-XMlYJ6wB8XCd-iW2J9Mui-main-20f79d272835.webp",
  };
  expect(check(hatchling, false)?.cut).toMatchObject({ blockedByMirror: true });
  expect(check(hatchling, true)?.counter).toMatchObject({ lateralMm: -45 });
  const triceranuggy = {
    ...puppy,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-o3f0Z2uojGwDelp3fFnxU-main-554948137db1.webp",
  };
  expect(check(triceranuggy, false)?.cut).toMatchObject({ blockedByMirror: true });
  const charge = check(triceranuggy, true);
  expect(charge?.cut).toEqual(check(triceranuggy, false)?.cut);
  expect(charge?.counter).toMatchObject({ turn: 8, lateralMm: 180 });
  const hound = {
    ...puppy,
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018--xF_-Uz5lF83yLGpQW2Z1-main-f45f00b90e65.webp",
  };
  const bite = check(hound, true, "female");
  expect(bite?.cut).toEqual(check(hound, false, "female")?.cut);
  expect(bite?.counter).toMatchObject({ lateralMm: -80 });
});

it.each(["male", "female"] as const)(
  "aims the %s whip below the guard on draw and replay",
  (body) => {
    const target = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Y3P_iJ-9AyD-p77V0WxBv-main-c547fa9405e2.webp",
    };
    const attack = bladeDuel().wield("whip");
    const user = { ...attack, spriteAppearance: { ...attack.spriteAppearance!, body } };
    const opening = frame({ ...user, spriteAction: undefined }, target);
    const plan = liveCreatureBladePlan(user, opening.usersState);
    expect(plan?.downward).toBe(true);
    expect(plan?.bladeTargets?.get(target.userId)).toMatchObject({
      downward: true,
      blockedByMirror: true,
    });
    const replay = replayFighterActions([opening, frame(user, target)]);
    expect(replay.get(user.userId)?.bladeTargets).toEqual(plan?.bladeTargets);
  },
);

it("keeps the secondary weapon and headgear ahead of facial clearance", () => {
  const target = { ...rockGolem(), avatar: lowBladeTargets["feathered-enforcer"] };
  const carriedCounter = {
    bow: { mm: [1400] },
    horns: { mm: [1380] },
    "beard-long": { mm: [1360] },
    "hair-long": { mm: [1340] },
  };
  const cut = { frame: 75, mm: [1200], carriedCounter };
  const check = (...layers: SpriteAppearance["layers"]) =>
    fittedCreatureCounter(target, "male", cut, { ...appearance, layers });
  const hair = { slot: "hair", profile: "hair-long", color: "black" } as const;
  const beard = { slot: "beard", profile: "beard-long", color: "black" } as const;
  const helmet = { slot: "HEAD", profile: "helmet-horned", color: "black" } as const;
  const bow = { slot: "HAND_2", profile: "bow", color: "black" } as const;
  expect(check(hair)).toEqual(carriedCounter["hair-long"]);
  expect(check(beard)).toEqual(carriedCounter["beard-long"]);
  expect(check(beard, helmet)).toEqual(carriedCounter.horns);
  expect(check(hair, helmet, bow)).toEqual(carriedCounter.bow);
});

it.each([
  ["female", "paired-daggers", "ancient-wood-golem", "ITEM_2", "weapon-f08fab6aa1", 71],
  ["female", "hachiwara", "ashen-wisp", "ITEM_2", "weapon-f08fab6aa1", 71],
  ["male", "fan", "ashen-wisp", "HAND_2", "sword", 74],
  ["male", "fan", "the-silence", "HAND_2", "spear", 77],
  ["male", "fan", "seichin-no-mamori", "ITEM_3", "weapon-f08fab6aa1", 73],
  ["male", "spear", "feathered-enforcer", "hair", "hair-long", 75],
  ["male", "spear", "somen-shoko", "hair", "hair-messy", 74],
  ["male", "spear", "seichin-no-mamori", "HAND_2", "bow", 76],
  ["male", "dagger", "feathered-enforcer", "beard", "beard-long", 75],
  ["female", "dagger", "feathered-enforcer", "glasses", "glasses", 76],
  ["female", "dagger", "feathered-enforcer", "ITEM_4", "mask", 76],
  ["male", "dagger", "gobblefather", "HAND_2", "axe", 74],
  ["male", "dagger", "thalmyr", "HEAD", "helmet-horned", 74],
  ["male", "paired-daggers", "thalmyr", "HEAD", "helmet-horned", 76],
  ["male", "paired-daggers", "lord-pengu", "ITEM_3", "weapon-f08fab6aa1", 74],
  ["male", "dagger", "gobblefather", "HAND_2", "bow", 74],
  ["female", "katana", "ashen-wisp", "HEAD", "hood-horned", 74],
  ["female", "katana", "sabaku-no-yurei", "HEAD", "helmet-horned", 75],
] as const)(
  "keeps the %s %s against %s with %s carrying %s",
  (body, weapon, profile, slot, gear, tick) => {
    const target = { ...rockGolem(), avatar: lowBladeTargets[profile] };
    const strike = bladeDuel().wield(weapon);
    const look = strike.spriteAppearance!;
    const fighter = {
      ...strike,
      spriteAppearance: {
        ...look,
        body,
        layers: [
          ...look.layers.filter((layer) => layer.slot !== slot),
          { slot, profile: gear, color: "black", mirror: slot === "HAND_2" },
        ],
      },
    };
    const opening = frame({ ...fighter, spriteAction: undefined }, target);
    const live = liveCreatureBladePlan(fighter, opening.usersState);
    const replay = replayFighterActions([opening, frame(fighter, target)]);
    expect(replay.get(fighter.userId)?.bladeTargets).toEqual(live?.bladeTargets);
    expect(live?.bladeTargets?.get(target.userId)).toMatchObject({
      downward: true,
      frame: tick,
    });
  },
);

it.each(["fan", "spear"] as const)(
  "keeps the low %s grip clear through the reply and rejects obstructed draws",
  (weapon) => {
    const target = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-11NiR7_xqwK5N6yps12_k-main-e36d0c63a776.webp",
    };
    const strike = bladeDuel().wield(weapon);
    const check = (
      body: "male" | "female",
      gear?: { slot: "LEGS" | "hair" | "HEAD"; profile: string },
    ) => {
      const look = strike.spriteAppearance!;
      const fighter = {
        ...strike,
        spriteAppearance: {
          ...look,
          body,
          layers: gear ? [...look.layers, { ...gear, color: "black" }] : look.layers,
        },
      };
      const opening = frame(fighter, target);
      const reply = frame(
        { ...fighter, spriteAction: undefined },
        {
          ...target,
          spriteAction: { ...cue("punch"), longitude: 0 },
        },
      );
      const live = liveCreatureBladePlan(fighter, opening.usersState);
      const replay = replayFighterActions([opening, reply]).get(fighter.userId);
      expect(replay?.bladeTargets).toEqual(live?.bladeTargets);
      return live?.bladeTargets?.get(target.userId);
    };
    expect(check("male")).toMatchObject({ downward: true, frame: 75 });
    if (weapon === "fan") {
      for (const gear of [
        { slot: "LEGS", profile: "legarmour" },
        { slot: "hair", profile: "hair-cowlick" },
      ] as const)
        expect(check("male", gear)).toMatchObject({ downward: true, frame: 75 });
      for (const profile of ["hood-horned", "helmet-horned"])
        expect(check("male", { slot: "HEAD", profile })).toMatchObject({
          downward: true,
          frame: 75,
        });
      expect(check("female")).toMatchObject({ downward: true, frame: 76 });
      expect(check("female", { slot: "LEGS", profile: "skirt" })).toBeUndefined();
    } else {
      expect(check("female")).toMatchObject({ downward: true, frame: 75 });
    }
  },
);

it.each([
  ["club", -60],
  ["flail", -60],
  ["saber", 40],
  ["trident", -40],
] as const)(
  "returns around the lowered %s grip in live and replay combat",
  (weapon, lateralMm) => {
    const target = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-VvStGchROaGF7RBpdhIKP-main-65f52c97494c.webp",
    };
    const strike = bladeDuel().wield(weapon);
    const attack = {
      ...strike,
      spriteAppearance: { ...strike.spriteAppearance!, body: "male" as const },
    };
    const ready = { ...attack, spriteAction: undefined };
    const opening = frame(ready, target);
    const reply = frame(ready, {
      ...target,
      spriteAction: { ...cue("punch"), longitude: 0 },
    });
    const plan = liveCreatureBladePlan(ready, opening.usersState);
    const replay = replayFighterActions([opening, frame(attack, target), reply]).get(
      ready.userId,
    );
    expect(replay?.bladeTargets).toEqual(plan?.bladeTargets);
    const cut = plan?.bladeTargets?.get(target.userId);
    if (typeof cut !== "object") throw new Error("Missing measured cut");
    expect(
      fittedCreatureCounter(target, "male", cut, attack.spriteAppearance)?.lateralMm,
    ).toBe(lateralMm);
  },
);

it("keeps a creature's return clear of the second knife in live combat and replay", () => {
  const reindeer = {
    ...rockGolem(),
    avatar:
      "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJQliNhS6jhzBPya1rwfCIqOTU0cV5xgsMeo3u",
  };
  const check = (weapon: "dagger" | "paired-daggers", mirror = false) => {
    const striker = bladeDuel().wield(weapon);
    const look = striker.spriteAppearance!;
    const guard = {
      ...striker,
      spriteAppearance: {
        ...look,
        body: "female" as const,
        layers: mirror
          ? [
              ...look.layers,
              { slot: "ITEM_2" as const, profile: "weapon-f08fab6aa1", color: "gray" },
            ]
          : look.layers,
      },
    };
    const opening = frame(guard, reindeer);
    const counter = frame(
      { ...guard, spriteAction: undefined },
      {
        ...reindeer,
        spriteAction: { ...cue("punch"), longitude: 0 },
      },
    );
    const live = liveCreatureBladePlan(guard, opening.usersState);
    const replay = replayFighterActions([opening, counter]).get(guard.userId);
    expect(replay?.bladeTargets).toEqual(live?.bladeTargets);
    const cut = live?.bladeTargets?.get(reindeer.userId);
    if (typeof cut !== "object") return;
    expect(cut.downward).toBe(true);
    return fittedCreatureCounter(reindeer, "female", cut, guard.spriteAppearance);
  };
  expect(check("dagger")?.lateralMm).toBe(-45);
  expect(check("paired-daggers")?.lateralMm).toBe(-90);
  expect(check("paired-daggers", true)).toMatchObject({ guardTurn: 42 });
});

it("keeps both sickle grips through the owlcat counter", () => {
  const { wield } = bladeDuel();
  const owlcat = {
    ...rockGolem(),
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Y3P_iJ-9AyD-p77V0WxBv-main-c547fa9405e2.webp",
  };
  const strike = wield("sickle");
  const reply = { ...owlcat, spriteAction: { ...cue("punch"), longitude: 0 } };
  const next = { ...strike, spriteAction: { ...cue("slash"), id: "again" } };
  const opening = frame(strike, owlcat);
  const plan = liveCreatureBladePlan(strike, opening.usersState);
  const cut = plan?.bladeTargets?.get(owlcat.userId);
  if (!plan || typeof cut !== "object") throw new Error("Missing hook contact");
  expect(cut.mm).toHaveLength(1);
  const counter = frame(strike, reply);
  expect(
    supportsLiveFighter(
      next,
      plan,
      [next, reply],
      strike.spriteAction?.id,
      counter.usersState,
    ),
  ).toBe(true);
  expect(
    replayFighterActions([opening, counter, frame(next, reply)]).get(strike.userId)
      ?.bladeTargets,
  ).toEqual(plan.bladeTargets);
  const attack = {
    ...strike,
    spriteAppearance: { ...strike.spriteAppearance!, body: "male" as const },
  };
  const low = liveCreatureBladePlan(attack, [attack, owlcat]);
  expect(low?.bladeTargets?.get(owlcat.userId)).toMatchObject({
    downward: true,
    frame: 72,
    counter: { lateralMm: 60 },
  });
  expect(
    replayFighterActions([frame(attack, owlcat)]).get(attack.userId)?.bladeTargets,
  ).toEqual(low?.bladeTargets);
});

it.each(["male", "female"] as const)(
  "keeps %s paired dagger counters clear of the off hand",
  (body) => {
    const owlcat = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Y3P_iJ-9AyD-p77V0WxBv-main-c547fa9405e2.webp",
    };
    const attack = bladeDuel().wield("paired-daggers");
    const look = attack.spriteAppearance!;
    const check = (target: ReturnedUserState, layers: typeof look.layers) => {
      const striker = {
        ...attack,
        spriteAppearance: { ...look, body, layers },
      };
      const battle = frame(striker, target);
      const plan = liveCreatureBladePlan(striker, battle.usersState);
      const reply = { ...target, spriteAction: { ...cue("punch"), longitude: 0 } };
      const replay = replayFighterActions([battle, frame(striker, reply)]).get(
        striker.userId,
      );
      expect(replay?.bladeTargets).toEqual(plan?.bladeTargets);
      const cut = plan?.bladeTargets?.get(target.userId);
      if (typeof cut !== "object") return;
      return fittedCreatureCounter(target, body, cut, striker.spriteAppearance);
    };
    const mirrored = [
      ...look.layers,
      { slot: "ITEM_2" as const, profile: "weapon-f08fab6aa1", color: "gray" },
    ];
    expect(check(owlcat, look.layers)).toMatchObject({
      turn: -14,
      lateralMm: -160,
      ...(body === "female" ? { approachPower: 4 } : {}),
    });
    expect(check(owlcat, mirrored)).toMatchObject({ guardTurn: 32 });
    const wolf = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-jl0lSpkKsqBYl0xjONEKd-main-8201b69b8e76.webp",
    };
    expect(check(wolf, look.layers)).toMatchObject(
      body === "male" ? { turn: 12, lateralMm: -540 } : { turn: -6, lateralMm: 60 },
    );
    if (body === "male")
      expect(check(wolf, mirrored)).toMatchObject({ lean: -0.09, toeReach: 0.612 });
    else expect(check(wolf, mirrored)).toMatchObject({ guardTurn: 42 });
    const emberFox = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-AFCsgwxOdlWwV5cwxEfN8-main-986c91c5976f.webp",
    };
    expect(check(emberFox, look.layers)?.lateralMm).toBe(body === "male" ? -90 : -260);
    expect(check(emberFox, mirrored)).toMatchObject({
      turn: body === "male" ? 48 : 51,
      lateralMm: body === "male" ? 290 : 190,
      approachPower: 4,
    });
    const hatchling = {
      ...rockGolem(),
      avatar:
        "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-11NiR7_xqwK5N6yps12_k-main-e36d0c63a776.webp",
    };
    expect(check(hatchling, look.layers)?.lateralMm).toBe(
      body === "male" ? -360 : -315,
    );
    expect(check(hatchling, mirrored)).toMatchObject({
      turn: -42,
      lateralMm: body === "male" ? -160 : -180,
      approachPower: 4,
    });
    if (body === "male") {
      const byakuho = {
        ...rockGolem(),
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-KB4S6xvKDDhv4wDvMuQuJ-main-8ed0034cf55f.webp",
      };
      expect(check(byakuho, look.layers)?.lateralMm).toBe(-90);
      expect(check(byakuho, mirrored)?.lateralMm).toBe(-200);
      const camel = {
        ...rockGolem(),
        avatar:
          "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJwR88llT2j854CWbaITZyegfXimvd7s16cO0h",
      };
      expect(check(camel, mirrored)).toMatchObject({
        lateralMm: -40,
        approachPower: 4,
      });
      const boar = {
        ...rockGolem(),
        avatar:
          "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-clik9wzuy000109l650ds0x6x-main-e0f3959556ff.webp",
      };
      expect(check(boar, mirrored)).toMatchObject({
        turn: 30,
        lateralMm: -720,
        approachPower: 4,
      });
    }
  },
);

it("requires a matching stationary creature on a single tile and a blade that can reach it", () => {
  const { wield } = bladeDuel();
  const target = rockGolem();
  const striker = wield("sword");
  const ready = { ...striker, spriteAction: undefined };
  const plan = liveCreatureBladePlan(ready, [ready, target]);
  if (!plan) throw new Error("Missing creature plan");
  const deer = { ...target, avatar: lowBladeTargets["red-deer"] };
  const axe = wield("axe");
  const swing = liveFighterActions(axe, [axe, deer]);
  expect(swing?.bladeTargets?.has(deer.userId)).toBe(true);
  expect(
    replayFighterActions([frame(axe, deer)]).get(axe.userId)?.bladeTargets,
  ).toEqual(swing?.bladeTargets);
  const knife = wield("dagger");
  const cut = liveCreatureBladePlan(knife, [knife, deer]);
  expect(cut?.bladeTargets?.get(deer.userId)).toMatchObject({
    downward: true,
    frame: 74,
  });
  expect(
    replayFighterActions([frame(knife, deer)]).get(knife.userId)?.bladeTargets,
  ).toEqual(cut?.bladeTargets);
  const pair = wield("paired-daggers");
  const large = { ...deer, battleFootprintRadius: 1 };
  expect(liveCreatureBladePlan(pair, [pair, large])).toBeUndefined();
  expect(replayFighterActions([frame(pair, large)]).has(pair.userId)).toBe(false);
  const old = [ready, target];
  const moved = { ...target, longitude: 2 };
  expect(
    supportsLiveFighter(striker, plan, [striker, target], undefined, [ready, moved]),
  ).toBe(false);
  expect(
    replayFighterActions([frame(ready, moved), frame(striker, target)]).has(
      ready.userId,
    ),
  ).toBe(false);
  for (const other of [
    deer,
    { ...target, battleFootprintRadius: 1 },
    { ...target, isSummon: true },
    { ...target, hidden: true },
    { ...target, avatar: null, spriteAppearance: resolveNpcOutfit(target)!.appearance },
  ]) {
    expect(supportsLiveFighter(striker, plan, [striker, other], undefined, old)).toBe(
      false,
    );
    expect(
      replayFighterActions([frame(ready, target), frame(striker, other)]).has(
        ready.userId,
      ),
    ).toBe(false);
  }
  expect(
    liveCreatureBladePlan(ready, [
      ready,
      target,
      { ...target, userId: "unknown", longitude: 2, avatar: null },
    ]),
  ).toBeUndefined();
});
