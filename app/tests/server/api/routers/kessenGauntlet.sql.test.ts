import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  item,
  kessenGauntlet,
  kessenMatch,
  kessenNpcProgress,
  kessenProgress,
  userData,
} from "@/drizzle/schema";
import { kessenCardToCardData } from "@/libs/kessen/catalog";
import { starterDeck } from "@/libs/kessen/deck";
import { kessenRouter } from "@/server/api/routers/kessen";
import { kessenGauntletRouter } from "@/server/api/routers/kessenGauntlet";
import { CARD_ITEM_DEFAULTS } from "@/validators/itemCard";
import type { KessenGauntletConfiguration } from "@/validators/kessenGauntlet";
import { KESSEN_SEED_CATALOG } from "../../../libs/kessen/fixtures/catalog";
import { insertItems, insertUsers } from "../../../setup/factories";
import {
  beforeTransaction,
  failStatements,
  inTransactions,
} from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const configuration = (): KessenGauntletConfiguration => ({
  mapImage: "https://uploadthing.b-cdn.net/f/test-map.webp",
  boardImage: "https://uploadthing.b-cdn.net/f/test-board.webp",
  opponents: [
    {
      aiId: "gauntlet-ai",
      location: "East gate",
      tier: "GENIN",
      x: 65,
      y: 40,
      ...starterDeck("AKIKAZE"),
    },
  ],
});

