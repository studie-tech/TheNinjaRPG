import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { FED_JUTSU_LOADOUTS_BASE } from "@/drizzle/constants";
import { jutsuLoadout, userJutsu } from "@/drizzle/schema";
import * as jutsuRequirements from "@/libs/jutsuRequirements";
import { exportJutsuLoadout } from "@/libs/loadout";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { resetServerModuleStubs, stubProfile } from "../../../../setup/serverModules";
import { callerForDatabase } from "../../../../setup/testDatabase";

/** Exercise resolver guards with deterministic fixture reads and observable attempted writes. */
const setup = () => {
  const user = {
    userId: "recipient",
    role: "USER",
    federalStatus: "GOLD",
    staffAccount: false,
    jutsuLoadout: "active",
    items: [],
    titles: [],
    userSkills: [],
  };
  const loadouts = [
    {
      id: "active",
      userId: user.userId,
      name: "Keep this name",
      hotkeys: { a: "t" },
      customAi: true,
      aiProfile: { id: "ai-active" },
      jutsuIds: ["old"],
      createdAt: new Date(0),
    },
    {
      id: "inactive",
      userId: user.userId,
      name: "Other",
      hotkeys: { a: "q" },
      customAi: false,
      aiProfile: { id: "ai-inactive" },
      jutsuIds: ["old"],
      createdAt: new Date(1),
    },
  ];
  const owned = ["a", "b", "old"].map((id) => ({
    UserJutsu: {
      id: `inventory-${id}`,
      userId: user.userId,
      jutsuId: id,
      level: 10,
      equipped: id === "old",
      reskinId: null,
    },
    Jutsu: {
      id,
      name: id,
      image: `/${id}.webp`,
      hidden: false,
      effects: [],
      jutsuType: "NORMAL",
      parentJutsuId: null,
    },
    Bloodline: null,
    JutsuReskin: null,
    parentJutsu: null,
  }));
  stubProfile("fetchUpdatedUser", (async () => ({ user })) as never);
  const execute = vi.fn(async (_query: unknown) => ({ rowsAffected: 1 }));
  const confirm = vi.fn(
    async (): Promise<Array<{ id: string; jutsuId: string | null }>> =>
      owned
        .filter((entry) => entry.UserJutsu.equipped)
        .map((entry) => ({ id: "active", jutsuId: entry.UserJutsu.jutsuId })),
  );
  const database = {
    query: {
      jutsuLoadout: { findMany: async () => loadouts },
      jutsu: { findMany: async () => owned.map((entry) => entry.Jutsu) },
    },
    select: () => {
      let source: unknown;
      const builder = {
        from: (table: unknown) => {
          source = table;
          return builder;
        },
        innerJoin: (..._args: unknown[]) => builder,
        leftJoin: (..._args: unknown[]) => builder,
        where: (..._args: unknown[]) => builder,
        orderBy: (..._args: unknown[]) => builder,
        limit: (..._args: unknown[]) => builder,
        then: (resolve: (rows: unknown[]) => unknown) =>
          (source === jutsuLoadout
            ? confirm()
            : Promise.resolve(source === userJutsu ? owned : [])
          ).then(resolve),
      };
      return builder;
    },
    execute,
  };
  const caller = callerForDatabase(jutsuRouter, user.userId, database as never);
  const input = { loadoutId: "active", text: exportJutsuLoadout(["b", "a"]) };
  /** Require a successful preview for comparison and replacement tests. */
  const preview = async (request = input) => {
    const result = await caller.previewJutsuLoadout(request);
    if (!result.success) throw new Error(result.message);
    return result.preview;
  };
  /** Bind the replacement to the fingerprint returned for this exact request. */
  const previewInput = async (request = input) => ({
    ...request,
    previewToken: (await preview(request)).token,
  });
  return {
    user,
    loadouts,
    owned,
    execute,
    confirm,
    caller,
    input,
    preview,
    previewInput,
  };
};

beforeEach(() => {
  vi.spyOn(jutsuRequirements, "calcJutsuEquipLimit").mockReturnValue(10);
  vi.spyOn(jutsuRequirements, "canUseJutsu").mockReturnValue(true);
});
afterEach(() => {
  resetServerModuleStubs();
  vi.restoreAllMocks();
});

