import { describe, expect, it, vi } from "bun:test";
import type { UserRole } from "@/drizzle/constants";
import { aiRouter } from "@/server/api/routers/ai";
import { bloodlineRouter } from "@/server/api/routers/bloodline";
import { itemRouter } from "@/server/api/routers/item";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { questsRouter } from "@/server/api/routers/quests";
import { sageModeRouter } from "@/server/api/routers/sageMode";
import { canViewContentDefinition } from "@/utils/permissions";
import { deferred } from "../../../setup/deferred";
import { resolverOf } from "../../../setup/testDatabase";

type Viewer = {
  role: UserRole;
  playsAsPlayer?: boolean;
  bloodlineId?: string | null;
  sageModeId?: string | null;
} | null;

/** One definition row per table, as `findFirst` returns it, and the viewer's account. */
const database = (definition: { id: string; hidden: boolean }, viewer: Viewer) => {
  const findDefinition = vi.fn().mockResolvedValue({
    ...definition,
    name: "Definition",
    questType: "mission",
    content: { objectives: [] },
    effects: [],
  });
  const findViewer = vi.fn().mockResolvedValue(viewer ?? undefined);
  return {
    drizzle: {
      query: {
        jutsu: { findFirst: findDefinition },
        item: { findFirst: findDefinition },
        bloodline: { findFirst: findDefinition },
        sageMode: { findFirst: findDefinition },
        quest: { findFirst: findDefinition },
        userData: { findFirst: findViewer },
      },
    },
    findViewer,
  };
};

const getters = {
  "jutsu.get": resolverOf(jutsuRouter.get),
  "item.get": resolverOf(itemRouter.get),
  "item.getItemWithCraftingRequirements": resolverOf(
    itemRouter.getItemWithCraftingRequirements,
  ),
  "bloodline.get": resolverOf(bloodlineRouter.get),
  "sageMode.get": resolverOf(sageModeRouter.get),
  "quests.get": resolverOf(questsRouter.get),
} as const;

type Getter = keyof typeof getters;

/** Resolve a getter, folding a NOT_FOUND rejection into the same `null` a missing row gives. */
const open = async (
  getter: Getter,
  definition: { id: string; hidden: boolean },
  viewer: Viewer,
  userId: string | null = viewer ? "viewer" : null,
) => {
  const { drizzle } = database(definition, viewer);
  const resolve = getters[getter] as (options: {
    ctx: object;
    input: { id: string };
  }) => Promise<unknown>;
  try {
    return (
      (await resolve({ ctx: { drizzle, userId }, input: { id: definition.id } })) ??
      null
    );
  } catch (error) {
    if ((error as { code?: string }).code === "NOT_FOUND") return null;
    throw error;
  }
};

const allGetters = Object.keys(getters) as Getter[];

describe("content definitions by id", () => {
  it.each(allGetters)(
    "%s serves a released definition to a signed-out visitor",
    async (getter) => {
      expect(await open(getter, { id: "released", hidden: false }, null)).toMatchObject(
        {
          id: "released",
        },
      );
    },
  );

  it.each(allGetters)(
    "%s hides an unreleased definition from a signed-out visitor",
    async (getter) => {
      expect(await open(getter, { id: "draft", hidden: true }, null)).toBeNull();
    },
  );

  it.each(allGetters)(
    "%s hides an unreleased definition from a player",
    async (getter) => {
      expect(
        await open(getter, { id: "draft", hidden: true }, { role: "USER" }),
      ).toBeNull();
    },
  );

  it.each(allGetters)(
    "%s hides an unreleased definition from moderators",
    async (getter) => {
      expect(
        await open(getter, { id: "draft", hidden: true }, { role: "MODERATOR" }),
      ).toBeNull();
    },
  );

  it.each(allGetters)(
    "%s serves an unreleased definition to content editors",
    async (getter) => {
      expect(
        await open(getter, { id: "draft", hidden: true }, { role: "CONTENT" }),
      ).toMatchObject({ id: "draft" });
    },
  );

  it.each(allGetters)(
    "%s serves an unreleased definition to editors who play as a player",
    async (getter) => {
      // Editors load drafts by their own role, as the content editors do.
      expect(
        await open(
          getter,
          { id: "draft", hidden: true },
          { role: "HEAD_CONTENT", playsAsPlayer: true },
        ),
      ).toMatchObject({ id: "draft" });
    },
  );

  it("serves a hidden bloodline to the character wearing it", async () => {
    const viewer = { role: "USER" as const, bloodlineId: "draft", sageModeId: null };
    expect(
      await open("bloodline.get", { id: "draft", hidden: true }, viewer),
    ).toMatchObject({ id: "draft" });
    expect(
      await open("bloodline.get", { id: "other", hidden: true }, viewer),
    ).toBeNull();
  });

  it("serves a hidden sage mode to the character wearing it", async () => {
    const viewer = { role: "USER" as const, bloodlineId: null, sageModeId: "draft" };
    expect(
      await open("sageMode.get", { id: "draft", hidden: true }, viewer),
    ).toMatchObject({ id: "draft" });
    expect(
      await open("sageMode.get", { id: "other", hidden: true }, viewer),
    ).toBeNull();
  });

  it("skips the viewer lookup for signed-out visitors of bloodlines", async () => {
    const { drizzle, findViewer } = database({ id: "released", hidden: false }, null);
    await resolverOf(bloodlineRouter.get)({
      ctx: { drizzle, userId: null },
      input: { id: "released" },
    } as never);
    expect(findViewer).not.toHaveBeenCalled();
  });
});

