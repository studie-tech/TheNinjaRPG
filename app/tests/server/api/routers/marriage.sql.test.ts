import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { MARRIAGE_PROPOSALS_PER_WINDOW } from "@/drizzle/constants";
import { userAssociation, userData, userRequest } from "@/drizzle/schema";
import { marriageRouter } from "@/server/api/routers/marriage";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const insertProposal = async (
  status: "PENDING" | "CANCELLED" | "REJECTED" | "ACCEPTED",
) =>
  (await getTestDatabase()).insert(userRequest).values({
    id: "proposal",
    senderId: "suitor",
    receiverId: "beloved",
    status,
    type: "MARRIAGE",
  });

describeWithDatabase("Marriage proposals", () => {
  beforeEach(async () => {
    await resetTables(userAssociation, userData, userRequest);
    await insertUsers([
      { userId: "suitor", username: "suitor", marriageSlots: 2 },
      { userId: "beloved", username: "beloved", marriageSlots: 2 },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(["CANCELLED", "REJECTED", "ACCEPTED"] as const)(
    "does not accept a %s proposal",
    async (status) => {
      await insertProposal(status);
      const result = await (await callerFor(marriageRouter, "beloved")).acceptRequest({
        id: "proposal",
      });
      expect(result.success).toBe(false);
      expect(await (await getTestDatabase()).query.userAssociation.findMany()).toEqual(
        [],
      );
    },
  );

  it("marries once when the same proposal is accepted twice at the same time", async () => {
    await insertProposal("PENDING");
    const db = await getTestDatabase();
    const results: boolean[] = [];
    // Hold every write of the first accept until a second accept has finished
    let second: Promise<void> | undefined;
    const runSecond = () =>
      (second ??= (async () => {
        results.push(
          (
            await (
              await callerFor(marriageRouter, "beloved")
            ).acceptRequest({ id: "proposal" })
          ).success,
        );
      })());
    const raced = beforeStatements(
      beforeStatements(db, userRequest, [runSecond]),
      userAssociation,
      [runSecond],
    );
    results.unshift(
      (
        await callerForDatabase(marriageRouter, "beloved", raced).acceptRequest({
          id: "proposal",
        })
      ).success,
    );
    expect({
      marriages: (await db.query.userAssociation.findMany()).length,
      results,
    }).toEqual({ marriages: 1, results: [false, true] });
  });

  it("fills a last marriage slot once when two proposals are accepted at the same time", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "rival", username: "rival", marriageSlots: 2 }]);
    await db
      .update(userData)
      .set({ marriageSlots: 1 })
      .where(eq(userData.userId, "beloved"));
    await db.insert(userRequest).values([
      {
        id: "first",
        senderId: "suitor",
        receiverId: "beloved",
        status: "PENDING",
        type: "MARRIAGE",
      },
      {
        id: "second",
        senderId: "rival",
        receiverId: "beloved",
        status: "PENDING",
        type: "MARRIAGE",
      },
    ]);
    const results: boolean[] = [];
    // The second accept marries after the first has passed its slot check
    const raced = beforeStatements(db, userAssociation, [
      async () => {
        results.push(
          (
            await (
              await callerFor(marriageRouter, "beloved")
            ).acceptRequest({ id: "second" })
          ).success,
        );
      },
    ]);
    results.unshift(
      (
        await callerForDatabase(marriageRouter, "beloved", raced).acceptRequest({
          id: "first",
        })
      ).success,
    );
    const requests = await db.query.userRequest.findMany({
      columns: { id: true, status: true },
      orderBy: (table, { asc }) => [asc(table.id)],
    });
    expect({
      marriages: (await db.query.userAssociation.findMany()).map((x) => x.userOne),
      requests,
      results,
    }).toEqual({
      marriages: ["rival"],
      requests: [
        { id: "first", status: "PENDING" },
        { id: "second", status: "ACCEPTED" },
      ],
      results: [false, true],
    });
  });

  it("keeps one pending proposal per pair when proposals are sent at the same time", async () => {
    const db = await getTestDatabase();
    const results: boolean[] = [];
    const raced = beforeStatements(db, userRequest, [
      async () => {
        results.push(
          (
            await (
              await callerFor(marriageRouter, "suitor")
            ).createRequest({ userId: "beloved" })
          ).success,
        );
      },
    ]);
    results.unshift(
      (
        await callerForDatabase(marriageRouter, "suitor", raced).createRequest({
          userId: "beloved",
        })
      ).success,
    );
    expect({
      proposals: (await db.query.userRequest.findMany()).length,
      results,
    }).toEqual({ proposals: 1, results: [false, true] });
  });

  it("refuses repeat, reverse, rejected and self proposals", async () => {
    const db = await getTestDatabase();
    const suitor = await callerFor(marriageRouter, "suitor");
    const beloved = await callerFor(marriageRouter, "beloved");
    expect((await suitor.createRequest({ userId: "suitor" })).success).toBe(false);
    expect((await suitor.createRequest({ userId: "beloved" })).success).toBe(true);
    expect((await suitor.createRequest({ userId: "beloved" })).success).toBe(false);
    expect((await beloved.createRequest({ userId: "suitor" })).success).toBe(false);
    const [proposal] = await db.query.userRequest.findMany();
    expect((await beloved.rejectRequest({ id: proposal?.id ?? "" })).success).toBe(
      true,
    );
    expect((await suitor.createRequest({ userId: "beloved" })).success).toBe(false);
    // The rejected suitor may still be proposed to
    expect((await beloved.createRequest({ userId: "suitor" })).success).toBe(true);
    expect(await db.query.userRequest.findMany()).toHaveLength(2);
  });

  it("caps the proposals one player sends another when cancelling and proposing again", async () => {
    const db = await getTestDatabase();
    const suitor = await callerFor(marriageRouter, "suitor");
    for (let sent = 0; sent < MARRIAGE_PROPOSALS_PER_WINDOW; sent++) {
      expect((await suitor.createRequest({ userId: "beloved" })).success).toBe(true);
      const pending = await db.query.userRequest.findFirst({
        where: eq(userRequest.status, "PENDING"),
      });
      expect((await suitor.cancelRequest({ id: pending?.id ?? "" })).success).toBe(
        true,
      );
    }
    expect((await suitor.createRequest({ userId: "beloved" })).success).toBe(false);
    expect(await db.query.userRequest.findMany()).toHaveLength(
      MARRIAGE_PROPOSALS_PER_WINDOW,
    );
  });

  it("lists no marriages for a signed-out visitor who names no user", async () => {
    const db = await getTestDatabase();
    await insertProposal("PENDING");
    expect(
      (
        await (
          await callerFor(marriageRouter, "beloved")
        ).acceptRequest({ id: "proposal" })
      ).success,
    ).toBe(true);
    stubRateLimitTransport();
    const anonymous = marriageRouter.createCaller({
      drizzle: db,
      userId: null,
      userIp: "203.0.113.7",
    } as never);
    expect(await anonymous.getMarriedUsers({})).toEqual([]);
    expect(
      (await anonymous.getMarriedUsers({ id: "beloved" })).map((user) => user.userId),
    ).toEqual(["suitor"]);
  });
});
