import { describe, expect, it } from "bun:test";
import type { BattleUsageType, JutsuType } from "@/drizzle/constants";
import { JUTSU_LEVEL_CAP, StatTypes } from "@/drizzle/constants";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import {
  categorizeJutsus,
  getLearnJutsuSections,
  getOwnedJutsuSections,
  getTrainJutsuSections,
  JUTSU_CATEGORIES,
  type JutsuListFilter,
  matchesJutsuListFilter,
  pinLessonJutsu,
} from "@/libs/jutsuSections";
import { getEvolvedAncestorIds } from "@/libs/jutsuTraining";
import type { MasteryStatSource } from "@/libs/mastery";
import type { UserWithRelations } from "@/routers/profile";
import { makeJutsu, makeTag } from "../setup/combat";

const NOW = new Date("2026-03-01T12:00:00.000Z").getTime();
const ALL: JutsuListFilter = { category: "all", search: "", isNarrowed: false };
const locked = (...ids: string[]) =>
  new Map(ids.map((id) => [id, { short: "Needs Fire", warning: "Fire is missing." }]));

/** Damage that training improves, at a cost that stays. */
const GROWS = {
  effects: [makeTag("damage", { power: 10, powerPerLevel: 1 })],
  chakraCostReducePerLvl: 0,
  staminaCostReducePerLvl: 0,
  healthCostReducePerLvl: 0,
};

const owned = (
  id: string,
  {
    level = 5,
    equipped = false,
    finishTraining = null as Date | null,
    ancestorIds = [] as string[],
    ...jutsu
  }: Partial<Jutsu> & {
    level?: number;
    equipped?: boolean;
    finishTraining?: Date | null;
    ancestorIds?: string[];
  } = {},
) =>
  ({
    id: `row-${id}`,
    jutsuId: id,
    level,
    equipped,
    finishTraining,
    ancestorIds,
    jutsu: makeJutsu({ id, name: id, ...GROWS, ...jutsu }),
  }) as unknown as UserJutsuWithRelations & { ancestorIds: string[] };

const ids = (
  sections: { title: string; rows: ({ jutsuId: string } | { id: string })[] }[],
) =>
  sections.map(({ title, rows }) => [
    title,
    rows.map((row) => ("jutsuId" in row ? row.jutsuId : row.id)),
  ]);

const masteries: MasteryStatSource = {
  ninjutsuMastery: 0,
  genjutsuMastery: 0,
  taijutsuMastery: 0,
  bukijutsuMastery: 0,
  bloodlineMastery: 0,
  sageMastery: 0,
};
const userData = {
  userId: "reader",
  rank: "GENIN",
  level: 20,
  villageId: null,
  bloodlineId: null,
  bloodline: null,
  items: [],
} as unknown as NonNullable<UserWithRelations>;

describe("grouping owned jutsu", () => {
  const jutsu = (id: string, jutsuType: JutsuType, battleUsageType: BattleUsageType) =>
    owned(id, { jutsuType, battleUsageType });

  it("puts equipped first, then what cannot be used, then bloodline and the rest", () => {
    const rows = [
      jutsu("both", "NORMAL", "BOTH"),
      jutsu("pve", "NORMAL", "PVE"),
      jutsu("pvp", "SPECIAL", "PVP"),
      jutsu("blood", "BLOODLINE", "PVP"),
      jutsu("locked", "BLOODLINE", "BOTH"),
      owned("worn", { equipped: true, jutsuType: "BLOODLINE" }),
      owned("worn-locked", { equipped: true }),
    ];
    const groups = categorizeJutsus(rows, locked("locked", "worn-locked"));
    expect(
      Object.fromEntries(
        Object.entries(groups).map(([key, list]) => [key, list.map((r) => r.jutsuId)]),
      ),
    ).toEqual({
      equipped: ["worn", "worn-locked"],
      bloodline: ["blood"],
      general: ["both", "pve", "pvp"],
      unavailable: ["locked"],
    });
  });
});

