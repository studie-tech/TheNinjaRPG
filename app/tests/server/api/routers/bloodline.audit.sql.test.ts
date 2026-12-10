import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  bloodline,
  bloodlineReskin,
  jutsu,
  staffAudit,
  storeUserIdAlias,
  userData,
} from "@/drizzle/schema";
import { bloodlineRouter, updateBloodline } from "@/server/api/routers/bloodline";
import { insertUsers } from "../../../setup/factories";
import { aroundStatements, inTransactions } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("bloodline audit admission", () => {
  beforeEach(async () => {
    await resetTables(
      staffAudit,
      actionLog,
      bloodline,
      bloodlineReskin,
      jutsu,
      storeUserIdAlias,
      userData,
    );
    await insertUsers([
      { userId: "player", username: "Player", reputationPoints: 100 },
    ]);
  });

  it("records the locked reskin revision when an edit commits before deletion", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ role: "OWNER" });
    const updatedAt = new Date("2026-01-02T00:00:00Z");
    await db.insert(bloodlineReskin).values({
      id: "reskin",
      bloodlineId: "base",
      name: "Before edit",
      image: "https://example.com/image.png",
      description: "Reskin",
      createdBy: "player",
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    });
    let edited = false;
    const client = inTransactions(db, (tx) =>
      aroundStatements(
        tx,
        bloodlineReskin,
        async (run) => {
          if (!edited) {
            edited = true;
            await db
              .update(bloodlineReskin)
              .set({ updatedAt, name: "After edit" })
              .where(eq(bloodlineReskin.id, "reskin"));
          }
          return run();
        },
        { operations: ["select"] },
      ),
    );
    const result = await callerForDatabase(
      bloodlineRouter,
      "player",
      client,
    ).deleteReskin({ reskinId: "reskin" });
    expect(result.success).toBe(true);
    expect(edited).toBe(true);
    expect(await db.query.bloodlineReskin.findMany()).toHaveLength(0);
    const receipt = (await db.query.staffAudit.findFirst())!;
    expect(receipt.appliedAt).not.toBeNull();
    expect(receipt.changes).toContainEqual({
      field: "definitionVersion",
      before: updatedAt.toISOString(),
      after: null,
    });
    expect(receipt.assets[0]).toMatchObject({
      name: "After edit",
      operation: "remove",
    });
  });

  it.each(["ordinary", "role", "staffAccount", "staffAuditTracked"] as const)(
    "guards receipt-free changes against current %s eligibility",
    async (eligibility) => {
      const db = await getTestDatabase();
      const before = (await db.query.userData.findFirst())!;
      if (eligibility !== "ordinary")
        await db
          .update(userData)
          .set(eligibility === "role" ? { role: "CONTENT" } : { [eligibility]: true })
          .where(eq(userData.userId, before.userId));
      const definition = {
        id: "next-line",
        name: "Next line",
      } as typeof bloodline.$inferSelect;
      const result = await updateBloodline(
        db,
        before,
        definition,
        10,
        "Bloodline purchased",
      );
      expect(result.granted).toBe(eligibility === "ordinary");
      expect(await db.query.userData.findFirst()).toMatchObject({
        bloodlineId: eligibility === "ordinary" ? "next-line" : null,
        reputationPoints: eligibility === "ordinary" ? 90 : 100,
      });
      expect(await db.query.staffAudit.findMany()).toHaveLength(0);
      expect(await db.query.actionLog.findMany()).toHaveLength(
        eligibility === "ordinary" ? 1 : 0,
      );
    },
  );
});
