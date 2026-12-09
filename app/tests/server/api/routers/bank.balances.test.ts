import { beforeEach, describe, expect, it, vi } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { RYO_CAP } from "@/drizzle/constants";
import { bankTransfers, staffAudit, userData } from "@/drizzle/schema";
import { fetchBankAccount } from "@/queries/bank";
import { bankRouter } from "@/server/api/routers/bank";
import { deferred } from "../../../setup/deferred";
import { insertUsers } from "../../../setup/factories";
import { aroundStatements, barrier, beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describe("fetchBankAccount", () => {
  it("selects only the balances, name and bank access state", async () => {
    const account = {
      username: "BankUser",
      money: 900,
      bank: 1100,
      isBanned: false,
      status: "AWAKE" as const,
      questData: null,
    };
    const findFirst = vi.fn().mockResolvedValue(account);
    const client = { query: { userData: { findFirst } } };
    await expect(fetchBankAccount(client as never, "user-1")).resolves.toEqual(account);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst.mock.calls[0]?.[0]).toMatchObject({
      columns: {
        username: true,
        money: true,
        bank: true,
        isBanned: true,
        status: true,
      },
    });
  });

  it("throws when the user row is missing", async () => {
    const client = {
      query: { userData: { findFirst: vi.fn().mockResolvedValue(undefined) } },
    };
    await expect(fetchBankAccount(client as never, "missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("bank amount validation", () => {
  for (const endpoint of ["toBank", "toPocket", "transfer"] as const) {
    it.each([0.5, 1.5, 1.6])(
      `${endpoint} rejects fractional ryo (%s) before accessing balances`,
      async (amount) => {
        const database = {
          query: { userData: { findFirst: vi.fn() } },
          update: vi.fn(),
          insert: vi.fn(),
        };
        const caller = callerForDatabase(bankRouter, "bank-user", database as never);
        await expect(
          caller[endpoint]({ amount, targetId: "bank-target" }),
        ).rejects.toMatchObject({ code: "BAD_REQUEST" });
        expect(database.query.userData.findFirst).not.toHaveBeenCalled();
        expect(database.update).not.toHaveBeenCalled();
        expect(database.insert).not.toHaveBeenCalled();
      },
    );
  }
});

const caller = (userId: string) => callerFor(bankRouter, userId);

const seedUsers = async (patch: Record<string, unknown> = {}) => {
  await insertUsers([
    {
      userId: "bank-user",
      username: "BankUser",
      money: 1000,
      bank: 2000,
      ...patch,
    } as never,
    { userId: "bank-target", username: "BankTarget", money: 0, bank: 300 } as never,
  ]);
};

const readBalances = async (userId = "bank-user") => {
  const database = await getTestDatabase();
  const [row] = await database
    .select({ money: userData.money, bank: userData.bank })
    .from(userData)
    .where(eq(userData.userId, userId));
  return row;
};

/** Spend `amount` of a column on the same connection, between the caller's read and write. */
const spend = async (column: "money" | "bank", amount: number) => {
  const database = await getTestDatabase();
  await database
    .update(userData)
    .set({ [column]: sql`${userData[column]} - ${amount}` })
    .where(eq(userData.userId, "bank-user"));
};

describeWithDatabase("bank toBank/toPocket/transfer return committed deltas", () => {
  beforeEach(async () => {
    await resetTables(staffAudit, bankTransfers, userData);
  });

  it("deposits pocket ryo and returns the committed delta", async () => {
    await seedUsers();
    const result = await (await caller("bank-user")).toBank({ amount: 250 });
    expect(result.success).toBe(true);
    expect(result.userDelta).toEqual({ money: -250, bank: 250 });
    expect(await readBalances()).toEqual({ money: 750, bank: 2250 });
  });

  it("withdraws bank ryo and returns the committed delta", async () => {
    await seedUsers();
    const result = await (await caller("bank-user")).toPocket({ amount: 400 });
    expect(result.success).toBe(true);
    expect(result.userDelta).toEqual({ money: 400, bank: -400 });
    expect(await readBalances()).toEqual({ money: 1400, bank: 1600 });
  });

  it("returns the clamped deposit when the bank is near the ryo cap", async () => {
    await seedUsers({ bank: RYO_CAP - 30 });
    const result = await (await caller("bank-user")).toBank({ amount: 250 });
    expect(result.success).toBe(true);
    expect(result.userDelta).toEqual({ money: -30, bank: 30 });
    expect(await readBalances()).toEqual({ money: 970, bank: RYO_CAP });
  });

  it("rejects a deposit when pocket funds are insufficient", async () => {
    await seedUsers({ money: 10, bank: 2000 });
    const result = await (await caller("bank-user")).toBank({ amount: 50 });
    expect(result.success).toBe(false);
    expect(result.userDelta).toBeUndefined();
    expect(await readBalances()).toEqual({ money: 10, bank: 2000 });
  });

  it("prepares both records together, delivers both balances and returns the committed delta", async () => {
    await seedUsers();
    const database = await getTestDatabase();
    const arrive = barrier(2);
    const preparing = beforeStatements(
      beforeStatements(database, staffAudit, [arrive], { operations: ["execute"] }),
      bankTransfers,
      [arrive],
      { operations: ["insert"] },
    );
    const result = await callerForDatabase(bankRouter, "bank-user", preparing).transfer(
      {
        amount: 500,
        targetId: "bank-target",
      },
    );
    expect(result).toEqual({
      success: true,
      message: "Successfully transferred 500 ryo to BankTarget",
      userDelta: { bank: -500 },
    });
    const [receipt] = await database.select().from(staffAudit);
    const [history] = await database.select().from(bankTransfers);
    expect(receipt?.appliedAt).toBeInstanceOf(Date);
    expect(history).toMatchObject({ receiptId: receipt?.id, amount: 500 });
    expect(history?.completedAt).toBeInstanceOf(Date);
    expect(await readBalances()).toEqual({ money: 1000, bank: 1500 });
    expect(await readBalances("bank-target")).toEqual({ money: 0, bank: 800 });
  });

  for (const [failedTable, failedOperation, otherTable, otherOperation] of [
    [staffAudit, "execute", bankTransfers, "insert"],
    [bankTransfers, "insert", staffAudit, "execute"],
  ] as const) {
    it(`leaves balances and visible history untouched when pending ${failedOperation} preparation fails`, async () => {
      await seedUsers();
      const database = await getTestDatabase();
      const otherPrepared = deferred();
      const broken = beforeStatements(
        aroundStatements(
          database,
          otherTable,
          async (run) => {
            try {
              return await run();
            } finally {
              otherPrepared.resolve();
            }
          },
          { operations: [otherOperation] },
        ),
        failedTable,
        [
          async () => {
            await otherPrepared.promise;
            throw new Error("Pending preparation failed");
          },
        ],
        { operations: [failedOperation] },
      );
      await expect(
        callerForDatabase(bankRouter, "bank-user", broken).transfer({
          amount: 500,
          targetId: "bank-target",
        }),
      ).rejects.toThrow("Pending preparation failed");
      expect(await readBalances()).toEqual({ money: 1000, bank: 2000 });
      expect(await readBalances("bank-target")).toEqual({ money: 0, bank: 300 });
      expect(
        await database
          .select()
          .from(staffAudit)
          .where(sql`${staffAudit.appliedAt} IS NOT NULL`),
      ).toEqual([]);
      expect(
        await (await caller("bank-user")).getTransfers({
          senderId: "bank-user",
          limit: 10,
        }),
      ).toMatchObject({ data: [] });
    });
  }

  it("keeps pending history hidden when account access changes during preparation", async () => {
    await seedUsers();
    const database = await getTestDatabase();
    const changed = beforeStatements(
      database,
      staffAudit,
      [
        () =>
          database
            .update(userData)
            .set({ isBanned: true })
            .where(eq(userData.userId, "bank-user")),
      ],
      { operations: ["execute"] },
    );
    const result = await callerForDatabase(bankRouter, "bank-user", changed).transfer({
      amount: 500,
      targetId: "bank-target",
    });
    expect(result.success).toBe(false);
    expect(result.userDelta).toBeUndefined();
    expect(await readBalances()).toEqual({ money: 1000, bank: 2000 });
    expect(await readBalances("bank-target")).toEqual({ money: 0, bank: 300 });
    expect(await database.select().from(staffAudit)).toEqual([]);
    expect((await database.select().from(bankTransfers))[0]?.completedAt).toBeNull();
    expect(
      await (await caller("bank-user")).getTransfers({
        senderId: "bank-user",
        limit: 10,
      }),
    ).toMatchObject({ data: [] });
  });

  for (const [endpoint, column] of [
    ["toBank", "money"],
    ["toPocket", "bank"],
  ] as const) {
    it(`${endpoint} returns no delta when the source was spent after the read`, async () => {
      await seedUsers();
      const database = await getTestDatabase();
      const racing = beforeStatements(
        database,
        userData,
        [() => spend(column, column === "money" ? 900 : 1900)],
        {
          operations: ["update"],
        },
      );
      const stale = callerForDatabase(bankRouter, "bank-user", racing);
      const result = await stale[endpoint]({ amount: 200 });
      expect(result.success).toBe(false);
      expect(result.userDelta).toBeUndefined();
      expect(await readBalances()).toEqual(
        column === "money" ? { money: 100, bank: 2000 } : { money: 1000, bank: 100 },
      );
    });
  }

  it("rejects a transfer to yourself before moving ryo or writing the ledger", async () => {
    await seedUsers();
    const result = await (await caller("bank-user")).transfer({
      amount: 400,
      targetId: "bank-user",
    });
    expect(result.success).toBe(false);
    expect(result.message).toBe("Cannot transfer to yourself");
    expect(result.userDelta).toBeUndefined();
    expect(await readBalances()).toEqual({ money: 1000, bank: 2000 });
    const database = await getTestDatabase();
    expect(await database.select().from(bankTransfers)).toEqual([]);
  });

  it("transfer credits nobody when the sender's bank was spent after the read", async () => {
    await seedUsers();
    const database = await getTestDatabase();
    const racing = beforeStatements(database, userData, [() => spend("bank", 1900)], {
      operations: ["execute"],
    });
    const stale = callerForDatabase(bankRouter, "bank-user", racing);
    const result = await stale.transfer({ amount: 500, targetId: "bank-target" });
    expect(result.success).toBe(false);
    expect(result.userDelta).toBeUndefined();
    expect(await readBalances()).toEqual({ money: 1000, bank: 100 });
    expect(await readBalances("bank-target")).toEqual({ money: 0, bank: 300 });
    expect(
      await database
        .select()
        .from(bankTransfers)
        .where(sql`${bankTransfers.completedAt} IS NOT NULL`),
    ).toEqual([]);
    expect(
      await database
        .select()
        .from(staffAudit)
        .where(sql`${staffAudit.appliedAt} IS NOT NULL`),
    ).toEqual([]);
  });
});
