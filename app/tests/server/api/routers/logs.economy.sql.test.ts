import { expect, it } from "bun:test";
import { economyDaily, ryoTrade, userData } from "@/drizzle/schema";
import { logsRouter } from "@/server/api/routers/logs";
import { captureStock } from "@/server/utils/cleaner";
import { recordFlow } from "@/server/utils/economy";
import { getUtcDayKey } from "@/utils/time";
import { insertUsers } from "../../../setup/factories";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("economy logs", () => {
  it("checks ownership for both reads and loads history without rescanning balances", async () => {
    const db = await getTestDatabase();
    await resetTables(economyDaily, ryoTrade, userData);
    await insertUsers([
      { userId: "owner", role: "OWNER", reputationPoints: 4, seichiSilver: 3 },
      { userId: "staff", role: "CODER", reputationPoints: 5, seichiSilver: 7 },
    ]);
    await captureStock(db, getUtcDayKey());
    await recordFlow(db, "staff", "Votes", 1);

    const staff = callerForDatabase(logsRouter, "staff", db);
    expect(await staff.economy()).toBeNull();
    expect(await staff.economyHistory()).toBeNull();

    const owner = callerForDatabase(logsRouter, "owner", db);
    expect(await owner.economy()).toEqual({
      accounts: 2,
      reps: 9,
      silver: 10,
      escrow: 0,
    });
    const { statements, result } = await recordQueries(() => owner.economyHistory());
    expect(statements.join(" ")).not.toMatch(/RyoTrade|reputationPoints|seichiSilver/i);
    expect(result?.rows).toMatchObject([{ source: "Votes", accounts: 1 }]);
  });
});