describeWithDatabase("staff Kessen Gauntlet", () => {
  beforeEach(async () => {
    await resetTables(
      kessenGauntlet,
      kessenMatch,
      kessenProgress,
      kessenNpcProgress,
      item,
      userData,
    );
    await insertUsers([
      { userId: "staff", username: "Staff", role: "CONTENT", status: "AWAKE" },
      { userId: "player", username: "Player", status: "AWAKE" },
      { userId: "gauntlet-ai", username: "Gatekeeper", isAi: true, isGauntlet: true },
    ]);
    await insertItems(
      KESSEN_SEED_CATALOG.map((card) => ({
        ...CARD_ITEM_DEFAULTS,
        id: card.id,
        name: card.variant === "FORBIDDEN" ? card.id : card.name,
        rarity: card.rarity,
        itemType: "CARD",
        cardData: kessenCardToCardData(card),
      })),
    );
  });

  it("restricts configuration reads and writes to content editors", async () => {
    const player = await callerFor(kessenGauntletRouter, "player");
    await expect(player.get()).rejects.toThrow("Content editing permission required");
    expect(
      (await player.save({ revision: 0, configuration: configuration() })).success,
    ).toBe(false);
    expect(await (await getTestDatabase()).select().from(kessenGauntlet)).toHaveLength(
      0,
    );
  });

  it("rejects invalid decks, non-Gauntlet identities and duplicate opponents", async () => {
    const staff = await callerFor(kessenGauntletRouter, "staff");
    const invalid = configuration();
    invalid.opponents[0]!.cards = [];
    await expect(staff.save({ revision: 0, configuration: invalid })).rejects.toThrow();
    const wrongAi = configuration();
    wrongAi.opponents[0]!.aiId = "player";
    expect((await staff.save({ revision: 0, configuration: wrongAi })).success).toBe(
      false,
    );
    const small = configuration();
    small.opponents[0]!.cards = [{ itemId: "kessen-kajioka", count: 1 }];
    expect((await staff.save({ revision: 0, configuration: small })).success).toBe(
      false,
    );
    const duplicate = configuration();
    duplicate.opponents.push(duplicate.opponents[0]!);
    await expect(
      staff.save({ revision: 0, configuration: duplicate }),
    ).rejects.toThrow();
  });

  it("allows only one concurrent save for each revision, including first creation", async () => {
    const staff = await callerFor(kessenGauntletRouter, "staff");
    const request = { revision: 0, configuration: configuration() };
    const first = await Promise.all([staff.save(request), staff.save(request)]);
    expect(first.filter((result) => result.success)).toHaveLength(1);
    const next = await Promise.all([
      staff.save({ ...request, revision: 1 }),
      staff.save({ ...request, revision: 1 }),
    ]);
    expect(next.filter((result) => result.success)).toHaveLength(1);
    expect((await staff.get()).revision).toBe(2);
  });

  it("rolls back a failed backfill and leaves wins untouched if another editor wins the revision", async () => {
    const database = await getTestDatabase();
    const staff = await callerFor(kessenGauntletRouter, "staff");
    const original = configuration();
    await staff.save({ revision: 0, configuration: original });
    await database.insert(kessenNpcProgress).values({
      userId: "player",
      npcKey: "gauntlet:gauntlet-ai",
      firstWinAt: new Date(),
    });
    const request = { revision: 1, configuration: { ...original, published: false } };
    const broken = inTransactions(database, (tx) =>
      failStatements(tx, kessenNpcProgress),
    );
    await expect(
      callerForDatabase(kessenGauntletRouter, "staff", broken).save(request),
    ).rejects.toThrow("Statement failed on purpose");
    expect((await staff.get()).revision).toBe(1);
    const racing = beforeTransaction(database, async () => {
      expect((await staff.save({ revision: 1, configuration: original })).success).toBe(
        true,
      );
    });
    expect(
      (await callerForDatabase(kessenGauntletRouter, "staff", racing).save(request))
        .success,
    ).toBe(false);
    expect(await database.select().from(kessenNpcProgress)).toHaveLength(1);
    expect((await staff.get()).revision).toBe(2);
  });
  it("preserves completed legacy rosters through unpublishing and adding a required AI", async () => {
    const staff = await callerFor(kessenGauntletRouter, "staff");
    const player = await callerFor(kessenRouter, "player");
    const original = configuration();
    const database = await getTestDatabase();
    await insertUsers([
      { userId: "new-guard", username: "Second", isAi: true, isGauntlet: true },
    ]);
    expect((await staff.save({ revision: 0, configuration: original })).success).toBe(
      true,
    );
    await database.insert(kessenNpcProgress).values(
      ["kazehiko", "gauntlet:gauntlet-ai"].map((npcKey) => ({
        userId: "player",
        npcKey,
        firstWinAt: new Date(),
      })),
    );
    expect(
      (
        await staff.save({
          revision: 1,
          configuration: { ...original, published: false },
        })
      ).success,
    ).toBe(true);
    expect((await player.getHub()).chapters).toHaveLength(0);
    const opponent = { ...original.opponents[0]!, id: "east", aiId: "new-guard" };
    expect(
      (
        await staff.save({
          revision: 2,
          configuration: {
            ...original,
            published: true,
            opponents: [...original.opponents, opponent],
            chapters: [{ ...original, id: "mountain", opponents: [opponent] }],
          },
        })
      ).success,
    ).toBe(true);
    const hub = await player.getHub();
    expect(hub.chapters?.[0]).toMatchObject({ count: 1, complete: true });
    expect(hub.chapters?.[1]?.lockReason).toBeNull();
  });
  it("keeps Academy progression and snapshots a custom match across edits and removal", async () => {
    const database = await getTestDatabase();
    const staff = await callerFor(kessenGauntletRouter, "staff");
    expect(
      (await staff.save({ revision: 0, configuration: configuration() })).success,
    ).toBe(true);
    const player = await callerFor(kessenRouter, "player");
    const hub = await player.getHub();
    expect(hub.mapImage).toBe(configuration().mapImage);
    expect(
      hub.circuit.find((npc) => npc.key === "gauntlet:gauntlet-ai")?.lockReason,
    ).toBe("Beat Kazehiko.");
    const request = {
      npcKey: "gauntlet:gauntlet-ai",
      mode: "standard" as const,
      deck: { source: "loaner" as const, faction: "AKIKAZE" as const },
    };
    expect((await player.startMatch(request)).success).toBe(false);
    await database.insert(kessenProgress).values({
      userId: "player",
      academy: { "first-blood": "done" },
      seenKeywords: [],
      npcWinsToday: {},
    });
    await database
      .insert(kessenNpcProgress)
      .values({ userId: "player", npcKey: "kazehiko", firstWinAt: new Date() });
    const started = await player.startMatch(request);
    expect(started.success, started.message).toBe(true);
    if (!started.success || !started.match) throw new Error(started.message);
    expect(started.match.opponent?.name).toBe("Gatekeeper");
    expect(started.match.opponent?.standard.dropTable).toBe("NOVICE");
    expect(started.match.boardImage).toBe(configuration().boardImage);
    await staff.save({
      revision: 1,
      configuration: { ...configuration(), opponents: [] },
    });
    await database
      .update(userData)
      .set({ isGauntlet: false, username: "Renamed" })
      .where(eq(userData.userId, "gauntlet-ai"));
    const resumed = await player.getMatch({ matchId: started.match.id });
    expect(resumed.match?.opponent?.name).toBe("Gatekeeper");
    const turn = await player.playTurn({
      matchId: started.match.id,
      version: resumed.match!.version,
      action: { t: "mull", cards: [] },
    });
    expect(turn.success, turn.message).toBe(true);
    expect(turn.match?.opponent).toEqual(started.match.opponent);
    const [stored] = await database
      .select()
      .from(kessenMatch)
      .where(eq(kessenMatch.id, started.match.id));
    expect(stored?.state.opponent).toEqual(started.match.opponent);
    expect((await player.startMatch(request)).success).toBe(false);
    expect(
      (await player.getHub()).circuit.some((npc) => npc.key === "gauntlet:gauntlet-ai"),
    ).toBe(false);
  });
});
