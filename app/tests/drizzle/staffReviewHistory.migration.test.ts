import { expect, it } from "bun:test";
import type mysql from "mysql2/promise";
import {
  listStaffReviewFeedback,
  listUserReviewForGetUserStaffReviews,
} from "@/queries/reports";
import { readMigration, withMigrationSandbox } from "../setup/migrations";
import { describeWithDatabase, getTestDatabase } from "../setup/testDatabase";

describeWithDatabase("staff review history index migration", () => {
  it("preserves revisions and latest-pair reads including equal-time ties", async () => {
    await withMigrationSandbox(
      { snapshot: "0214", baseline: ["UserReview"], secondaryIndexes: true },
      async ({ query }) => {
        await query(
          `INSERT INTO UserReview (id, authorUserId, targetUserId, positive, review, authorIp, createdAt) VALUES
          ('a', 'reviewer', 'staff', false, 'Earlier', 'private', '2026-12-01 10:00:00.000'),
          ('b', 'reviewer', 'staff', false, 'Same-time earlier id', 'private', '2026-12-02 10:00:00.000'),
          ('c', 'reviewer', 'staff', true, 'Current', 'private', '2026-12-02 10:00:00.000'),
          ('d', 'reviewer', 'other-staff', false, 'Other target', 'private', '2026-12-03 10:00:00.000'),
          ('e', 'other-reviewer', 'staff', false, 'Other author', 'private', '2026-12-04 10:00:00.000')`,
        );
        const [before] = await query<mysql.RowDataPacket[]>(
          "SELECT * FROM UserReview ORDER BY id",
        );
        const db = await getTestDatabase();
        const personal = listUserReviewForGetUserStaffReviews(db, {
          userId: "reviewer",
        }).toSQL();
        const feedback = listStaffReviewFeedback(db, { staffUserId: "staff" }).toSQL();
        const [personalBefore] = await query<mysql.RowDataPacket[]>(
          personal.sql,
          personal.params,
        );
        const [feedbackBefore] = await query<mysql.RowDataPacket[]>(
          feedback.sql,
          feedback.params,
        );

        await query(await readMigration("0215_classy_freak.sql"));

        const [after] = await query<mysql.RowDataPacket[]>(
          "SELECT * FROM UserReview ORDER BY id",
        );
        expect(after).toEqual(before);
        const [personalAfter] = await query<mysql.RowDataPacket[]>(
          personal.sql,
          personal.params,
        );
        const [feedbackAfter] = await query<mysql.RowDataPacket[]>(
          feedback.sql,
          feedback.params,
        );
        expect(personalAfter).toEqual(expect.arrayContaining(personalBefore));
        expect(personalAfter).toHaveLength(2);
        expect(personalAfter.map((row) => row.review).sort()).toEqual([
          "Current",
          "Other target",
        ]);
        expect(feedbackAfter).toEqual(feedbackBefore);
        expect(feedbackAfter.map((row) => row.id)).toEqual(["e", "c"]);

        const [indexes] = await query<mysql.RowDataPacket[]>(
          "SHOW INDEX FROM UserReview",
        );
        expect(
          indexes
            .filter((row) => row.Key_name === "UserReview_authorTargetCreatedAt_idx")
            .map((row) => row.Column_name),
        ).toEqual(["authorUserId", "targetUserId", "createdAt"]);
        expect(
          indexes
            .filter((row) => row.Key_name === "UserReview_targetUserId_idx")
            .map((row) => row.Column_name),
        ).toEqual(["targetUserId"]);
        expect(
          indexes.some((row) => row.Key_name === "UserReview_authorUserId_idx"),
        ).toBe(false);
      },
    );
  });
});