describe("the sections of owned jutsu", () => {
  const rows = [
    owned("slash", { level: 12, statClassification: "Taijutsu" }),
    owned("b-worn", { equipped: true }),
    owned("a-worn", { equipped: true }),
    owned("blood", { jutsuType: "BLOODLINE" }),
    owned("far", { battleUsageType: "PVP" }),
    owned("fire", { level: 1 }),
  ];
  const sections = (filter: Partial<JutsuListFilter> = {}, favorites: string[] = []) =>
    ids(
      getOwnedJutsuSections({
        userJutsus: rows,
        shownJutsuIds: ["a-worn", "b-worn"],
        filter: { ...ALL, ...filter },
        favoriteJutsuIds: new Set(favorites),
        locks: locked("fire"),
      }),
    );

  it("leaves equipped jutsu and empty sections out", () => {
    expect(sections()).toEqual([
      ["Bloodline", ["blood"]],
      ["General", ["slash", "far"]],
      ["Cannot use now", ["fire"]],
    ]);
  });

  it("lists equipped jutsu once the player looks for something, in the bar's order", () => {
    const narrowed = { isNarrowed: true };
    expect(sections({ search: "WORN ", ...narrowed })).toEqual([
      ["Equipped", ["a-worn", "b-worn"]],
    ]);
    // What the server filters by leaves no trace here but this.
    expect(sections(narrowed)).toEqual([
      ["Equipped", ["a-worn", "b-worn"]],
      ...sections(),
    ]);
  });

  it("narrows to a category", () => {
    expect(sections({ category: "favorites" }, ["fire"])).toEqual([
      ["Cannot use now", ["fire"]],
    ]);
    expect(sections({ category: "bloodline" })).toEqual([["Bloodline", ["blood"]]]);
    expect(sections({ category: "Taijutsu" })).toEqual([["General", ["slash"]]]);
    expect(sections({ category: "favorites" }, ["far", "a-worn"])).toEqual([
      ["General", ["far"]],
    ]);
    expect(sections({ category: "Genjutsu" })).toEqual([]);
  });
});

describe("filtering", () => {
  it("offers all four classifications between the player's own categories", () => {
    const names = JUTSU_CATEGORIES.map(({ id }) => id as string);
    expect(names).toEqual([
      "all",
      "favorites",
      "bloodline",
      ...StatTypes.filter((type) => type !== "None"),
    ]);
  });

  it("needs category and name together", () => {
    const jutsu = makeJutsu({
      id: "heal",
      name: "Heaven's Blessing",
      statClassification: "Ninjutsu",
      effects: [makeTag("heal", { target: "SELF" })],
    });
    const matches = (filter: Partial<JutsuListFilter>) =>
      matchesJutsuListFilter(
        jutsu,
        { ...ALL, ...filter },
        { favoriteJutsuIds: new Set() },
      );
    expect(matches({ category: "Ninjutsu", search: "bless" })).toBe(true);
    expect(matches({ category: "Genjutsu", search: "bless" })).toBe(false);
    expect(matches({ search: "hell" })).toBe(false);
  });
});

