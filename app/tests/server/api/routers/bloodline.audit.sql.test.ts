import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { actionLog, bloodline, staffAudit, userData } from "@/drizzle/schema";
import { updateBloodline } from "@/server/api/routers/bloodline";
import { insertUsers } from "../../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("bloodline audit admission", () => {
  beforeEach(async () => {
    await resetTables(staffAudit, actionLog, bloodline, userData);
    await insertUsers([
      { userId: "player", username: "Player", reputationPoints: 100 },
    ]);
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