describe("ordinary jutsu loadout sharing endpoints", () => {
  it("previews without writing and keeps order", async () => {
    const test = setup();
    const result = await test.preview();
    expect(result.jutsuIds).toEqual(["b", "a"]);
    expect(result.destination).toEqual(test.loadouts[0]!);
    test.owned.reverse();
    expect((await test.preview()).token).toBe(result.token);
    expect(test.execute).not.toHaveBeenCalled();
  });

  it("only sends visible comparison art with the recipient's reskins", async () => {
    const test = setup();
    Object.assign(test.owned[0]!, {
      JutsuReskin: { name: "Custom", image: "/custom.webp" },
    });
    const input = { ...test.input, text: exportJutsuLoadout(["a"]) };
    const result = await test.preview(input);
    expect(result.owned).toEqual([
      { id: "inventory-a", jutsuId: "a", name: "Custom", image: "/custom.webp" },
      { id: "inventory-old", jutsuId: "old", name: "old", image: "/old.webp" },
    ]);
    test.owned[0]!.Jutsu.hidden = true;
    test.owned[2]!.Jutsu.hidden = true;
    const hidden = await test.preview(input);
    expect(hidden.owned).toEqual([]);
    expect(JSON.stringify(hidden)).not.toContain("Custom");
  });

  it("rejects malformed text as a recoverable outcome", async () => {
    const test = setup();
    expect(
      (await test.caller.previewJutsuLoadout({ ...test.input, text: "invalid" }))
        .success,
    ).toBe(false);
    expect(test.execute).not.toHaveBeenCalled();
  });

  it("rejects a foreign or no longer allowed destination", async () => {
    const test = setup();
    expect(
      (
        await test.caller.previewJutsuLoadout({
          ...test.input,
          loadoutId: "someone-else",
        })
      ).success,
    ).toBe(false);
    test.user.federalStatus = "NONE";
    while (test.loadouts.length <= FED_JUTSU_LOADOUTS_BASE) {
      test.loadouts.push({ ...test.loadouts[0]!, id: `extra-${test.loadouts.length}` });
    }
    expect(
      (
        await test.caller.previewJutsuLoadout({
          ...test.input,
          loadoutId: test.loadouts[FED_JUTSU_LOADOUTS_BASE]!.id,
        })
      ).success,
    ).toBe(false);
    expect(test.execute).not.toHaveBeenCalled();
  });

  it("allows importing when only one destination exists", async () => {
    const test = setup();
    test.user.federalStatus = "NONE";
    test.loadouts.splice(1);
    expect(
      (await test.caller.importJutsuLoadout(await test.previewInput())).success,
    ).toBe(true);
    expect(test.execute).toHaveBeenCalledTimes(1);
  });

  it.each(["active", "inactive"])(
    "submits one atomic replacement for %s",
    async (loadoutId) => {
      const test = setup();
      const original = structuredClone(test.owned);
      const request = { ...test.input, loadoutId };
      const { token, activeId, destination } = await test.preview(request);
      expect(activeId).toBe("active");
      expect(destination.id).toBe(loadoutId);
      const input = { ...request, previewToken: token };
      expect((await test.caller.importJutsuLoadout(input)).success).toBe(true);
      expect(test.execute).toHaveBeenCalledTimes(1);
      expect(test.loadouts.find((entry) => entry.id === loadoutId)?.name).toBe(
        loadoutId === "active" ? "Keep this name" : "Other",
      );
      expect(test.owned).toEqual(original);
    },
  );

  it("leaves the destination unchanged when nothing is usable", async () => {
    const test = setup();
    const input = await test.previewInput({
      ...test.input,
      text: exportJutsuLoadout(["unknown"]),
    });
    const result = await test.caller.importJutsuLoadout(input);
    expect(result.success).toBe(false);
    expect(result.message).toContain("No usable");
    expect(test.execute).not.toHaveBeenCalled();
  });

  it.each([
    "eligibility",
    "destination",
    "active selection",
    "destination ownership",
    "hotkeys",
    "inventory ID",
  ])("requires a new preview after changed %s", async (change) => {
    const test = setup();
    const input = await test.previewInput();
    if (change === "eligibility")
      vi.spyOn(jutsuRequirements, "canUseJutsu").mockReturnValue(false);
    if (change === "destination") test.loadouts[0]!.jutsuIds = ["concurrent-edit"];
    if (change === "destination ownership") test.owned.pop();
    if (change === "hotkeys") test.loadouts[0]!.hotkeys = { a: "q" };
    if (change === "inventory ID") test.owned[0]!.UserJutsu.id = "relearned";
    if (change === "active selection") test.user.jutsuLoadout = "inactive";
    const result = await test.caller.importJutsuLoadout(input);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Preview again");
    expect(test.execute).not.toHaveBeenCalled();
  });

  it("reports a lost write guard without claiming success", async () => {
    const test = setup();
    const input = await test.previewInput();
    test.execute.mockResolvedValue({ rowsAffected: 0 });
    const result = await test.caller.importJutsuLoadout(input);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Preview again");
  });

  it.each(["active", "inactive"])(
    "confirms an unchanged %s loadout without writing",
    async (loadoutId) => {
      const test = setup();
      const input = await test.previewInput({
        loadoutId,
        text: exportJutsuLoadout(["old"]),
      });
      const result = await test.caller.importJutsuLoadout(input);
      expect(result).toEqual({ success: true, message: "Loadout already matches" });
      expect(test.confirm).toHaveBeenCalledTimes(1);
      expect(test.execute).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["changed snapshot", []],
    ["missing equipment", [{ id: "active", jutsuId: null }]],
    ["replaced equipment", [{ id: "active", jutsuId: "a" }]],
    [
      "extra equipment",
      [
        { id: "active", jutsuId: "old" },
        { id: "active", jutsuId: "a" },
      ],
    ],
  ])("requires a new preview for a no-op with %s", async (_change, current) => {
    const test = setup();
    const input = await test.previewInput({
      ...test.input,
      text: exportJutsuLoadout(["old"]),
    });
    test.confirm.mockResolvedValue(current);
    const result = await test.caller.importJutsuLoadout(input);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Preview again");
    expect(test.confirm).toHaveBeenCalledTimes(1);
    expect(test.execute).not.toHaveBeenCalled();
  });
});
