import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { REP_TRADE_MIN_LEVEL, RYO_CAP } from "@/drizzle/constants";
import { ryoTrade, userData } from "@/drizzle/schema";
import { ryoOfferAboveCapMessage } from "@/libs/blackmarket";
import { blackMarketRouter } from "@/server/api/routers/blackmarket";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const SELLER = "cap-seller";

const createOffer = async (ryo: number) =>
  (await callerFor(blackMarketRouter, SELLER)).createOffer({ reps: 20, ryo });

const reputation = async () =>
  (
    await (
      await getTestDatabase()
    ).query.userData.findFirst({ where: eq(userData.userId, SELLER) })
  )?.reputationPoints;

/** No offer may ask more ryo than a seller's bank can receive, since it could never be bought. */
describeWithDatabase("blackmarket.createOffer price cap", () => {
  beforeEach(async () => {
    await resetTables(ryoTrade, userData);
    await insertUsers([
      {
        userId: SELLER,
        username: "CapSeller",
        level: REP_TRADE_MIN_LEVEL,
        reputationPoints: 100,
      },
    ]);
  });

  it("lists an offer priced exactly at the ryo cap", async () => {
    expect(await createOffer(RYO_CAP)).toMatchObject({ success: true });
    expect(await reputation()).toBe(80);
  });

  it("refuses an offer priced above the ryo cap and keeps the reputation", async () => {
    await expect(createOffer(RYO_CAP + 1)).rejects.toThrow(ryoOfferAboveCapMessage);
    expect(await (await getTestDatabase()).select().from(ryoTrade)).toEqual([]);
    expect(await reputation()).toBe(100);
  });
});
