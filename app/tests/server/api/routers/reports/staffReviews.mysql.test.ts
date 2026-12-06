import { beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { getSavedStaffReview } from "@/deltas/staffReviews";
import { UserRoles } from "@/drizzle/constants";
import { userData, userReview } from "@/drizzle/schema";
import { listUserReviewForGET } from "@/queries/reports";
import { reportsRouter } from "@/server/api/routers/reports";
import { insertUsers } from "../../../../setup/factories";
import { aroundStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("private staff reviews", () => {
  beforeEach(async () => {
    await resetTables(userReview, userData);
    await insertUsers([
      ...UserRoles.map((role) => ({
        userId: `role-${role}`,
        username: `Review${role}`,
        role,
      })),
      { userId: "reviewer-two", username: "SecondReviewer", role: "USER" },
    ]);
    const db = await getTestDatabase();
    await db.insert(userReview).values({
      id: "private-review",
      authorUserId: "role-USER",
      targetUserId: "role-MODERATOR",
      authorIp: "private-ip",
      positive: false,
      review: "Private feedback",
      createdAt: new Date("2026-12-01T10:00:00Z"),
    });
  });

  it("rejects every non-owner role before either endpoint reads review records", async () => {
    const reads = vi.fn();
    const db = aroundStatements(
      await getTestDatabase(),
      userReview,
      (run) => {
        reads();
        return run();
      },
      { operations: ["select"] },
    );
    for (const role of UserRoles.filter((role) => role !== "OWNER")) {
      const caller = callerForDatabase(reportsRouter, `role-${role}`, db);
      await expect(caller.getStaffReviewOverview({ days: 30 })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        caller.getStaffReviewFeedback({ staffUserId: "role-MODERATOR" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(reads).not.toHaveBeenCalled();
  });

  it("rejects signed-out callers", async () => {
    const caller = callerForDatabase(reportsRouter, "", await getTestDatabase());
    await expect(caller.getStaffReviewOverview({ days: 30 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller.getStaffReviewFeedback({ staffUserId: "role-MODERATOR" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rechecks the owner's database role on every call", async () => {
    const caller = await callerFor(reportsRouter, "role-OWNER");
    await caller.getStaffReviewOverview({ days: 30 });
    await (await getTestDatabase())
      .update(userData)
      .set({ role: "CODING-ADMIN" })
      .where(eq(userData.userId, "role-OWNER"));
    await expect(caller.getStaffReviewOverview({ days: 30 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      caller.getStaffReviewFeedback({ staffUserId: "role-MODERATOR" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("shows only current staff and preserves ratings when a staff member leaves and returns", async () => {
    const caller = await callerFor(reportsRouter, "role-OWNER");
    const current = await caller.getStaffReviewOverview({ days: 30 });
    expect(current.staff.map((member) => member.userId).sort()).toEqual(
      UserRoles.filter((role) => role !== "USER")
        .map((role) => `role-${role}`)
        .sort(),
    );
    expect(
      current.staff.find((member) => member.userId === "role-CONTENT"),
    ).toMatchObject({ total: 0 });

    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ role: "USER" })
      .where(eq(userData.userId, "role-MODERATOR"));

    const afterLeaving = await caller.getStaffReviewOverview({ days: 30 });
    expect(afterLeaving.staff.map((member) => member.userId)).not.toContain(
      "role-MODERATOR",
    );
    expect(afterLeaving.staff.reduce((sum, member) => sum + member.total, 0)).toBe(0);

    await db
      .update(userData)
      .set({ role: "MODERATOR" })
      .where(eq(userData.userId, "role-MODERATOR"));
    const afterReturning = await caller.getStaffReviewOverview({ days: 30 });
    expect(
      afterReturning.staff.find((member) => member.userId === "role-MODERATOR"),
    ).toMatchObject({ positive: 0, negative: 1, total: 1 });
  });

  it("returns only anonymous current feedback, with no executable markup or external media", async () => {
    const db = await getTestDatabase();
    await db.insert(userReview).values([
      {
        id: "updated-review",
        authorUserId: "role-USER",
        targetUserId: "role-MODERATOR",
        authorIp: "private-ip",
        positive: true,
        review:
          '<p>Helpful</p><script>alert(1)</script><img src="https://tracker.example/pixel" />',
        createdAt: new Date("2026-12-02T10:00:00Z"),
      },
      {
        id: "other-staff",
        authorUserId: "role-USER",
        targetUserId: "role-CONTENT",
        authorIp: "private-ip",
        positive: false,
        review: "Different staff",
        createdAt: new Date("2026-12-03T10:00:00Z"),
      },
    ]);
    const caller = await callerFor(reportsRouter, "role-OWNER");
    const overview = await caller.getStaffReviewOverview({ days: 30 });
    expect(
      overview.staff.find((member) => member.userId === "role-MODERATOR"),
    ).toMatchObject({ positive: 1, negative: 0, total: 1 });
    const feedback = await caller.getStaffReviewFeedback({
      staffUserId: "role-MODERATOR",
    });
    expect(feedback.data).toEqual([
      {
        id: "updated-review",
        positive: true,
        review: "Helpful",
        createdAt: new Date("2026-12-02T10:00:00Z"),
      },
    ]);
    expect(
      await (await callerFor(reportsRouter, "role-USER")).getUserStaffReviews(),
    ).toContainEqual({
      targetUserId: "role-MODERATOR",
      positive: true,
      review: "Helpful",
    });
    for (const forbidden of [
      "authorUserId",
      "authorIp",
      "private-ip",
      "role-USER",
      "Private feedback",
      "tracker.example",
      "alert(1)",
    ])
      expect(JSON.stringify({ overview, feedback })).not.toContain(forbidden);
    expect(
      (
        await caller.getStaffReviewFeedback({
          staffUserId: "role-MODERATOR",
          positive: false,
        })
      ).data,
    ).toEqual([]);
    expect(
      (
        await listUserReviewForGET(db, new Date("2026-11-01T00:00:00Z"), {
          userId: "role-MODERATOR",
        })
      ).map((row) => row.id),
    ).toEqual(["updated-review"]);
  });

  it("preserves revisions, requires a rating and keeps personal submissions scoped to their author", async () => {
    const caller = await callerFor(reportsRouter, "role-USER");
    expect(
      await caller.upsertStaffReview({
        staffUserId: "role-MODERATOR",
        positive: true,
        review: "",
      }),
    ).toMatchObject({ success: true });
    const db = await getTestDatabase();
    expect(await db.select().from(userReview)).toHaveLength(2);
    expect(await caller.getUserStaffReviews()).toEqual([
      { targetUserId: "role-MODERATOR", positive: true, review: "" },
    ]);
    expect(
      await (await callerFor(reportsRouter, "reviewer-two")).getUserStaffReviews(),
    ).toEqual([]);
    await expect(
      caller.upsertStaffReview({ staffUserId: "role-MODERATOR", review: "" } as never),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.upsertStaffReview({
        staffUserId: "role-MODERATOR",
        positive: true,
        review: "x".repeat(10001),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it.each([
    ["angle brackets", "Please help <new player> with training"],
    ["entity literals", "&lt;script&gt;literal example&lt;/script&gt; &amp; &#65;"],
    [
      "literal markup",
      '<script>literal example</script><img src="https://tracker.example/pixel"> 💬',
    ],
    ["whitespace", "First  sentence\twith spacing.\n\nNext line.\r\nLast line."],
    ["maximum-length Unicode", "中".repeat(10000)],
  ])(
    "round-trips %s through both reads and the confirmed cache",
    async (_label, review) => {
      const input = { staffUserId: "role-MODERATOR", positive: true, review };
      const caller = await callerFor(reportsRouter, "role-USER");
      expect(await caller.upsertStaffReview(input)).toMatchObject({ success: true });
      expect(await caller.getUserStaffReviews()).toEqual(
        getSavedStaffReview([], input),
      );

      const owner = await callerFor(reportsRouter, "role-OWNER");
      expect(
        (await owner.getStaffReviewFeedback({ staffUserId: input.staffUserId })).data,
      ).toMatchObject([{ review, positive: true }]);
    },
  );

  it("paginates equal-time reviews without leaking another staff member's feedback", async () => {
    const db = await getTestDatabase();
    const createdAt = new Date("2026-12-03T10:00:00Z");
    await db.insert(userReview).values(
      Array.from({ length: 25 }, (_, i) => ({
        id: `page-${String(i).padStart(2, "0")}`,
        authorUserId: `reviewer-${i}`,
        targetUserId: "role-CONTENT",
        authorIp: "private-ip",
        positive: i % 2 === 0,
        review: "",
        createdAt,
      })),
    );
    const caller = await callerFor(reportsRouter, "role-OWNER");
    const first = await caller.getStaffReviewFeedback({ staffUserId: "role-CONTENT" });
    const second = await caller.getStaffReviewFeedback({
      staffUserId: "role-CONTENT",
      cursor: first.nextCursor,
    });
    expect(first.data).toHaveLength(20);
    expect(second.data).toHaveLength(5);
    expect(second.nextCursor).toBeUndefined();
    expect(new Set([...first.data, ...second.data].map((row) => row.id)).size).toBe(25);
  });
});