/** Released and unreleased rows for every listing, and the viewer's account. */
const relationsDatabase = (viewer: Viewer) => {
  const rows = vi.fn().mockResolvedValue([
    { id: "released", name: "Released", hidden: false },
    { id: "draft", name: "Draft", hidden: true },
  ]);
  const noRows = { where: vi.fn().mockResolvedValue([]) };
  return {
    query: {
      jutsu: { findMany: rows },
      quest: { findMany: rows },
      userData: { findFirst: vi.fn().mockResolvedValue(viewer ?? undefined) },
    },
    select: () => ({ from: () => ({ innerJoin: () => noRows }) }),
  };
};

const relationLists = {
  "ai.getAiRelations": async (drizzle: object, userId: string | null) =>
    (
      (await resolverOf(aiRouter.getAiRelations)({
        ctx: { drizzle, userId },
        input: { aiId: "ai" },
      } as never)) as { questsUsingAi: { id: string }[] }
    ).questsUsingAi,
  "item.getItemRelations": async (drizzle: object, userId: string | null) =>
    (
      (await resolverOf(itemRouter.getItemRelations)({
        ctx: { drizzle, userId },
        input: { itemId: "item" },
      } as never)) as { questsUsingItem: { id: string }[] }
    ).questsUsingItem,
  "jutsu.getLinkedReskins": async (drizzle: object, userId: string | null) =>
    (await resolverOf(jutsuRouter.getLinkedReskins)({
      ctx: { drizzle, userId },
      input: { id: "reskin" },
    } as never)) as { id: string }[],
} as const;

const allRelationLists = Object.keys(relationLists) as (keyof typeof relationLists)[];

describe("reskin parent visibility", () => {
  it.each([
    { role: "USER" as const, playsAsPlayer: false, ids: ["released"] },
    { role: "CONTENT" as const, playsAsPlayer: false, ids: ["released", "draft"] },
    { role: "CONTENT" as const, playsAsPlayer: true, ids: ["released"] },
  ])("loads the catalog alongside the viewer's content permission", async (viewer) => {
    const account = deferred<Viewer>();
    const drizzle = relationsDatabase(viewer);
    drizzle.query.userData.findFirst.mockReturnValue(account.promise);
    const pending = resolverOf(jutsuRouter.getReskinParents)({
      ctx: { drizzle, userId: "viewer" },
      input: undefined,
    } as never);
    const catalogStarted = drizzle.query.jutsu.findMany.mock.calls.length;
    account.resolve(viewer);
    const rows = (await pending) as { id: string; hidden?: boolean }[];
    expect(catalogStarted).toBe(1);
    expect(rows.map((entry) => entry.id)).toEqual([...viewer.ids]);
    expect(rows.every((entry) => !("hidden" in entry))).toBe(true);
  });
});

describe("content listed through relations", () => {
  it.each(allRelationLists)(
    "%s lists only released entries to visitors and players",
    async (list) => {
      for (const viewer of [null, { role: "USER" as const }]) {
        const ids = (
          await relationLists[list](relationsDatabase(viewer), viewer ? "viewer" : null)
        ).map((entry) => entry.id);
        expect(ids).toEqual(["released"]);
      }
    },
  );

  it.each(allRelationLists)(
    "%s lists unreleased entries to content editors",
    async (list) => {
      const ids = (
        await relationLists[list](relationsDatabase({ role: "CONTENT" }), "viewer")
      ).map((entry) => entry.id);
      expect(ids).toEqual(["released", "draft"]);
    },
  );
});

describe("canViewContentDefinition", () => {
  it("opens released definitions to everyone", () => {
    expect(canViewContentDefinition({ hidden: false }, "USER")).toBe(true);
  });

  it("opens unreleased definitions to content editors and their wearer only", () => {
    expect(canViewContentDefinition({ hidden: true }, "USER")).toBe(false);
    expect(canViewContentDefinition({ hidden: true }, "MODERATOR")).toBe(false);
    expect(canViewContentDefinition({ hidden: true }, "CONTENT")).toBe(true);
    expect(canViewContentDefinition({ hidden: true }, "USER", true)).toBe(true);
  });
});
