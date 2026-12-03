import { afterEach, beforeEach, expect, it, setSystemTime } from "bun:test";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { GET } from "@/app/api/daily-votes/route";
import { POST } from "@/app/api/webhooks/shinobirank/route";
import { gameSetting, userData, userVote } from "@/drizzle/schema";
import { env } from "@/env/server.mjs";
import {
  updateUserVoteForHandleVote,
  updateUserVoteForShinobiRank,
} from "@/queries/profile";
import { profileRouter } from "@/server/api/routers/profile";
import { insertUsers, insertUserVotes } from "../setup/factories";
import { resetServerModuleStubs, stubDatabase } from "../setup/serverModules";
import { beforeStatements } from "../setup/statements";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  queryRawSql,
  resetTables,
} from "../setup/testDatabase";

let today: Date;
let yesterday: Date;
const key = "test-shinobirank-secret";
const readVote = async () =>
  (await getTestDatabase()).query.userVote.findFirst({
    where: eq(userVote.userId, "voter"),
  });

const callback = (votedAt = today, voteId = "123", token = "vote-token") => {
  const body = JSON.stringify({
    event: "vote",
    listing: "theninja-rpg",
    site: "shinobirank.com",
    vote_id: voteId,
    incentive: token,
    test: false,
    next_vote_at: votedAt.getTime() / 1000 + 43_200,
    voted_at: votedAt.getTime() / 1000,
  });
  return POST(
    new Request("http://example.test/api/webhooks/shinobirank", {
      method: "POST",
      body,
      headers: {
        "x-toplist-timestamp": String(Date.now() / 1000),
        "x-toplist-signature": `sha256=${createHmac("sha256", key)
          .update(`${Date.now() / 1000}.${body}`)
          .digest("hex")}`,
      },
    }),
  );
};

const resetDailyVotes = () =>
  GET(
    new Request("http://example.test/api/daily-votes", {
      headers: { authorization: "Bearer test-daily-votes-cron" },
    }),
  );

