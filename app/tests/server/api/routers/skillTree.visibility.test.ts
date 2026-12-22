import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import type { SQL } from "drizzle-orm";
import { MySqlDialect, QueryBuilder } from "drizzle-orm/mysql-core";
import { type UserRole, UserRoles } from "@/drizzle/constants";
import { actionLog } from "@/drizzle/schema";
import * as socials from "@/libs/socials";
import { dataRouter } from "@/server/api/routers/data";
import { skillTreeRouter } from "@/server/api/routers/skillTree";
import { canAccessHiddenSkillTree } from "@/utils/permissions";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import { resolverOf } from "../../../setup/testDatabase";

const excluded: UserRole[] = [
  "USER",
  "MODERATOR",
  "MODERATOR-ADMIN",
  "HEAD_MODERATOR",
  "JR_MODERATOR",
];
const folders = [
  { id: "visible", name: "Visible", image: "", hidden: false },
  { id: "hidden", name: "Hidden", image: "", hidden: true },
] as const;
const skill = (
  id: string,
  hidden = false,
  folder: { id: string; name: string; image: string; hidden: boolean } = folders[0],
) => ({
  id,
  name: id,
  image: `${id}.webp`,
  hidden,
  folder,
  folderId: folder.id,
  skillType: "DEFAULT",
  costSkillPoints: 2,
  tier: 1,
  effects: [],
  requiredSkillIds: [] as string[],
  restrictedSkillIds: [] as string[],
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

beforeEach(() => {
  // Resolver tests must never deliver fixture updates to the configured Discord webhook.
  vi.spyOn(socials, "callDiscordContent").mockResolvedValue(undefined);
});

afterEach(() => {
  resetServerModuleStubs();
  vi.restoreAllMocks();
});

// Exercise the actual query/mutation resolvers with an explicit authenticated context.
// Middleware and database transport are outside these visibility policy tests.
const invoke = async (
  name: keyof typeof skillTreeRouter._def.procedures,
  drizzle: object,
  input?: unknown,
  userId: string | null = "viewer",
) => {
  return resolverOf(skillTreeRouter[name])({
    ctx: { drizzle, userId },
    input: input as never,
  }) as Promise<unknown>;
};

const setup = (role: UserRole | null, playsAsPlayer = false) => {
  const user = role
    ? { role, playsAsPlayer, username: "staff-fixture", skillPoints: 10 }
    : null;
  stubProfile("fetchUpdatedUser", async () => ({ user }));
  const skills = [
    skill("public"),
    skill("secret", true),
    skill("folder-secret", false, folders[1]),
  ];
  const owned = [
    { id: "owned", skillId: "secret", activated: false, skill: skills[1]! },
  ];
  const write = vi.fn().mockResolvedValue({ rowsAffected: 1 });
  const set = vi.fn(() => ({ where: write }));
  const queryBuilder = new QueryBuilder();
  const drizzle = {
    select: queryBuilder.select.bind(queryBuilder),
    query: {
      userData: { findFirst: vi.fn().mockResolvedValue(user) },
      bloodline: { findFirst: vi.fn().mockResolvedValue(null) },
      skillTree: {
        findMany: vi
          .fn()
          .mockImplementation((options) =>
            Promise.resolve(
              options?.where &&
                new MySqlDialect()
                  .sqlToQuery(options.where)
                  .sql.includes("JSON_CONTAINS")
                ? []
                : skills,
            ),
          ),
        findFirst: vi.fn().mockResolvedValue(skills[1]),
      },
      skillTreeFolder: {
        findMany: vi.fn().mockResolvedValue(folders),
        findFirst: vi.fn().mockResolvedValue(folders[0]),
      },
      userSkill: { findMany: vi.fn().mockResolvedValue(owned) },
    },
    update: vi.fn(() => ({ set })),
    insert: vi.fn(() => ({ values: vi.fn(() => ({ onDuplicateKeyUpdate: write })) })),
    // A purchased skill is inserted through one guarded INSERT ... SELECT.
    execute: write,
  };
  return { drizzle, skills, owned, write, set, user };
};

describe("skill editor restrictions", () => {
  it.each(["secret", "folder-secret"])(
    "preserves an existing restriction to %s during a description edit",
    async (id) => {
      const { drizzle, skills, set } = setup("MODERATOR-ADMIN");
      const current = skills[0]!;
      current.restrictedSkillIds = [id];
      drizzle.query.skillTree.findFirst.mockResolvedValue(current);
      const data = { ...current, description: "Updated description" };
      expect(await invoke("update", drizzle, { id: current.id, data })).toMatchObject({
        success: true,
      });
      expect(set).toHaveBeenCalledWith(
        expect.objectContaining({
          description: data.description,
          restrictedSkillIds: [id],
        }),
      );
    },
  );

  it("still rejects a prerequisite conflict with a retained hidden restriction", async () => {
    const { drizzle, skills, write } = setup("MODERATOR-ADMIN");
    const current = skills[0]!;
    current.restrictedSkillIds = ["secret"];
    drizzle.query.skillTree.findFirst.mockResolvedValue(current);
    expect(
      await invoke("update", drizzle, {
        id: current.id,
        data: { ...current, tier: 2, requiredSkillIds: ["secret"] },
      }),
    ).toMatchObject({
      success: false,
      message: "A skill cannot be mutually exclusive with a prerequisite.",
    });
    expect(write).not.toHaveBeenCalled();
  });

  it("allows independent skills to restrict each other", async () => {
    const { drizzle, skills } = setup("OWNER");
    const current = skills[0]!;
    drizzle.query.skillTree.findFirst.mockResolvedValue(current);
    expect(
      await invoke("update", drizzle, {
        id: current.id,
        data: { ...current, restrictedSkillIds: ["secret"] },
      }),
    ).toMatchObject({ success: true });
    expect(drizzle.update).toHaveBeenCalledTimes(1);
  });
  it.each(["self", "hidden", "hidden folder", "duplicate", "missing"] as const)(
    "rejects a %s target",
    async (kind) => {
      const { drizzle, skills, write } = setup("MODERATOR-ADMIN");
      const current = skills[0]!;
      skills.push(skill("other"));
      const ids = {
        self: ["public"],
        hidden: ["secret"],
        "hidden folder": ["folder-secret"],
        duplicate: ["other", "other"],
        missing: ["absent"],
      }[kind];
      drizzle.query.skillTree.findFirst.mockResolvedValue(current);
      expect(
        await invoke("update", drizzle, {
          id: current.id,
          data: { ...current, restrictedSkillIds: ids },
        }),
      ).toMatchObject({
        success: false,
        message: expect.stringContaining("Choose distinct"),
      });
      expect(write).not.toHaveBeenCalled();
    },
  );

  it.each(["direct", "indirect", "reverse", "middle", "siblings"])(
    "rejects a %s prerequisite conflict",
    async (kind) => {
      const { drizzle, skills, write } = setup("OWNER");
      const a = { ...skill("A"), tier: 3, requiredSkillIds: ["B"] };
      const b = { ...skill("B"), tier: 2, requiredSkillIds: ["C"] };
      const c = skill("C");
      skills.push(a, b, c);
      const current = kind === "reverse" ? c : kind === "middle" ? b : a;
      const draft = structuredClone(current);
      draft.restrictedSkillIds = [
        kind === "direct" ? "B" : kind === "reverse" ? "A" : "C",
      ];
      if (kind === "middle") {
        a.restrictedSkillIds = ["C"];
        b.requiredSkillIds = [];
        draft.restrictedSkillIds = [];
      }
      if (kind === "siblings") {
        b.requiredSkillIds = [];
        b.restrictedSkillIds = ["C"];
        draft.requiredSkillIds = ["B", "C"];
        draft.restrictedSkillIds = [];
      }
      drizzle.query.skillTree.findFirst.mockResolvedValue(current);
      expect(
        await invoke("update", drizzle, { id: current.id, data: draft }),
      ).toMatchObject({
        success: false,
        message: "A skill cannot be mutually exclusive with a prerequisite.",
      });
      expect(write).not.toHaveBeenCalled();
    },
  );

  it("blocks deletion when another skill restricts this one", async () => {
    const { drizzle, skills, write } = setup("OWNER");
    Object.assign(drizzle.query, {
      item: { findMany: vi.fn().mockResolvedValue([]) },
      jutsu: { findMany: vi.fn().mockResolvedValue([]) },
    });
    drizzle.query.userSkill.findMany.mockResolvedValue([]);
    drizzle.query.skillTree.findFirst.mockResolvedValue(skills[0]);
    drizzle.query.skillTree.findMany.mockImplementation(({ where }) => {
      const query = new MySqlDialect().sqlToQuery(where);
      return Promise.resolve(
        query.sql.includes("restrictedSkillIds") &&
          query.params.includes(JSON.stringify("public"))
          ? [{ id: "other" }]
          : [],
      );
    });
    expect(await invoke("delete", drizzle, { id: "public" })).toMatchObject({
      success: false,
      message: expect.stringContaining("restrictions"),
    });
    expect(write).not.toHaveBeenCalled();
  });
});

describe("hidden skill-tree permissions", () => {
  it.each([
    { role: "MODERATOR-ADMIN", hidden: true, allowed: false },
    { role: "MODERATOR-ADMIN", hidden: false, allowed: true },
    { role: "CONTENT", hidden: true, allowed: true },
  ] as const)(
    "guards folder writes for $role with hidden=$hidden",
    async ({ role, hidden, allowed }) => {
      const { drizzle } = setup(role);
      const data = { name: "Folder", hidden };

      expect(await invoke("createFolder", drizzle, data)).toMatchObject(
        allowed
          ? { success: true }
          : {
              success: false,
              message: "You are not authorized to create hidden folders",
            },
      );
      expect(drizzle.insert).toHaveBeenCalledTimes(allowed ? 1 : 0);

      expect(
        await invoke("updateFolder", drizzle, { id: "visible", data }),
      ).toMatchObject(
        allowed
          ? { success: true }
          : { success: false, message: "You are not authorized to hide folders" },
      );
      expect(drizzle.update).toHaveBeenCalledTimes(allowed ? 1 : 0);
    },
  );

  it("saves a folder only while it keeps the visibility the guard read", async () => {
    const { drizzle, write } = setup("MODERATOR-ADMIN");
    const data = { name: "Folder", hidden: false };

    expect(
      await invoke("updateFolder", drizzle, { id: "visible", data }),
    ).toMatchObject({ success: true });
    const where = new MySqlDialect().sqlToQuery(write.mock.calls[0]![0] as SQL);
    expect(where.sql).toContain("`SkillTreeFolder`.`hidden` = ?");
    expect(where.params).toEqual(["visible", false]);

    // A folder hidden after the opening read no longer matches, so the save stops.
    write.mockResolvedValueOnce({ rowsAffected: 0 });
    expect(
      await invoke("updateFolder", drizzle, { id: "visible", data }),
    ).toMatchObject({
      success: false,
      message: "Folder changed. Refresh and try again",
    });
  });

  it("returns the database page without applying the offset a second time", async () => {
    const { drizzle, skills } = setup("USER");
    drizzle.query.skillTree.findMany.mockResolvedValue([skills[0]!]);

    expect(await invoke("getAll", drizzle, { limit: 1, cursor: 2 })).toEqual({
      data: [skills[0]!],
      nextCursor: 3,
    });
    expect(drizzle.query.skillTree.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 1, offset: 2 }),
    );
  });

  it.each([
    { role: "USER", source: "public" },
    { role: "CONTENT", source: "secret" },
  ] as const)(
    "returns outgoing restrictions visible to $role without reading targets",
    async ({ role, source }) => {
      const { drizzle, skills, owned } = setup(role);
      const active = skills.find((entry) => entry.id === source)!;
      active.restrictedSkillIds = ["blocked"];
      owned[0] = { id: "owned", skillId: active.id, activated: true, skill: active };

      expect(await invoke("getUserSkills", drizzle)).toMatchObject({
        skills: owned,
        activatedSkillIds: [active.id],
        blockedSkillIds: [],
      });
      expect(drizzle.query.skillTree.findMany).not.toHaveBeenCalled();
    },
  );

  it.each(["secret", "folder-secret"])(
    "returns activated prerequisite IDs without exposing %s details",
    async (prerequisiteId) => {
      const { drizzle, skills, owned } = setup("USER");
      const prerequisite = skills.find((entry) => entry.id === prerequisiteId)!;
      owned[0]!.skillId = prerequisite.id;
      owned[0]!.skill = prerequisite;
      owned[0]!.activated = true;
      const visibleSkill = skills[0]!;
      visibleSkill.requiredSkillIds = [prerequisite.id];
      const blocked = skill("blocked");
      const unowned = { ...skill("unowned"), skillType: "SPECIAL" };
      prerequisite.restrictedSkillIds = [
        blocked.id,
        "secret",
        "folder-secret",
        unowned.id,
      ];
      drizzle.query.skillTree.findMany.mockResolvedValueOnce([
        blocked,
        skills[1],
        skills[2],
        unowned,
      ]);

      expect(await invoke("getUserSkills", drizzle)).toEqual({
        skills: [],
        activatedSkillIds: [prerequisite.id],
        blockedSkillIds: [blocked.id],
        activatedSkillCount: 1,
        usedSkillPoints: prerequisite.costSkillPoints,
      });

      // The same prerequisite must also satisfy the purchase endpoint.
      drizzle.query.skillTree.findFirst.mockResolvedValue(visibleSkill);
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: visibleSkill.id }),
      ).toMatchObject({
        success: true,
        purchasedSkill: {
          skillId: visibleSkill.id,
          activated: true,
          skill: visibleSkill,
        },
      });

      owned[0]!.activated = false;
      expect(await invoke("getUserSkills", drizzle)).toEqual({
        skills: [],
        activatedSkillIds: [],
        blockedSkillIds: [],
        activatedSkillCount: 0,
        usedSkillPoints: 0,
      });
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: visibleSkill.id }),
      ).toMatchObject({ success: false, message: "Prerequisites not met" });
    },
  );

  it.each([
    ["create", undefined],
    ["update", { id: "public", data: { requiredSkillIds: [] } }],
    ["delete", { id: "public" }],
    ["createFolder", { name: "Folder", hidden: false }],
    ["updateFolder", { id: "visible", data: { name: "Folder", hidden: false } }],
    ["deleteFolder", { id: "visible" }],
    ["reorderFolders", { folderOrders: [{ id: "visible", order: 1 }] }],
  ] as const)("rejects %s for players before writing", async (name, input) => {
    const { drizzle, write } = setup("USER");
    Object.assign(drizzle.query, {
      item: { findMany: vi.fn().mockResolvedValue([]) },
      jutsu: { findMany: vi.fn().mockResolvedValue([]) },
    });
    expect(await invoke(name, drizzle, input)).toMatchObject({
      success: false,
      message: expect.stringContaining("You are not authorized to"),
    });
    expect(drizzle.insert).not.toHaveBeenCalled();
    expect(drizzle.update).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(socials.callDiscordContent).not.toHaveBeenCalled();
  });

  it("rejects hidden skill creation by moderator-admins before writing", async () => {
    const { drizzle, write } = setup("MODERATOR-ADMIN");

    expect(await invoke("create", drizzle)).toMatchObject({
      success: false,
      message: "You are not authorized to create hidden skills",
    });
    expect(drizzle.insert).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("rejects hiding a visible skill or editing a hidden one", async () => {
    const { drizzle, skills } = setup("MODERATOR-ADMIN");
    const visible = skills[0]!;
    const hidden = skills[1]!;
    const data = { ...visible, hidden: false, folderId: null };

    drizzle.query.skillTree.findFirst.mockResolvedValue(visible);
    expect(
      await invoke("update", drizzle, {
        id: visible.id,
        data: { ...data, hidden: true },
      }),
    ).toMatchObject({
      success: false,
      message: "You are not authorized to hide skills",
    });

    drizzle.query.skillTreeFolder.findFirst.mockResolvedValue(folders[1]);
    expect(
      await invoke("update", drizzle, {
        id: visible.id,
        data: { ...data, folderId: folders[1]!.id },
      }),
    ).toMatchObject({
      success: false,
      message: "You are not authorized to hide skills",
    });

    drizzle.query.skillTree.findFirst.mockResolvedValue(hidden);
    expect(await invoke("update", drizzle, { id: hidden.id, data })).toMatchObject({
      success: false,
      message: "Skill not found",
    });
    expect(drizzle.update).not.toHaveBeenCalled();
    expect(socials.callDiscordContent).not.toHaveBeenCalled();

    drizzle.query.skillTree.findFirst.mockResolvedValue(visible);
    drizzle.query.skillTreeFolder.findFirst.mockResolvedValue(folders[0]);
    expect(await invoke("update", drizzle, { id: visible.id, data })).toMatchObject({
      success: true,
    });
    expect(drizzle.update).toHaveBeenCalledTimes(1);
    expect(drizzle.insert).toHaveBeenCalledTimes(1);
    expect(drizzle.insert).toHaveBeenCalledWith(actionLog);
    expect(socials.callDiscordContent).toHaveBeenCalledTimes(1);
    expect(socials.callDiscordContent).toHaveBeenCalledWith(
      "staff-fixture",
      "public",
      expect.arrayContaining([expect.stringContaining('Updated: {"folderId":null}')]),
      visible.image,
    );
  });

  it.each([
    { role: "MODERATOR-ADMIN", allowed: false },
    { role: "CONTENT", allowed: true },
  ] as const)(
    "guards hidden folders and skills from edits and deletion for $role",
    async ({ role, allowed }) => {
      const { drizzle, skills, write } = setup(role);
      const remove = vi.fn().mockResolvedValue({ rowsAffected: 1 });
      Object.assign(drizzle, { delete: vi.fn(() => ({ where: remove })) });
      Object.assign(drizzle.query, {
        item: { findMany: vi.fn().mockResolvedValue([]) },
        jutsu: { findMany: vi.fn().mockResolvedValue([]) },
      });
      drizzle.query.skillTree.findMany.mockResolvedValue([]);
      drizzle.query.userSkill.findMany.mockResolvedValue([]);
      drizzle.query.skillTreeFolder.findFirst.mockResolvedValue(folders[1]);
      const notFound = (message: string) =>
        allowed ? { success: true } : { success: false, message };

      // Publishing a hidden folder edits a folder this role cannot see.
      expect(
        await invoke("updateFolder", drizzle, {
          id: "hidden",
          data: { name: "Hidden", hidden: false },
        }),
      ).toMatchObject(notFound("Folder not found"));
      expect(drizzle.update).toHaveBeenCalledTimes(allowed ? 1 : 0);
      expect(await invoke("deleteFolder", drizzle, { id: "hidden" })).toMatchObject(
        notFound("Folder not found"),
      );
      for (const hiddenSkill of [skills[1]!, skills[2]!]) {
        drizzle.query.skillTree.findFirst.mockResolvedValue(hiddenSkill);
        expect(await invoke("delete", drizzle, { id: hiddenSkill.id })).toMatchObject(
          notFound("Skill not found"),
        );
      }
      expect(remove).toHaveBeenCalledTimes(allowed ? 3 : 0);
      if (!allowed) {
        expect(write).not.toHaveBeenCalled();
        expect(drizzle.insert).not.toHaveBeenCalled();
        expect(socials.callDiscordContent).not.toHaveBeenCalled();
      }
    },
  );

  it("logs a deleted skill to the audit trail", async () => {
    const { drizzle, skills, user } = setup("CONTENT");
    const remove = vi.fn().mockResolvedValue({ rowsAffected: 1 });
    Object.assign(drizzle, { delete: vi.fn(() => ({ where: remove })) });
    Object.assign(drizzle.query, {
      item: { findMany: vi.fn().mockResolvedValue([]) },
      jutsu: { findMany: vi.fn().mockResolvedValue([]) },
    });
    drizzle.query.userData.findFirst.mockReset();
    drizzle.query.userData.findFirst
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce(null);
    drizzle.query.skillTree.findFirst.mockResolvedValue(skills[0]);
    drizzle.query.skillTree.findMany.mockResolvedValue([]);
    drizzle.query.userSkill.findMany.mockResolvedValue([]);

    expect(await invoke("delete", drizzle, { id: "public" })).toMatchObject({
      success: true,
    });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(drizzle.insert).toHaveBeenCalledTimes(1);
    expect(drizzle.insert).toHaveBeenCalledWith(actionLog);
  });

  it.each([null, ...excluded, "CONTENT", "OWNER"] as (UserRole | null)[])(
    "enforces balance statistics visibility for %s when hidden is omitted or requested",
    async (role) => {
      const { drizzle, skills } = setup(role);
      const resolver = resolverOf(dataRouter.getSkillTreeEffectsBalanceStatistics);
      const allowed = role !== null && !excluded.includes(role);
      const project = ({
        id,
        name,
        costSkillPoints,
        tier,
        effects,
      }: (typeof skills)[number]) => ({
        id,
        name,
        costSkillPoints,
        tier,
        effects,
      });
      expect(
        await resolver({
          ctx: { drizzle, userId: role ? "viewer" : null },
          input: {},
        }),
      ).toEqual((allowed ? skills : [skills[0]!]).map(project));
      expect(drizzle.query.skillTree.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          columns: expect.objectContaining({ hidden: true }),
          with: { folder: { columns: { hidden: true } } },
        }),
      );
      drizzle.query.skillTree.findMany.mockResolvedValue([skills[1]!]);
      expect(
        await resolver({
          ctx: { drizzle, userId: role ? "viewer" : null },
          input: { hidden: true },
        }),
      ).toEqual(allowed ? [project(skills[1]!)] : []);
      if (!role) expect(drizzle.query.userData.findFirst).not.toHaveBeenCalled();
    },
  );

  it.each([null, ...excluded, "CONTENT", "OWNER"] as (UserRole | null)[])(
    "hides hidden skills from usage balance statistics for %s",
    async (role) => {
      const { drizzle, skills } = setup(role);
      const select = vi.fn(() => ({
        from: () => ({
          groupBy: () =>
            Promise.resolve([
              { skillId: "secret", userCount: 3 },
              { skillId: "public", userCount: 2 },
              { skillId: "folder-secret", userCount: 1 },
            ]),
        }),
      }));
      const resolver = resolverOf(dataRouter.getSkillTreeBalanceStatistics);
      const allowed = role !== null && !excluded.includes(role);
      const rows = await resolver({
        ctx: { drizzle: { ...drizzle, select }, userId: role ? "viewer" : null },
        input: { minCount: 1 },
      });
      // Every listed id must resolve through skillTree.get for the same viewer.
      expect(rows.map((row) => row.skillId).sort()).toEqual(
        (allowed ? skills.map((entry) => entry.id) : ["public"]).sort(),
      );
      expect(rows.find((row) => row.skillId === "public")).toMatchObject({
        userCount: 2,
      });
      if (allowed) {
        expect(rows.find((row) => row.skillId === "secret")).toMatchObject({
          userCount: 3,
        });
      }
      for (const row of rows) expect(row).not.toHaveProperty("hidden");
      expect(drizzle.query.skillTree.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ with: { folder: { columns: { hidden: true } } } }),
      );
    },
  );

  it.each([...UserRoles])("defines access for %s", (role) => {
    expect(canAccessHiddenSkillTree(role)).toBe(!excluded.includes(role));
  });

  it.each([undefined, null])("rejects a missing role: %s", (role) => {
    expect(canAccessHiddenSkillTree(role)).toBe(false);
  });

  it.each([...excluded, "CONTENT", "CODER", "OWNER", "EVENT", "BALANCE"] as UserRole[])(
    "applies the same visibility to queries and progress for %s",
    async (role) => {
      const { drizzle, owned, skills } = setup(role);
      const allowed = !excluded.includes(role);
      owned[0]!.activated = true;
      drizzle.query.skillTree.findMany.mockResolvedValue(
        allowed ? skills : [skills[0]!],
      );
      const list = await invoke("getAll", drizzle, { limit: 500 });
      expect(list).toMatchObject({
        data: allowed
          ? [expect.anything(), expect.anything(), expect.anything()]
          : [expect.objectContaining({ id: "public" })],
      });
      const options = drizzle.query.skillTree.findMany.mock.calls[0]![0] as {
        where?: SQL;
        limit: number;
        offset: number;
      };
      expect(options).toMatchObject({ limit: 500, offset: 0 });
      if (allowed) {
        expect(options.where).toBeUndefined();
      } else {
        const query = options.where
          ? new MySqlDialect().sqlToQuery(options.where)
          : { sql: "", params: [] };
        expect(query.sql).toContain("`SkillTree`.`hidden` = ?");
        expect(query.sql).toContain("`SkillTree`.`folderId` is null");
        expect(query.sql).toContain("not in (select");
        expect(query.sql).toContain("`SkillTreeFolder`.`hidden` = ?");
        expect(query.params).toEqual([false, true]);
      }
      drizzle.query.skillTree.findMany.mockResolvedValue(
        allowed ? [owned[0]!.skill] : [],
      );
      expect(
        await invoke("getAll", drizzle, { limit: 500, hidden: true }),
      ).toMatchObject({
        data: allowed ? [expect.objectContaining({ id: "secret" })] : [],
      });
      drizzle.query.skillTree.findMany.mockResolvedValue([
        skill("public"),
        skill("secret", true),
        skill("folder-secret", false, folders[1]),
      ]);
      expect(await invoke("getAllNames", drizzle)).toHaveLength(allowed ? 3 : 1);
      expect(await invoke("get", drizzle, { id: "secret" })).toEqual(
        allowed ? expect.objectContaining({ id: "secret" }) : null,
      );
      expect(
        await invoke("getAllFolders", drizzle, { includeHidden: true }),
      ).toHaveLength(allowed ? 2 : 1);
      expect(
        await invoke("getAllFolders", drizzle, { includeHidden: false }),
      ).toHaveLength(1);
      expect(await invoke("getUserSkills", drizzle)).toMatchObject({
        skills: allowed ? [expect.anything()] : [],
        activatedSkillCount: 1,
        usedSkillPoints: 2,
      });
      expect(await invoke("getFolderStats", drizzle)).toEqual(
        allowed
          ? [
              {
                folderId: "visible",
                folderName: "Visible",
                folderImage: "",
                totalSkills: 2,
                ownedSkills: 1,
              },
              {
                folderId: "hidden",
                folderName: "Hidden",
                folderImage: "",
                totalSkills: 1,
                ownedSkills: 0,
              },
            ]
          : [
              {
                folderId: "visible",
                folderName: "Visible",
                folderImage: "",
                totalSkills: 1,
                ownedSkills: 0,
              },
            ],
      );
    },
  );

  it("does not expose hidden content to anonymous viewers or through pagination", async () => {
    const { drizzle } = setup(null);
    drizzle.query.skillTree.findMany.mockResolvedValue([]);
    expect(
      await invoke("getAll", drizzle, { limit: 1, cursor: 1 }, null),
    ).toMatchObject({ data: [] });
    expect(drizzle.query.skillTree.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 1, offset: 1, where: expect.anything() }),
    );
    expect(
      await invoke("getAllFolders", drizzle, { includeHidden: true }, null),
    ).toHaveLength(1);
    expect(await invoke("get", drizzle, { id: "secret" }, null)).toBeNull();
  });

  it.each([...excluded, "CONTENT", "CODER", "OWNER"] as UserRole[])(
    "guards activation and purchase for %s",
    async (role) => {
      const { drizzle, write } = setup(role);
      const allowed = !excluded.includes(role);
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: "secret" }),
      ).toMatchObject({ success: allowed });
      expect(write).toHaveBeenCalledTimes(allowed ? 1 : 0);
      drizzle.query.userSkill.findMany.mockResolvedValue([]);
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: "secret" }),
      ).toMatchObject({ success: allowed });
      expect(write).toHaveBeenCalledTimes(allowed ? 2 : 0);
    },
  );

  it.each(["CONTENT", "CODER", "OWNER"] as UserRole[])(
    "shows and sells %s staff who play as a regular player only released skills",
    async (role) => {
      const { drizzle, write } = setup(role, true);
      expect(await invoke("getAllNames", drizzle)).toHaveLength(1);
      expect(await invoke("get", drizzle, { id: "secret" })).toBeNull();
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: "secret" }),
      ).toMatchObject({ success: false });
      expect(write).not.toHaveBeenCalled();
    },
  );

  it.each([...excluded])(
    "rejects visible skills inside hidden folders for %s",
    async (role) => {
      const { drizzle, skills, write } = setup(role);
      drizzle.query.skillTree.findFirst.mockResolvedValue(skills[2]);
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: "folder-secret" }),
      ).toMatchObject({ success: false });
      expect(write).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    "blocks linked skills in either direction (reverse: %s)",
    async (reverse) => {
      const { drizzle, skills, owned, write } = setup("OWNER");
      const active = skills[0]!;
      const candidate = skills[1]!;
      (reverse ? active : candidate).restrictedSkillIds = [
        "another",
        reverse ? candidate.id : active.id,
      ];
      owned.push({ id: "active", skillId: active.id, activated: true, skill: active });
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: candidate.id }),
      ).toMatchObject({
        success: false,
        message: expect.stringContaining("conflicts"),
      });
      expect(write).not.toHaveBeenCalled();
      owned.pop();
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: candidate.id }),
      ).toMatchObject({ success: true });
    },
  );

  it.each(["prerequisites", "points", "special", "activated"])(
    "retains the %s guard for authorized staff",
    async (guard) => {
      const { drizzle, skills, owned, write, user } = setup("OWNER");
      if (guard === "prerequisites") skills[1]!.requiredSkillIds = ["missing"];
      if (guard === "points") user!.skillPoints = 0;
      if (guard === "special") {
        skills[1]!.skillType = "SPECIAL";
        drizzle.query.userSkill.findMany.mockResolvedValue([]);
      }
      if (guard === "activated") owned[0]!.activated = true;
      expect(
        await invoke("purchaseSkill", drizzle, { skillId: "secret" }),
      ).toMatchObject({ success: false });
      expect(write).not.toHaveBeenCalled();
    },
  );

  it("allows an authorized owner to activate an unlocked hidden special skill", async () => {
    const { drizzle, skills, write } = setup("CONTENT");
    skills[1]!.skillType = "SPECIAL";
    expect(await invoke("purchaseSkill", drizzle, { skillId: "secret" })).toMatchObject(
      {
        success: true,
      },
    );
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("withholds activation projections when a reset removed the unlocked skill", async () => {
    const { drizzle, write } = setup("CONTENT");
    write.mockResolvedValueOnce({ rowsAffected: 0 });
    expect(await invoke("purchaseSkill", drizzle, { skillId: "secret" })).toEqual({
      success: false,
      message: "Your skills changed. Please try again.",
    });
    expect(write).toHaveBeenCalledTimes(1);
    expect(drizzle.insert).not.toHaveBeenCalled();
  });

  it("counts special skills only after ownership is unlocked", async () => {
    const { drizzle, skills } = setup("OWNER");
    skills[1]!.skillType = "SPECIAL";
    drizzle.query.userSkill.findMany.mockResolvedValue([]);
    expect(await invoke("getFolderStats", drizzle)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          folderId: "visible",
          totalSkills: 1,
          ownedSkills: 0,
        }),
      ]),
    );
  });
});