describe("the sections of jutsu to train", () => {
  const train = (
    userJutsus: ReturnType<typeof owned>[],
    input: Partial<Parameters<typeof getTrainJutsuSections>[0]> = {},
  ) =>
    ids(
      getTrainJutsuSections({
        userJutsus,
        shownJutsuIds: [],
        waiting: [],
        evolvedAncestorIds: getEvolvedAncestorIds(userJutsus),
        userData,
        masteries,
        serverNow: NOW,
        filter: ALL,
        favoriteJutsuIds: new Set(),
        ...input,
      }),
    );

  it("lists the loadout in bar order, then the rest with favorites first, by level", () => {
    const rows = [
      owned("high", { level: 15 }),
      owned("worn-a", { equipped: true, level: 3 }),
      owned("low", { level: 2 }),
      owned("fav", { level: 1 }),
      owned("worn-b", { equipped: true, level: 9 }),
    ];
    expect(
      train(rows, {
        shownJutsuIds: ["worn-b", "worn-a"],
        favoriteJutsuIds: new Set(["fav", "worn-a"]),
      }),
    ).toEqual([
      ["In your loadout", ["worn-b", "worn-a"]],
      ["Gets stronger", ["fav", "high", "low"]],
    ]);
  });

  it("parts what training improves from what it leaves alone or only worsens", () => {
    const flat = { ...GROWS, effects: [makeTag("damage", { powerPerLevel: 0 })] };
    const recoil = makeTag("recoil", {
      power: 10,
      powerPerLevel: 1,
      rounds: 2,
      target: "SELF",
    });
    const rows = [
      owned("flat", { ...flat, level: 15 }),
      owned("grows", { ...GROWS, level: 3 }),
      owned("flat-fav", { ...flat, level: 1 }),
      owned("worn-flat", { ...flat, equipped: true }),
      owned("cheaper", { ...flat, chakraCost: 100, chakraCostReducePerLvl: 1 }),
      owned("recoils", { ...flat, level: 2, effects: [recoil] }),
    ];
    const input = { favoriteJutsuIds: new Set(["flat-fav"]) };
    expect(train(rows, input)).toEqual([
      ["In your loadout", ["worn-flat"]],
      ["Gets stronger", ["cheaper", "grows"]],
      ["Doesn't get stronger", ["flat-fav", "flat", "recoils"]],
    ]);
  });

  it("puts jutsu in training or waiting ahead of higher levels", () => {
    const rows = [
      owned("high", { level: 15 }),
      owned("done", { level: 9, finishTraining: new Date(NOW) }),
      owned("waiting", { level: 2 }),
      owned("active", { level: 4, finishTraining: new Date(NOW + 1) }),
    ];
    const waiting = [{ jutsuId: "waiting", level: 3 }];
    expect(train(rows, { waiting })).toEqual([
      ["Gets stronger", ["active", "waiting", "high", "done"]],
    ]);
  });

  it("leaves out what reaches the training limit, waiting levels counted", () => {
    const rows = [
      owned("capped", { level: JUTSU_LEVEL_CAP }),
      owned("battle", { level: JUTSU_LEVEL_CAP + 3 }),
      owned("queued", { level: JUTSU_LEVEL_CAP - 2 }),
      owned("open", { level: JUTSU_LEVEL_CAP - 2 }),
    ];
    const waiting = [
      { jutsuId: "queued", level: JUTSU_LEVEL_CAP - 1 },
      { jutsuId: "open", level: JUTSU_LEVEL_CAP - 1 },
      { jutsuId: "queued", level: JUTSU_LEVEL_CAP },
    ];
    expect(train(rows, { waiting })).toEqual([["Gets stronger", ["open"]]]);
  });

  it("leaves out what the player cannot train", () => {
    const rows = [
      owned("base"),
      owned("evolved", { parentJutsuId: "base", ancestorIds: ["base"] }),
      owned("too-high", { requiredLevel: 90 }),
      owned("evolved-high", { parentJutsuId: "x", requiredLevel: 90 }),
      // Types that cannot be learned by training can still be levelled once owned.
      owned("event", { jutsuType: "EVENT" }),
      // The missing weapon stops its use, not its training.
      owned("sword", { jutsuWeapon: "SWORD", requiredSkillId: "skill" }),
    ];
    expect(train(rows)).toEqual([["Gets stronger", ["evolved", "event", "sword"]]]);
  });

  it("follows the category and search", () => {
    const rows = [owned("fire"), owned("wind", { equipped: true })];
    expect(train(rows, { filter: { ...ALL, search: "win" } })).toEqual([
      ["In your loadout", ["wind"]],
    ]);
    expect(train(rows, { filter: { ...ALL, category: "favorites" } })).toEqual([]);
  });
});

describe("the jutsu to learn", () => {
  it("lists each jutsu that is not owned and can be learned once, in one section", () => {
    const jutsus = [
      makeJutsu({ id: "new" }),
      makeJutsu({ id: "owned" }),
      makeJutsu({ id: "favorite" }),
      makeJutsu({ id: "new" }),
      makeJutsu({ id: "evolution", parentJutsuId: "owned" }),
      makeJutsu({ id: "event", jutsuType: "EVENT" }),
      makeJutsu({ id: "ancestor" }),
      makeJutsu({ id: "waiting" }),
      makeJutsu({ id: "too-high", requiredLevel: 90 }),
    ];
    const input = {
      jutsus,
      ownedJutsuIds: new Set(["owned"]),
      waiting: [{ jutsuId: "waiting", level: 1 }],
      evolvedAncestorIds: new Set(["ancestor"]),
      userData,
      masteries,
      filter: ALL,
      favoriteJutsuIds: new Set(["favorite"]),
    };
    expect(ids(getLearnJutsuSections(input))).toEqual([
      ["To learn", ["favorite", "waiting", "new"]],
    ]);
    expect(getLearnJutsuSections({ ...input, jutsus: [] })).toEqual([]);
  });
});

describe("the lesson's jutsu", () => {
  it("stands above all sections and nowhere else", () => {
    const row = (jutsuId: string) => ({ jutsuId });
    const pinned = {
      key: "lesson" as const,
      title: "Your first jutsu",
      rows: [row("b")],
    };
    expect(
      pinLessonJutsu(
        [
          { key: "stronger", title: "Gets stronger", rows: [row("b")] },
          { key: "learn", title: "To learn", rows: [row("a"), row("b")] },
        ],
        row("b"),
      ),
    ).toEqual([pinned, { key: "learn", title: "To learn", rows: [row("a")] }]);
    expect(pinLessonJutsu([], row("b"))).toEqual([pinned]);
  });
});