describeWithDatabase("ShinobiRank vote recording", () => {
  let originalSecret: string | undefined;
  let originalCronSecret: string | undefined;

  beforeEach(async () => {
    originalSecret = env.SHINOBIRANK_WEBHOOK_SECRET;
    originalCronSecret = process.env.CRON_SECRET;
    env.SHINOBIRANK_WEBHOOK_SECRET = key;
    process.env.CRON_SECRET = "test-daily-votes-cron";
    const [clock] = await queryRawSql<{ day: string }>(
      "SELECT DATE_FORMAT(UTC_DATE(), '%Y-%m-%d') AS day",
    );
    today = new Date(`${clock!.day}T00:00:01Z`);
    yesterday = new Date(today.getTime() - 86_400_000);
    setSystemTime(today);
    await resetTables(userData, userVote, gameSetting);
    const database = await getTestDatabase();
    await database.insert(gameSetting).values({
      id: "daily-votes-timer",
      name: "daily-votes",
      value: 0,
      time: yesterday,
    });
    await insertUsers([
      { userId: "voter", reputationPoints: 0, reputationPointsTotal: 0 },
    ]);
    await insertUserVotes([
      {
        userId: "voter",
        secret: "vote-token",
        webGameCharts: true,
        webGameChartsVoteId: "webgamecharts-other-provider",
        webGameChartsVotedAt: today,
        topRankinGames: true,
        topRankinGamesVoteId: "other-provider",
        topRankinGamesVotedAt: today,
      },
    ]);
  });

  afterEach(() => {
    setSystemTime();
    resetServerModuleStubs();
    env.SHINOBIRANK_WEBHOOK_SECRET = originalSecret;
    if (originalCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalCronSecret;
  });

  it("records concurrent duplicate deliveries only once", async () => {
    const database = await getTestDatabase();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        updateUserVoteForShinobiRank(database, "vote-token", "123", today),
      ),
    );
    expect(results.filter((result) => result.rowsAffected > 0)).toHaveLength(1);
    expect(await readVote()).toMatchObject({
      shinobiRank: true,
      shinobiRankVoteId: "123",
      shinobiRankVotedAt: today,
    });
  });

  it.each([false, true])(
    "retains a midnight vote when yesterday's claimed state is %s",
    async (claimed) => {
      const database = await getTestDatabase();
      await database.update(userVote).set({
        shinobiRank: true,
        shinobiRankVoteId: "122",
        shinobiRankVotedAt: yesterday,
        topWebGames: true,
        claimed,
      });
      expect((await callback()).status).toBe(200);
      expect(await readVote()).toMatchObject({
        shinobiRank: true,
        shinobiRankVoteId: "123",
        shinobiRankVotedAt: today,
        claimed,
      });
      expect((await resetDailyVotes()).status).toBe(200);
      expect((await callback()).status).toBe(200);
      expect(await readVote()).toMatchObject({
        shinobiRank: true,
        shinobiRankVoteId: "123",
        shinobiRankVotedAt: today,
        topWebGames: false,
        claimed: false,
      });
      for (const site of ["mmohub", "arenaTop100", "topWebGames"]) {
        await updateUserVoteForHandleVote(database, site, today, "vote-token");
      }
      expect(
        (await (await callerFor(profileRouter, "voter")).claimVotes()).success,
      ).toBe(true);
      expect(await readVote()).toMatchObject({
        claimed: true,
        shinobiRank: true,
        shinobiRankVoteId: null,
        shinobiRankVotedAt: today,
        totalClaims: 1,
      });
    },
  );

  it("does not reuse a signed vote claimed before the daily reset", async () => {
    const database = await getTestDatabase();
    await database.update(userVote).set({
      mmoHub: true,
      arenaTop100: true,
      topWebGames: true,
    });
    expect((await callback()).status).toBe(200);
    const caller = await callerFor(profileRouter, "voter");
    expect((await caller.claimVotes()).success).toBe(true);
    expect((await resetDailyVotes()).status).toBe(200);
    const afterReset = await readVote();
    await database.update(userVote).set({ webGameCharts: true });
    await database.update(userVote).set({ topRankinGames: true });
    for (const site of ["mmohub", "arenaTop100", "topWebGames"]) {
      await updateUserVoteForHandleVote(database, site, today, afterReset!.secret);
    }
    // Both a receipt retry and a different same-day receipt must stay consumed,
    // even when delivered with the token rotated by the successful claim.
    expect((await callback(today, "123", afterReset!.secret)).status).toBe(200);
    expect((await callback(today, "124", afterReset!.secret)).status).toBe(200);
    expect((await caller.claimVotes()).success).toBe(false);
    expect(await readVote()).toMatchObject({
      claimed: false,
      shinobiRank: false,
      shinobiRankVoteId: null,
      shinobiRankVotedAt: today,
      totalClaims: 1,
    });
    expect(
      await database.query.userData.findFirst({
        where: eq(userData.userId, "voter"),
      }),
    ).toMatchObject({ reputationPoints: 1, reputationPointsTotal: 1 });
  });

  it("clears yesterday's vote and rejects a fresh retry before and after reset", async () => {
    const database = await getTestDatabase();
    await database.update(userVote).set({
      shinobiRank: true,
      shinobiRankVoteId: "122",
      shinobiRankVotedAt: yesterday,
    });
    expect(await (await callback(yesterday, "122")).json()).toBe("INVALID");
    expect((await resetDailyVotes()).status).toBe(200);
    expect(await (await callback(yesterday, "122")).json()).toBe("INVALID");
    expect(await readVote()).toMatchObject({
      shinobiRank: false,
      shinobiRankVoteId: "122",
      shinobiRankVotedAt: yesterday,
    });
    expect((await callback()).status).toBe(200);
    expect(await readVote()).toMatchObject({ shinobiRank: true });
  });

  it.each([false, true])(
    "rejects a callback that crosses UTC midnight before its write with an older receipt %s",
    async (hasOlderReceipt) => {
      const database = await getTestDatabase();
      if (hasOlderReceipt) {
        await database.update(userVote).set({
          shinobiRank: true,
          shinobiRankVoteId: "121",
          shinobiRankVotedAt: new Date(yesterday.getTime() - 86_400_000),
        });
      }
      stubDatabase(
        beforeStatements(
          database,
          userVote,
          [
            async () => {
              // The callback has passed its time checks; the daily reset wins the write race.
              setSystemTime(today);
              expect((await resetDailyVotes()).status).toBe(200);
            },
          ],
          { when: (values) => values.shinobiRank === true },
        ),
      );
      const votedAt = new Date(today.getTime() - 2_000);
      setSystemTime(votedAt);
      expect(await (await callback(votedAt)).json()).toBe("OK");
      expect(await readVote()).toMatchObject({ shinobiRank: false });
      for (const site of ["mmohub", "arenaTop100", "topWebGames"]) {
        await updateUserVoteForHandleVote(database, site, today, "vote-token");
      }
      expect(
        (await (await callerFor(profileRouter, "voter")).claimVotes()).success,
      ).toBe(false);
      expect(
        await database.query.userData.findFirst({
          where: eq(userData.userId, "voter"),
        }),
      ).toMatchObject({ reputationPoints: 0, reputationPointsTotal: 0 });
      expect(await readVote()).toMatchObject({ totalClaims: 0 });
    },
  );

  it.each([-1, 1])(
    "rejects a signed vote %s UTC days from the database execution day",
    async (offset) => {
      const database = await getTestDatabase();
      const result = await updateUserVoteForShinobiRank(
        database,
        "vote-token",
        "123",
        new Date(today.getTime() + offset * 86_400_000),
      );
      expect(result.rowsAffected).toBe(0);
      expect(await readVote()).toMatchObject({
        shinobiRank: false,
        shinobiRankVoteId: null,
        shinobiRankVotedAt: null,
      });
    },
  );

  it("persists the signed vote time rather than the retry delivery time", async () => {
    setSystemTime(new Date(today.getTime() + 239_000));
    expect((await callback()).status).toBe(200);
    expect((await resetDailyVotes()).status).toBe(200);
    expect(await readVote()).toMatchObject({
      shinobiRank: true,
      shinobiRankVotedAt: today,
    });
  });

  it("does not let the unsigned legacy endpoint complete the signed site", async () => {
    const database = await getTestDatabase();
    await updateUserVoteForHandleVote(database, "shinobiRank", today, "vote-token");
    expect(await readVote()).toMatchObject({
      shinobiRank: false,
      shinobiRankVoteId: null,
      shinobiRankVotedAt: null,
    });
  });

  it("ignores unknown tokens and refuses same-day refills after a claim", async () => {
    const database = await getTestDatabase();
    await updateUserVoteForShinobiRank(database, "wrong-token", "123", today);
    expect(await readVote()).toMatchObject({ shinobiRank: false });
    await updateUserVoteForShinobiRank(database, "vote-token", "123", today);
    await database
      .update(userVote)
      .set({ claimed: true, shinobiRank: false })
      .where(eq(userVote.userId, "voter"));
    await updateUserVoteForShinobiRank(database, "vote-token", "124", today);
    expect(await readVote()).toMatchObject({
      shinobiRank: false,
      shinobiRankVoteId: "123",
      claimed: true,
    });
  });
});
