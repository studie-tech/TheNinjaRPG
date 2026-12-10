import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
  vi,
} from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  jutsu,
  jutsuReskin,
  staffAudit,
  storeUserIdAlias,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import * as actualModerator from "@/libs/moderator";
import {
  updateJutsuReskinForCreateReskin,
  updateJutsuReskinForUpdateReskin,
} from "@/queries/jutsu";
import { unlinkStaffAuditUser } from "@/queries/staffAudit";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { DELETED_STORE_USER_PREFIX } from "@/server/utils/purchases/storeIdentity";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import type { JutsuReskinUpdateSchema } from "@/validators/jutsu";
import { insertJutsus, insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/**
 * Staff repair player-owned jutsu reskins from the reskin editor: they load and save
 * reskins they do not own, move them to another owner or base jutsu, and decide whether
 * the owner's jutsu uses them. Players keep seeing only their own reskins.
 */
const STAFF = "staff-user";
const OWNER = "owner-user";
const OTHER = "other-user";

const caller = (userId: string) => callerFor(jutsuRouter, userId);

const reskinRow = (patch: Partial<typeof jutsuReskin.$inferInsert> = {}) => ({
  id: "reskin-1",
  userId: OWNER,
  jutsuId: "jutsu-a",
  name: "Fancy Fireball",
  description: "Fancy",
  battleDescription: "Fancy",
  image: "/fancy.png",
  ...patch,
});

const updateData = (patch: Partial<JutsuReskinUpdateSchema> = {}) => ({
  name: "Fancy Fireball",
  description: "Fancy",
  battleDescription: "Fancy",
  image: "/fancy.png",
  username: "Owner",
  jutsuId: "jutsu-a",
  attached: true,
  reason: "Restoring the reskin after a support ticket",
  ...patch,
});

const readReskin = async () => {
  const database = await getTestDatabase();
  const [row] = await database
    .select()
    .from(jutsuReskin)
    .where(eq(jutsuReskin.id, "reskin-1"));
  return row;
};

const readUserJutsu = async (id: string) => {
  const database = await getTestDatabase();
  const [row] = await database.select().from(userJutsu).where(eq(userJutsu.id, id));
  return row;
};

describeWithDatabase("jutsu reskin staff editing against a real MySQL", () => {
  beforeEach(async () => {
    await resetTables(
      storeUserIdAlias,
      staffAudit,
      actionLog,
      jutsuReskin,
      userJutsu,
      jutsu,
      userData,
    );
    await insertUsers([
      { userId: STAFF, username: "Staff", role: "CONTENT" },
      { userId: OWNER, username: "Owner" },
      { userId: OTHER, username: "Other" },
    ] as never);
    await insertJutsus(
      ["jutsu-a", "jutsu-b"].map((id) => ({ id, requiredRank: "GENIN" })),
    );
  });

  describe("getReskin", () => {
    it("lets staff load a reskin owned by another user, with its attachment state", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow());
      await database.insert(userJutsu).values({
        id: "uj-owner-a",
        userId: OWNER,
        jutsuId: "jutsu-a",
        reskinId: "reskin-1",
      });
      const result = await (await caller(STAFF)).getReskin({ reskinId: "reskin-1" });
      expect("success" in result).toBe(false);
      if ("success" in result) return;
      expect(result.id).toBe("reskin-1");
      expect(result.user?.username).toBe("Owner");
      expect(result.attached).toBe(true);
    });

    it("keeps reskins hidden from players who do not own them", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow());
      const result = await (await caller(OTHER)).getReskin({ reskinId: "reskin-1" });
      expect(result).toMatchObject({ success: false, message: "Reskin not found" });
      const own = await (await caller(OWNER)).getReskin({ reskinId: "reskin-1" });
      expect("success" in own).toBe(false);
    });
  });

  describe("updateReskin", () => {
    it.each([false, true])(
      "rejects a reviewed attachment detached by its owner (save attached: %s)",
      async (attached) => {
        const db = await getTestDatabase();
        await db.insert(jutsuReskin).values(reskinRow());
        await db.insert(userJutsu).values({
          id: "owner-copy",
          userId: OWNER,
          jutsuId: "jutsu-a",
          reskinId: "reskin-1",
        });
        vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
          async () => {
            expect(
              (await (await caller(OWNER)).removeReskin({ userJutsuId: "owner-copy" }))
                .success,
            ).toBe(true);
            return { allowUpdate: true, comment: "" };
          },
        );
        const result = await (await caller(STAFF)).updateReskin({
          reskinId: "reskin-1",
          data: updateData({ attached }),
        });
        expect(result.success).toBe(false);
        expect((await readUserJutsu("owner-copy"))?.reskinId).toBeNull();
        expect(
          (await db.query.staffAudit.findMany()).every((row) => row.appliedAt === null),
        ).toBe(true);
      },
    );

    it("rejects a reassignment when the previous owner's reviewed attachment changes", async () => {
      const db = await getTestDatabase();
      await db.insert(jutsuReskin).values(reskinRow({ userId: OTHER }));
      await db.insert(userJutsu).values([
        { id: "old-copy", userId: OTHER, jutsuId: "jutsu-a", reskinId: "reskin-1" },
        { id: "target-copy", userId: OWNER, jutsuId: "jutsu-a" },
      ]);
      vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
        async () => {
          expect(
            (await (await caller(OTHER)).removeReskin({ userJutsuId: "old-copy" }))
              .success,
          ).toBe(true);
          return { allowUpdate: true, comment: "" };
        },
      );
      const result = await (await caller(STAFF)).updateReskin({
        reskinId: "reskin-1",
        data: updateData(),
      });
      expect(result.success).toBe(false);
      expect((await readReskin())?.userId).toBe(OTHER);
      expect((await readUserJutsu("target-copy"))?.reskinId).toBeNull();
      expect(
        (await db.query.staffAudit.findMany()).every((row) => row.appliedAt === null),
      ).toBe(true);
    });

    it.each([false, true])(
      "rejects an attached save if its required copy is forgotten (already attached: %s)",
      async (alreadyAttached) => {
        const db = await getTestDatabase();
        await db
          .insert(jutsuReskin)
          .values(reskinRow({ userId: alreadyAttached ? OWNER : OTHER }));
        await db.insert(userJutsu).values({
          id: "required-copy",
          userId: OWNER,
          jutsuId: "jutsu-a",
          reskinId: alreadyAttached ? "reskin-1" : null,
        });
        vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
          async () => {
            await db.delete(userJutsu).where(eq(userJutsu.id, "required-copy"));
            return { allowUpdate: true, comment: "" };
          },
        );
        const before = await readReskin();
        const result = await (await caller(STAFF)).updateReskin({
          reskinId: "reskin-1",
          data: updateData({ name: "Changed" }),
        });
        expect(result.success).toBe(false);
        expect(await readReskin()).toEqual(before);
        expect(
          (await db.query.staffAudit.findMany()).every((row) => row.appliedAt === null),
        ).toBe(true);
      },
    );

    it.each([false, true])(
      "advances reskin revisions with a frozen clock and rejects stale assignments (owner edit: %s)",
      async (ownerEdit) => {
        const db = await getTestDatabase();
        const clock = new Date("2030-01-01T12:00:00Z");
        await db.insert(jutsuReskin).values(reskinRow({ updatedAt: clock }));
        const definition = (await db.query.jutsu.findFirst({
          where: eq(jutsu.id, "jutsu-a"),
        }))!;
        const before = { ...(await readReskin())!, jutsu: definition };
        const receipt = async () => {
          const id = await prepareStaffAudit(db, {
            actorId: STAFF,
            targetId: OWNER,
            kind: "RESKIN_GRANT",
            changes: [],
          });
          if (!id) throw new Error("Missing receipt");
          return { target: id, previous: id };
        };
        const first = await receipt();
        const second = await receipt();
        setSystemTime(clock);
        try {
          const save = (receipts: { target: string; previous: string }) =>
            updateJutsuReskinForUpdateReskin(
              db,
              { userId: OWNER },
              definition,
              updateData(),
              before,
              receipts,
              { attached: false, copy: null, wasAttached: false },
            );
          const initial = ownerEdit
            ? await updateJutsuReskinForCreateReskin(
                db,
                updateData(),
                "/fancy.png",
                before,
              )
            : await save(first);
          expect(initial.rowsAffected).toBeGreaterThan(0);
          expect((await readReskin())!.updatedAt.getTime()).toBeGreaterThan(
            clock.getTime(),
          );
          expect((await save(second)).rowsAffected).toBe(0);
        } finally {
          setSystemTime();
        }
      },
    );

    it.each(["jutsu-a", "jutsu-b"])(
      "rejects a reassignment when definition %s becomes hidden",
      async (definitionId) => {
        const db = await getTestDatabase();
        await db.update(jutsu).set({ hidden: false });
        await db
          .insert(jutsuReskin)
          .values(reskinRow({ userId: OTHER, jutsuId: "jutsu-b" }));
        await db
          .insert(userJutsu)
          .values({ id: "required-copy", userId: OWNER, jutsuId: "jutsu-a" });
        vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
          async () => {
            await db
              .update(jutsu)
              .set({ hidden: true })
              .where(eq(jutsu.id, definitionId));
            return { allowUpdate: true, comment: "" };
          },
        );
        expect(
          (
            await (
              await caller(STAFF)
            ).updateReskin({ reskinId: "reskin-1", data: updateData() })
          ).success,
        ).toBe(false);
        expect((await readReskin())?.userId).toBe(OTHER);
        expect((await readUserJutsu("required-copy"))?.reskinId).toBeNull();
        expect(
          (await db.query.staffAudit.findMany()).every((row) => row.appliedAt === null),
        ).toBe(true);
      },
    );

    it.each([false, true])(
      "repairs an absent owner's reskin with only the recipient receipt (tombstone: %s)",
      async (tombstone) => {
        const db = await getTestDatabase();
        const formerOwner = "deleted-former-owner";
        await db.insert(jutsuReskin).values(reskinRow({ userId: formerOwner }));
        await db
          .insert(userJutsu)
          .values({ id: "required-copy", userId: OWNER, jutsuId: "jutsu-a" });
        if (tombstone)
          await db.insert(storeUserIdAlias).values({
            oldUserId: formerOwner,
            newUserId: `${DELETED_STORE_USER_PREFIX}retired`,
          });
        expect(
          (
            await (
              await caller(STAFF)
            ).updateReskin({ reskinId: "reskin-1", data: updateData() })
          ).success,
        ).toBe(true);
        expect((await readReskin())?.userId).toBe(OWNER);
        expect((await readUserJutsu("required-copy"))?.reskinId).toBe("reskin-1");
        const receipts = await db.query.staffAudit.findMany();
        expect(receipts).toHaveLength(1);
        expect(receipts[0]).toMatchObject({
          targetId: OWNER,
          appliedAt: expect.any(Date),
        });
        expect(JSON.stringify(receipts)).not.toContain(formerOwner);
      },
    );

    it.each(["reappearance", "rename"])(
      "rejects absent-owner repair after former owner %s",
      async (race) => {
        const db = await getTestDatabase();
        const formerOwner = "absent-former-owner";
        await db.insert(jutsuReskin).values(reskinRow({ userId: formerOwner }));
        await db
          .insert(userJutsu)
          .values({ id: "required-copy", userId: OWNER, jutsuId: "jutsu-a" });
        vi.spyOn(actualModerator, "validateUserUpdateReason").mockImplementation(
          async () => {
            if (race === "reappearance")
              await insertUsers([{ userId: formerOwner, username: "Reappeared" }]);
            else
              await db
                .insert(storeUserIdAlias)
                .values({ oldUserId: formerOwner, newUserId: "renamed-owner" });
            return { allowUpdate: true, comment: "" };
          },
        );
        expect(
          (
            await (
              await caller(STAFF)
            ).updateReskin({ reskinId: "reskin-1", data: updateData() })
          ).success,
        ).toBe(false);
        expect((await readReskin())?.userId).toBe(formerOwner);
        expect((await readUserJutsu("required-copy"))?.reskinId).toBeNull();
        expect(
          (await db.query.staffAudit.findMany()).every((row) => row.appliedAt === null),
        ).toBe(true);
      },
    );

    it("repoints an orphaned reskin without disclosing its missing definition", async () => {
      const db = await getTestDatabase();
      await db
        .insert(jutsuReskin)
        .values(reskinRow({ userId: OTHER, jutsuId: "missing-definition" }));
      await db
        .insert(userJutsu)
        .values({ id: "required-copy", userId: OWNER, jutsuId: "jutsu-a" });
      expect(
        (
          await (
            await caller(STAFF)
          ).updateReskin({ reskinId: "reskin-1", data: updateData() })
        ).success,
      ).toBe(true);
      expect((await readReskin())?.jutsuId).toBe("jutsu-a");
      expect((await readUserJutsu("required-copy"))?.reskinId).toBe("reskin-1");
      const old = (await db.query.staffAudit.findMany()).find(
        (row) => row.targetId === OTHER,
      );
      expect(old?.assets[0]?.definitionId).toHaveLength(64);
      expect(old?.assets[0]?.name).toBeUndefined();
      expect(old?.appliedAt).toBeInstanceOf(Date);
    });

    it("redacts both hidden definitions while retaining the reassigned owned copy", async () => {
      const db = await getTestDatabase();
      await db.update(jutsu).set({ hidden: true });
      await db
        .insert(jutsuReskin)
        .values(reskinRow({ userId: OTHER, jutsuId: "jutsu-b" }));
      await db
        .insert(userJutsu)
        .values({ id: "required-copy", userId: OWNER, jutsuId: "jutsu-a" });
      expect(
        (
          await (
            await caller(STAFF)
          ).updateReskin({ reskinId: "reskin-1", data: updateData() })
        ).success,
      ).toBe(true);
      const rows = await db.query.staffAudit.findMany();
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.assets[0]?.definitionId).toHaveLength(64);
        expect(row.assets[0]?.name).toBeUndefined();
        expect(row.appliedAt).toBeInstanceOf(Date);
      }
      expect(rows.find((row) => row.targetId === OWNER)?.assets[0]?.instanceId).toBe(
        "required-copy",
      );
    });

    it("lets staff edit a reskin they do not own", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow());
      const result = await (await caller(STAFF)).updateReskin({
        reskinId: "reskin-1",
        data: updateData({ attached: false }),
      });
      expect(result.success).toBe(true);
      const row = await readReskin();
      expect(row?.userId).toBe(OWNER);
    });

    it("reattaches a detached reskin to the owner's jutsu", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow());
      await database
        .insert(userJutsu)
        .values({ id: "uj-owner-a", userId: OWNER, jutsuId: "jutsu-a" });
      const result = await (await caller(STAFF)).updateReskin({
        reskinId: "reskin-1",
        data: updateData(),
      });
      expect(result.success).toBe(true);
      expect((await readUserJutsu("uj-owner-a"))?.reskinId).toBe("reskin-1");
    });

    it("reassigns the reskin to another user and jutsu, moving the attachment", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow({ userId: OTHER }));
      await database.insert(userJutsu).values([
        { id: "uj-other-a", userId: OTHER, jutsuId: "jutsu-a", reskinId: "reskin-1" },
        { id: "uj-owner-b", userId: OWNER, jutsuId: "jutsu-b" },
      ]);
      const result = await (await caller(STAFF)).updateReskin({
        reskinId: "reskin-1",
        data: updateData({ jutsuId: "jutsu-b" }),
      });
      expect(result.success).toBe(true);
      const row = await readReskin();
      expect(row?.userId).toBe(OWNER);
      expect(row?.jutsuId).toBe("jutsu-b");
      expect((await readUserJutsu("uj-owner-b"))?.reskinId).toBe("reskin-1");
      expect((await readUserJutsu("uj-other-a"))?.reskinId).toBeNull();
      const receipts = await database.query.staffAudit.findMany();
      expect(receipts).toHaveLength(2);
      expect(new Set(receipts.map((row) => row.correlationId)).size).toBe(1);
      expect(receipts.map((row) => row.targetId).sort()).toEqual([OTHER, OWNER].sort());
      expect(
        receipts.every(
          (row) => row.kind === "RESKIN_GRANT" && row.isPublic && row.appliedAt,
        ),
      ).toBe(true);
      await unlinkStaffAuditUser(database, OTHER);
      const publicFacts = JSON.stringify(await database.select().from(staffAudit));
      expect(publicFacts).not.toContain(OTHER);
      expect(publicFacts).toContain("reskinOwnership");
    });

    it("detaches the reskin from the owner's jutsu when asked", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow());
      await database.insert(userJutsu).values({
        id: "uj-owner-a",
        userId: OWNER,
        jutsuId: "jutsu-a",
        reskinId: "reskin-1",
      });
      const result = await (await caller(STAFF)).updateReskin({
        reskinId: "reskin-1",
        data: updateData({ attached: false }),
      });
      expect(result.success).toBe(true);
      expect((await readUserJutsu("uj-owner-a"))?.reskinId).toBeNull();
    });

    it("refuses to attach to a jutsu the target user does not know", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow());
      const result = await (await caller(STAFF)).updateReskin({
        reskinId: "reskin-1",
        data: updateData({ jutsuId: "jutsu-b" }),
      });
      expect(result.success).toBe(false);
      expect((await readReskin())?.jutsuId).toBe("jutsu-a");
    });

    it("refuses to collide with the target user's existing reskin for that jutsu", async () => {
      const database = await getTestDatabase();
      await database
        .insert(jutsuReskin)
        .values([reskinRow({ userId: OTHER }), reskinRow({ id: "reskin-2" })]);
      await database
        .insert(userJutsu)
        .values({ id: "uj-owner-a", userId: OWNER, jutsuId: "jutsu-a" });
      const result = await (await caller(STAFF)).updateReskin({
        reskinId: "reskin-1",
        data: updateData(),
      });
      expect(result.success).toBe(false);
      expect((await readReskin())?.userId).toBe(OTHER);
      expect((await readUserJutsu("uj-owner-a"))?.reskinId).toBeNull();
    });

    it("refuses an unknown target user", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow());
      const result = await (await caller(STAFF)).updateReskin({
        reskinId: "reskin-1",
        data: updateData({ username: "Nobody", attached: false }),
      });
      expect(result.success).toBe(false);
      expect((await readReskin())?.userId).toBe(OWNER);
    });

    it("keeps players from editing reskins, even their own", async () => {
      const database = await getTestDatabase();
      await database.insert(jutsuReskin).values(reskinRow());
      const result = await (await caller(OWNER)).updateReskin({
        reskinId: "reskin-1",
        data: updateData({ name: "Renamed", attached: false }),
      });
      expect(result).toMatchObject({ success: false, message: "Unauthorized" });
      expect((await readReskin())?.name).toBe("Fancy Fireball");
    });
  });
});

// Keep staff reason moderation deterministic and restore it for later suites.
beforeEach(() => {
  vi.spyOn(actualModerator, "validateUserUpdateReason").mockResolvedValue({
    allowUpdate: true,
    comment: "",
  });
});
afterEach(() => vi.restoreAllMocks());
