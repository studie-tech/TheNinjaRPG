import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { historicalAvatar, userAttribute, userData } from "@/drizzle/schema";
import * as replicate from "@/libs/replicate";
import { avatarRouter } from "@/server/api/routers/avatar";
import * as avatarImages from "@/server/utils/avatarImages";
import { insertUsers } from "../../../setup/factories";
import { beforeStatements, holdReads, overrideQuery } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";
import { countUserReads } from "../../../setup/userReads";

const userId = "avatar-cache-user";
const avatar = "https://example.com/cache-avatar.png";
const avatarLight = "https://example.com/cache-avatar-thumb.png";
const generatedBytes = Buffer.from("generated-avatar-bytes");

describeWithDatabase("Avatar cache reconciliation", () => {
  beforeEach(async () => {
    await resetTables(historicalAvatar, userAttribute, userData);
    await insertUsers([{ userId, username: "AvatarCache" } as never]);
  });

  afterEach(() => vi.restoreAllMocks());

  const stubGeneration = () => {
    vi.spyOn(replicate, "getAvatarPrompt").mockResolvedValue("A ninja");
    vi.spyOn(replicate, "generateFastImageReplicate").mockResolvedValue(generatedBytes);
    vi.spyOn(avatarImages, "publishAvatarWithThumbnail").mockResolvedValue({
      avatarUrl: avatar,
      thumbnailUrl: avatarLight,
    });
  };

  it("returns generated URLs and the confirmed debit without rereading the user", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 10 })
      .where(eq(userData.userId, userId));
    stubGeneration();
    const counted = countUserReads(
      beforeStatements(database, userData, [
        () =>
          database
            .update(userData)
            .set({ reputationPoints: sql`${userData.reputationPoints} + 5` })
            .where(eq(userData.userId, userId)),
      ]),
    );
    const result = await callerForDatabase(
      avatarRouter,
      userId,
      counted.client,
    ).createAvatar();
    expect(result.success).toBe(true);
    expect(avatarImages.publishAvatarWithThumbnail).toHaveBeenCalledWith(
      generatedBytes,
    );
    expect(result.userPatch).toEqual({ avatar, avatarLight });
    expect(result.userDelta).toEqual({ reputationPoints: -1 });
    expect(counted.getReads()).toBe(1);
    expect(
      await database.query.userData.findFirst({
        columns: { avatar: true, avatarLight: true, reputationPoints: true },
        where: eq(userData.userId, userId),
      }),
    ).toEqual({ avatar, avatarLight, reputationPoints: 14 });
    expect(
      await database.query.historicalAvatar.findFirst({
        columns: { avatar: true, avatarLight: true },
        where: eq(historicalAvatar.userId, userId),
      }),
    ).toEqual<typeof result.userPatch>(result.userPatch);
  });

  it("preloads prompt attributes upfront and forwards a bounded generation signal", async () => {
    const database = await getTestDatabase();
    await database.insert(userAttribute).values({
      id: "attr-1",
      userId,
      attribute: "blue eyes",
    });
    let attributeReads = 0;
    const observed = overrideQuery(database, "userAttribute", {
      findMany: (read, ...args) => {
        attributeReads += 1;
        return read(...args);
      },
    });
    vi.spyOn(replicate, "generateFastImageReplicate").mockResolvedValue(generatedBytes);
    vi.spyOn(avatarImages, "publishAvatarWithThumbnail").mockResolvedValue({
      avatarUrl: avatar,
      thumbnailUrl: avatarLight,
    });
    const caller = callerForDatabase(avatarRouter, userId, observed);

    await database
      .update(userData)
      .set({ reputationPoints: 1 })
      .where(eq(userData.userId, userId));
    const result = await caller.createAvatar();
    expect(result.success).toBe(true);
    // Attributes are read once upfront, never reread inside getAvatarPrompt.
    expect(attributeReads).toBe(1);
    expect(replicate.generateFastImageReplicate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining("blue eyes"),
        disable_safety_checker: true,
        aspect_ratio: "1:1",
        signal: expect.any(AbortSignal),
        fluxTimeoutMs: 25_000,
      }),
    );
  });

  it("does not charge reputation when loading prompt attributes fails", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 2 })
      .where(eq(userData.userId, userId));
    const observed = overrideQuery(database, "userAttribute", {
      findMany: () => Promise.reject(new Error("Attribute read failed")),
    });
    stubGeneration();
    const caller = callerForDatabase(avatarRouter, userId, observed);

    await expect(caller.createAvatar()).rejects.toThrow("Attribute read failed");
    expect(replicate.generateFastImageReplicate).not.toHaveBeenCalled();
    expect(
      (await database.query.userData.findFirst({ where: eq(userData.userId, userId) }))
        ?.reputationPoints,
    ).toBe(2);
    expect(
      await database.query.historicalAvatar.findMany({
        where: eq(historicalAvatar.userId, userId),
      }),
    ).toEqual([]);
  });

  it("returns the saved null thumbnail when generation has no thumbnail", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 1 })
      .where(eq(userData.userId, userId));
    stubGeneration();
    vi.spyOn(avatarImages, "publishAvatarWithThumbnail").mockResolvedValue({
      avatarUrl: avatar,
      thumbnailUrl: null,
    });
    const result = await callerForDatabase(
      avatarRouter,
      userId,
      database,
    ).createAvatar();
    expect(result.success).toBe(true);
    expect(result.userPatch).toEqual({ avatar, avatarLight: null });
    expect(result.userDelta).toEqual({ reputationPoints: -1 });
  });

  it("stores the optimized generation URL in both the profile and avatar history", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 1 })
      .where(eq(userData.userId, userId));
    stubGeneration();
    const optimized = "https://ui0arpl8sm.ufs.sh/f/generated-optimized.webp";
    vi.spyOn(avatarImages, "publishAvatarWithThumbnail").mockResolvedValue({
      avatarUrl: optimized,
      thumbnailUrl: avatarLight,
    });
    const result = await callerForDatabase(
      avatarRouter,
      userId,
      database,
    ).createAvatar();
    expect(result.userPatch).toEqual({ avatar: optimized, avatarLight });
    expect(
      (await database.query.userData.findFirst({ where: eq(userData.userId, userId) }))
        ?.avatar,
    ).toBe(optimized);
    expect(
      (
        await database.query.historicalAvatar.findFirst({
          where: eq(historicalAvatar.userId, userId),
        })
      )?.avatar,
    ).toBe(optimized);
  });

  it("confirms no profile change or history write when the generated file upload fails", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 1 })
      .where(eq(userData.userId, userId));
    const before = await database.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    stubGeneration();
    vi.spyOn(avatarImages, "publishAvatarWithThumbnail").mockResolvedValue({
      avatarUrl: undefined,
      thumbnailUrl: null,
    });
    const writeHistory = vi.fn(async () => undefined);
    const counted = countUserReads(
      beforeStatements(database, historicalAvatar, [writeHistory]),
    );
    const result = await callerForDatabase(
      avatarRouter,
      userId,
      counted.client,
    ).createAvatar();
    expect(result).toEqual({
      success: false,
      message:
        "Your portrait could not be finished, and you were not charged. Please try again.",
      userDelta: { reputationPoints: 0 },
    });
    expect(counted.getReads()).toBe(1);
    expect(counted.getUserWrites()).toBe(2);
    expect(writeHistory).not.toHaveBeenCalled();
    expect(
      await database.query.userData.findFirst({
        where: eq(userData.userId, userId),
      }),
    ).toEqual(before);
    expect(
      await database.query.historicalAvatar.findMany({
        where: eq(historicalAvatar.userId, userId),
      }),
    ).toEqual([]);
  });

  it("does not return a patch or debit when the guarded payment loses its balance", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 1 })
      .where(eq(userData.userId, userId));
    stubGeneration();
    const counted = countUserReads(
      beforeStatements(database, userData, [
        () =>
          database
            .update(userData)
            .set({ reputationPoints: 0 })
            .where(eq(userData.userId, userId)),
      ]),
    );
    const result = await callerForDatabase(
      avatarRouter,
      userId,
      counted.client,
    ).createAvatar();
    expect(result.success).toBe(false);
    expect(result.userPatch).toBeUndefined();
    expect(result.userDelta).toBeUndefined();
    expect(counted.getReads()).toBe(1);
    expect(replicate.generateFastImageReplicate).not.toHaveBeenCalled();
    // A refused reservation does not generate or enter selectable history.
    expect(
      await database.query.historicalAvatar.findMany({
        where: eq(historicalAvatar.userId, userId),
      }),
    ).toEqual([]);
  });

  it("generates only one paid avatar when concurrent requests share the same balance", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 1 })
      .where(eq(userData.userId, userId));
    stubGeneration();
    const caller = callerForDatabase(
      avatarRouter,
      userId,
      holdReads(database, "userData", 2),
    );
    const results = await Promise.all([caller.createAvatar(), caller.createAvatar()]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(replicate.generateFastImageReplicate).toHaveBeenCalledTimes(1);
    expect(avatarImages.publishAvatarWithThumbnail).toHaveBeenCalledTimes(1);
    expect(
      (await database.query.userData.findFirst({ where: eq(userData.userId, userId) }))
        ?.reputationPoints,
    ).toBe(0);
    expect(
      await database.query.historicalAvatar.findMany({
        where: eq(historicalAvatar.userId, userId),
      }),
    ).toHaveLength(1);
  });

  it("refunds generation exceptions without overwriting concurrent earnings", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 1 })
      .where(eq(userData.userId, userId));
    stubGeneration();
    vi.spyOn(replicate, "generateFastImageReplicate").mockImplementation(async () => {
      await database
        .update(userData)
        .set({ reputationPoints: sql`${userData.reputationPoints} + 5` })
        .where(eq(userData.userId, userId));
      throw new Error("Generation unavailable");
    });
    const caller = callerForDatabase(avatarRouter, userId, database);
    await expect(caller.createAvatar()).rejects.toThrow("Generation unavailable");
    expect(
      (await database.query.userData.findFirst({ where: eq(userData.userId, userId) }))
        ?.reputationPoints,
    ).toBe(6);
    expect(
      await database.query.historicalAvatar.findMany({
        where: eq(historicalAvatar.userId, userId),
      }),
    ).toEqual([]);
  });

  it("refunds a provider timeout and answers with a message the player can act on", async () => {
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ reputationPoints: 1 })
      .where(eq(userData.userId, userId));
    stubGeneration();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(replicate, "generateFastImageReplicate")
      .mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"))
      .mockResolvedValueOnce(generatedBytes);
    const caller = callerForDatabase(avatarRouter, userId, database);
    expect(await caller.createAvatar()).toEqual({
      success: false,
      message:
        "Your portrait could not be finished, and you were not charged. Please try again.",
      userDelta: { reputationPoints: 0 },
    });
    expect(avatarImages.publishAvatarWithThumbnail).not.toHaveBeenCalled();
    expect(
      await database.query.userData.findFirst({
        columns: { avatar: true, reputationPoints: true },
        where: eq(userData.userId, userId),
      }),
    ).toEqual({ avatar: null, reputationPoints: 1 });
    // The refunded point pays for the next try.
    expect((await caller.createAvatar()).success).toBe(true);
    expect(
      await database.query.historicalAvatar.findMany({
        where: eq(historicalAvatar.userId, userId),
      }),
    ).toHaveLength(1);
  });

  it("returns the saved avatar and thumbnail together without generating either", async () => {
    const database = await getTestDatabase();
    await database.insert(historicalAvatar).values({
      id: 11,
      userId,
      avatar,
      avatarLight,
      done: true,
      status: "success",
    });
    const counted = countUserReads(database);
    const caller = callerForDatabase(avatarRouter, userId, counted.client);
    const result = await caller.updateAvatar({ avatar: 11, type: "user" });
    expect(counted.getReads()).toBe(1);
    expect(result.success).toBe(true);
    expect(result.userPatch).toEqual({ avatar, avatarLight });
    const saved = await database.query.userData.findFirst({
      columns: { avatar: true, avatarLight: true },
      where: eq(userData.userId, userId),
    });
    expect(result.userPatch).toEqual(saved);
    expect(counted.getUserWrites()).toBe(1);
    // Selecting the active pair succeeds without relying on driver no-op row counts.
    const repeated = await caller.updateAvatar({ avatar: 11, type: "user" });
    expect(repeated.success).toBe(true);
    expect(repeated.userPatch).toEqual({ avatar, avatarLight });
    expect(counted.getReads()).toBe(2);
    expect(counted.getUserWrites()).toBe(1);
  });

  it("does not supply a user patch when history is missing", async () => {
    const caller = await callerFor(avatarRouter, userId);
    const result = await caller.updateAvatar({ avatar: 99, type: "user" });
    expect(result.success).toBe(false);
    expect(result.userPatch).toBeUndefined();
  });

  it("does not supply a user patch when the avatar belongs to another player", async () => {
    const database = await getTestDatabase();
    await database.insert(historicalAvatar).values({
      id: 11,
      userId: "other-avatar-user",
      avatar,
      avatarLight,
      done: true,
      status: "success",
    });
    const caller = await callerFor(avatarRouter, userId);
    const result = await caller.updateAvatar({ avatar: 11, type: "user" });
    expect(result.success).toBe(false);
    expect(result.userPatch).toBeUndefined();
  });
});
