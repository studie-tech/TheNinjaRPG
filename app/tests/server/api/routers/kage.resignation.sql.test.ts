import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { KAGE_PRESTIGE_REQUIREMENT } from "@/drizzle/constants";
import { userData, village, war } from "@/drizzle/schema";
import { kageRouter } from "@/server/api/routers/kage";
import { insertUsers } from "../../../setup/factories";
import { beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../../../setup/testDatabase";

const villageId = "resignation-village";

describeWithDatabase("Kage resignation succession", () => {
  beforeEach(async () => {
    await resetTables(war, userData, village);
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: villageId, name: "Resignation village", kageId: "outgoing" });
    await insertUsers([
      { userId: "outgoing", villageId, rank: "JONIN" },
      {
        userId: "replacement",
        villageId,
        rank: "ELITE JONIN",
        isElder: true,
        villagePrestige: KAGE_PRESTIGE_REQUIREMENT,
      },
    ]);
  });

  it.each([true, false])(
    "preserves rank and the AI Elder exception (AI: %s)",
    async (isAi) => {
      const db = await getTestDatabase();
      await db.update(userData).set({ isAi }).where(eq(userData.userId, "replacement"));
      const result = await (await callerFor(kageRouter, "outgoing")).resignKage({
        villageId,
      });
      expect(result.success).toBe(true);
      expect(await db.query.village.findFirst()).toMatchObject({
        kageId: "replacement",
        kageSchedule: null,
      });
      expect(
        await db.query.userData.findFirst({
          where: eq(userData.userId, "replacement"),
        }),
      ).toMatchObject({ rank: "ELITE JONIN", isElder: isAi });
    },
  );

  it("keeps both offices unchanged when the incoming Elder update fails", async () => {
    const db = await getTestDatabase();
    await runRawSql(
      "CREATE TRIGGER reject_resignation_office BEFORE UPDATE ON UserData FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'office write failed'",
    );
    try {
      await expect(
        (await callerFor(kageRouter, "outgoing")).resignKage({ villageId }),
      ).rejects.toThrow();
    } finally {
      await runRawSql("DROP TRIGGER reject_resignation_office");
    }
    expect(await db.query.village.findFirst()).toMatchObject({ kageId: "outgoing" });
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "replacement") }),
    ).toMatchObject({ isElder: true });
  });

  it("rejects a replacement who left the village after selection", async () => {
    const db = await getTestDatabase();
    const raced = beforeStatements(db, village, [
      async () => {
        await db
          .update(userData)
          .set({ villageId: "elsewhere" })
          .where(eq(userData.userId, "replacement"));
      },
    ]);
    expect(
      (await callerForDatabase(kageRouter, "outgoing", raced).resignKage({ villageId }))
        .success,
    ).toBe(false);
    expect(await db.query.village.findFirst()).toMatchObject({ kageId: "outgoing" });
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "replacement") }),
    ).toMatchObject({ isElder: true });
  });
});
