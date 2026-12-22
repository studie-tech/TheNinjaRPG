import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  anbuSquad,
  auctionBid,
  auctionListing,
  bounty,
  bountySignup,
  forumBoard,
  forumGrant,
  forumSection,
  forumThread,
  item,
  jutsu,
  linkPromotion,
  quest,
  questHistory,
  userData,
  userItem,
  village,
} from "@/drizzle/schema";
import { getForumContext } from "@/libs/forum";
import { anbuRouter } from "@/server/api/routers/anbu";
import { auctionRouter } from "@/server/api/routers/auction";
import { bountyRouter } from "@/server/api/routers/bounty";
import { linkPromotionRouter } from "@/server/api/routers/linkpromotion";
import { logsRouter } from "@/server/api/routers/logs";
import { profileRouter } from "@/server/api/routers/profile";
import { questsRouter } from "@/server/api/routers/quests";
import { villageMissionRouter } from "@/server/api/routers/villageMission";
import {
  insertItems,
  insertJutsus,
  insertQuestHistory,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const player = "view-player";
const staff = "view-staff";
const staffAsPlayer = "view-staff-as-player";

/**
 * Staff who play as a regular player read exactly what a player in their place reads, and
 * staff who do not keep every staff view.
 */
describeWithDatabase("staff playing as a regular player", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(
      actionLog,
      anbuSquad,
      auctionBid,
      auctionListing,
      bounty,
      bountySignup,
      forumBoard,
      forumGrant,
      forumSection,
      forumThread,
      item,
      jutsu,
      linkPromotion,
      quest,
      questHistory,
      userData,
      userItem,
      village,
    );
    const viewer = { level: 50, rank: "JONIN", villageId: "home" } as const;
    await insertUsers([
      { ...viewer, userId: player, username: "Player" },
      { ...viewer, userId: staff, username: "Staff", role: "OWNER" },
      {
        ...viewer,
        userId: staffAsPlayer,
        username: "StaffAsPlayer",
        role: "OWNER",
        playsAsPlayer: true,
      },
      { userId: "seller", username: "Seller", villageId: "away", level: 50 },
      { userId: "buyer", username: "Buyer", villageId: "away", level: 50 },
      { userId: "neighbour", username: "Neighbour", villageId: "home" },
    ]);
    await (await getTestDatabase()).insert(village).values({
      id: "home",
      name: "Home",
      sector: 1,
      kageId: "neighbour",
      type: "VILLAGE",
    } as never);
  });

  afterEach(() => vi.restoreAllMocks());

  /** What each viewer reads, in the order player, staff playing as one, staff. */
  const readAll = async <T>(read: (userId: string) => Promise<T>) => [
    await read(player),
    await read(staffAsPlayer),
    await read(staff),
  ];

  it("keeps other players' direct trades and out-of-band auctions private", async () => {
    await insertItems([{ id: "lot", name: "Lot", canBeTraded: true }]);
    await insertUserItems(
      ["open", "direct", "low-band"].map((id) => ({
        id: `${id}-stack`,
        itemId: "lot",
        userId: "seller",
        isInAuction: true,
      })),
    );
    const listing = (id: string) => ({
      id,
      sellerId: "seller",
      userItemId: `${id}-stack`,
      itemId: "lot",
      quantity: 1,
      listingType: "AUCTION" as const,
      startingPrice: 10,
      currentPrice: 10,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    await (await getTestDatabase())
      .insert(auctionListing)
      .values([
        listing("open"),
        { ...listing("direct"), listingType: "DIRECT", targetUserId: "buyer" },
        { ...listing("low-band"), bidderMinLevel: 1, bidderMaxLevel: 10 },
      ]);
    const listed = await readAll(async (userId) =>
      (
        await (await callerFor(auctionRouter, userId)).getAuctionListings({ limit: 10 })
      ).data
        .map((row) => row.id)
        .sort(),
    );
    expect(listed).toEqual([["open"], ["open"], ["direct", "low-band", "open"]]);
  });

  it("hides bounties on villagers and who placed the others", async () => {
    const row = (id: string, targetUserId: string, creatorUserId: string) => ({
      id,
      targetUserId,
      creatorUserId,
      amountRyo: 1000,
      originalAmountRyo: 1000,
    });
    await (await getTestDatabase())
      .insert(bounty)
      .values([row("own", "neighbour", "seller"), row("foreign", "seller", "buyer")]);
    const boards = await readAll(async (userId) =>
      (await (await callerFor(bountyRouter, userId)).board({ limit: 20 })).data
        .map((entry) => [entry.id, entry.creatorUser?.username ?? null])
        .sort(),
    );
    expect(boards).toEqual([
      [["foreign", null]],
      [["foreign", null]],
      [
        ["foreign", "Buyer"],
        ["own", "Seller"],
      ],
    ]);
  });

  it("leaves changes to unreleased content out of the content log", async () => {
    await insertJutsus([
      { id: "released", hidden: false },
      { id: "unreleased", hidden: true },
    ]);
    await (await getTestDatabase()).insert(actionLog).values(
      ["released", "unreleased"].map((relatedId) => ({
        id: `log-${relatedId}`,
        userId: "seller",
        tableName: "jutsu",
        changes: [],
        relatedId,
        relatedMsg: `Update: ${relatedId}`,
      })),
    );
    const logs = await readAll(async (userId) =>
      (
        await (
          await callerFor(logsRouter, userId)
        ).getContentChanges({
          logtype: "jutsu",
          limit: 50,
        } as never)
      ).data
        .map((entry) => entry.relatedId)
        .sort(),
    );
    expect(logs).toEqual([["released"], ["released"], ["released", "unreleased"]]);
  });

  it("offers no staff controls on the Village Mission or foreign ANBU squads", async () => {
    await (await getTestDatabase()).insert(anbuSquad).values({
      id: "squad",
      image: "",
      name: "Squad",
      villageId: "away",
      kageOrderId: "kage-order",
      leaderOrderId: "leader-order",
    });
    const missions = await readAll(async (userId) =>
      (await callerFor(villageMissionRouter, userId)).get({ id: "home" }),
    );
    expect(missions.map((mission) => mission?.isStaff)).toEqual([false, false, true]);
    const squads = await readAll(async (userId) =>
      (await callerFor(anbuRouter, userId)).getAll({ villageId: "away" }),
    );
    expect(squads.map((rows) => rows?.length ?? null)).toEqual([null, null, 1]);
  });

  it("closes staff boards and moderation in the forum but keeps personal grants", async () => {
    const db = await getTestDatabase();
    await db.insert(forumSection).values([
      { id: "public", name: "Community", summary: "", policy: {} },
      {
        id: "private",
        name: "Staff",
        summary: "",
        policy: { view: "STAFF", read: "STAFF", create: "STAFF" },
      },
    ]);
    await db.insert(forumBoard).values([
      { id: "general", name: "General", summary: "", sectionId: "public" },
      { id: "help", name: "Help", summary: "", sectionId: "public" },
      { id: "staff-room", name: "Staff room", summary: "", sectionId: "private" },
    ]);
    await db.insert(forumGrant).values({
      id: "granted",
      userId: staffAsPlayer,
      scope: "BOARD",
      scopeId: "help",
      permissions: ["moderate"],
      denies: [],
    });
    const access = await readAll(async (userId) => {
      const context = await getForumContext(db, userId);
      return {
        canManage: context.canManage,
        read: context.boards.filter((b) => b.permissions.read).map((b) => b.id),
        moderate: context.boards.filter((b) => b.permissions.moderate).map((b) => b.id),
      };
    });
    const visible = ["general", "help"];
    const all = [...visible, "staff-room"];
    for (const row of access) {
      row.read.sort();
      row.moderate.sort();
    }
    expect(access).toEqual([
      { canManage: false, read: visible, moderate: [] },
      { canManage: false, read: visible, moderate: ["help"] },
      { canManage: true, read: all, moderate: all },
    ]);
  });

  it("keeps private PvP records private without touching what staff edit", async () => {
    await insertUsers([
      { userId: "private", username: "Private", showPvpRecord: false, pvpWins: 7 },
    ]);
    await insertUserItems([{ id: "carried", itemId: "kunai", userId: "private" }]);
    await insertItems([{ id: "kunai", name: "Kunai" }]);
    const profiles = await readAll(async (userId) =>
      (await callerFor(profileRouter, userId)).getPublicUser({ userId: "private" }),
    );
    expect(profiles.map((profile) => profile?.pvpWins)).toEqual([null, null, 7]);
    // The staff edit form submits this list, so an empty one would remove the items.
    expect(profiles.map((profile) => profile?.items.length)).toEqual([0, 1, 1]);
  });

  it("lists only their own link promotions", async () => {
    await (await getTestDatabase()).insert(linkPromotion).values({
      id: "promotion",
      userId: "seller",
      url: "https://example.com/post",
      points: 0,
      reviewed: false,
    } as never);
    const promotions = await readAll(async (userId) =>
      (
        await (
          await callerFor(linkPromotionRouter, userId)
        ).getLinkPromotions({
          limit: 10,
        })
      ).data.map((row) => row.id),
    );
    expect(promotions).toEqual([[], [], ["promotion"]]);
  });

  it("lets only staff using their role abandon a starter chapter", async () => {
    await insertQuests([{ id: "chapter", questType: "starter" }]);
    await insertQuestHistory(
      [player, staffAsPlayer, staff].map((userId) => ({
        id: `history-${userId}`,
        userId,
        questId: "chapter",
        questType: "starter" as const,
      })),
    );
    const results = await readAll(async (userId) =>
      (await callerFor(questsRouter, userId)).abandon({ id: "chapter" }),
    );
    expect(results.map((result) => result.success)).toEqual([false, false, true]);
    const db = await getTestDatabase();
    const open = await db.query.questHistory.findMany({
      where: eq(questHistory.questId, "chapter"),
    });
    expect(open.filter((row) => !row.endAt).map((row) => row.userId)).not.toContain(
      staff,
    );
  });
});
