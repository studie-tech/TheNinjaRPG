import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { AI_PROFILE_MAX_RULES, NPC_AI_PROFILE_MAX_RULES } from "@/drizzle/constants";
import {
  aiProfile,
  item,
  jutsu,
  jutsuLoadout,
  userData,
  userItem,
  userJutsu,
} from "@/drizzle/schema";
import { aiRouter } from "@/server/api/routers/ai";
import {
  ActionEndTurn,
  ActionUseSpecificItem,
  ActionUseSpecificJutsu,
  AiRule,
  type AiRuleType,
  getBackupRules,
} from "@/validators/ai";
import { makeTag } from "../../../setup/combat";
import {
  insertDefaultAiProfile,
  insertItems,
  insertJutsus,
  insertUserItems,
  insertUsers,
} from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

const custom = (count: number): AiRuleType[] =>
  Array.from({ length: count }, () =>
    AiRule.parse({ conditions: [], action: ActionEndTurn.parse({}) }),
  );

const player = async () =>
  (await getTestDatabase()).query.userData.findFirst({
    where: eq(userData.userId, "player"),
    columns: { aiProfileId: true, jutsuLoadout: true },
  });
const loadouts = async () =>
  (await getTestDatabase()).query.jutsuLoadout.findMany({
    where: eq(jutsuLoadout.userId, "player"),
    columns: { id: true, customAi: true },
    with: { aiProfile: { columns: { id: true } } },
    orderBy: (table, { asc }) => [asc(table.id)],
  });

describeWithDatabase("AI rules per jutsu loadout", () => {
  beforeEach(async () => {
    await resetTables(aiProfile, jutsuLoadout, userData);
    await insertDefaultAiProfile();
    await insertUsers([
      { userId: "player", username: "player", jutsuLoadout: "l1" },
      { userId: "other", username: "other", jutsuLoadout: "o1" },
      { userId: "unloaded", username: "unloaded" },
      { userId: "staff", username: "staff", role: "CODER" },
      { userId: "admin", username: "admin", role: "CONTENT-ADMIN" },
      { userId: "bot", username: "bot", isAi: true },
    ]);
    await (await getTestDatabase()).insert(jutsuLoadout).values([
      { id: "l1", userId: "player", jutsuIds: [] },
      { id: "l2", userId: "player", jutsuIds: [] },
      { id: "o1", userId: "other", jutsuIds: [] },
    ]);
  });

  it("reads just the player's action choices in one query, skipping missing definitions", async () => {
    await resetTables(jutsu, item, userJutsu, userItem);
    await insertJutsus([{ id: "fire", name: "Fireball", range: 3, method: "SINGLE" }]);
    await insertItems([{ id: "scroll", name: "Scroll", range: 2, method: "SINGLE" }]);
    await (await getTestDatabase()).insert(userJutsu).values([
      { id: "owned", userId: "player", jutsuId: "fire" },
      { id: "gone", userId: "player", jutsuId: "removed" },
    ]);
    await insertUserItems([
      { userId: "player", itemId: "scroll", quantity: 2 },
      { userId: "other", itemId: "scroll" },
      { userId: "player", itemId: "missing" },
    ]);
    const api = await callerFor(aiRouter, "player");
    const { statements, result } = await recordQueries(() => api.getRuleChoices());
    expect(statements).toHaveLength(1);
    expect(result).toEqual({
      userId: "player",
      jutsus: [
        {
          jutsuId: "fire",
          jutsu: { name: "Fireball", target: "SELF", range: 3, method: "SINGLE" },
        },
      ],
      items: [
        {
          itemId: "scroll",
          equipped: "NONE",
          quantity: 2,
          item: { name: "Scroll", target: "CHARACTER", range: 2, method: "SINGLE" },
        },
      ],
    });
  });

  it("shows owned hidden actions only to editors outside player mode", async () => {
    await resetTables(jutsu, item, userJutsu, userItem);
    await insertJutsus([{ id: "secret", hidden: true }]);
    await insertItems([{ id: "sealed", hidden: true }]);
    const db = await getTestDatabase();
    await db.insert(userJutsu).values([
      { id: "mine", userId: "player", jutsuId: "secret" },
      { id: "theirs", userId: "staff", jutsuId: "secret" },
    ]);
    await insertUserItems([
      { userId: "player", itemId: "sealed" },
      { userId: "staff", itemId: "sealed" },
    ]);
    const api = await callerFor(aiRouter, "player");
    const staff = await callerFor(aiRouter, "staff");
    expect(await api.getRuleChoices()).toEqual({
      userId: "player",
      jutsus: [],
      items: [],
    });
    expect(await staff.getRuleChoices()).toMatchObject({
      jutsus: [{ jutsuId: "secret" }],
      items: [{ itemId: "sealed" }],
    });
    await db
      .update(userData)
      .set({ playsAsPlayer: true })
      .where(eq(userData.userId, "staff"));
    expect(await staff.getRuleChoices()).toEqual({
      userId: "staff",
      jutsus: [],
      items: [],
    });
  });

  it("names only visible jutsu and items a player's rules may not use", async () => {
    await resetTables(jutsu, item, userJutsu, userItem);
    await insertJutsus([
      { id: "jump", name: "Flash Step", effects: [makeTag("move")] },
      { id: "secret", name: "Secret Step", hidden: true, effects: [makeTag("move")] },
      { id: "fire", name: "Fireball", effects: [makeTag("damage")] },
    ]);
    await insertItems([
      {
        id: "scroll",
        name: "Toad Scroll",
        effects: [makeTag("summon", { aiId: "bot" })],
      },
      {
        id: "sealed",
        name: "Sealed Scroll",
        hidden: true,
        effects: [makeTag("summon", { aiId: "bot" })],
      },
    ]);
    const api = await callerFor(aiRouter, "player");
    await api.toggleAiProfile({ aiId: "player", custom: true });
    const id = (await player())?.aiProfileId as string;
    const saveRules = (...actions: AiRuleType["action"][]) =>
      api.updateAiProfile({
        id,
        rules: actions.map((action) => AiRule.parse({ conditions: [], action })),
        includeDefaultRules: true,
      });
    const fire = ActionUseSpecificJutsu.parse({ jutsuId: "fire" });
    const secret = ActionUseSpecificJutsu.parse({ jutsuId: "secret" });
    const sealed = ActionUseSpecificItem.parse({ itemId: "sealed" });
    expect(await saveRules(secret, sealed)).toEqual({
      success: false,
      message: "AI rules cannot use jutsu or items that move or summon",
    });
    expect(
      await saveRules(
        ActionUseSpecificJutsu.parse({ jutsuId: "jump" }),
        secret,
        fire,
        sealed,
        ActionUseSpecificItem.parse({ itemId: "scroll" }),
      ),
    ).toEqual({
      success: false,
      message:
        "AI rules cannot use jutsu or items that move or summon: Flash Step, Toad Scroll",
    });
    const saved = await recordQueries(() => saveRules(fire));
    expect(saved.result).toEqual({ success: true, message: "AI rules saved" });
    expect(saved.statements.join(" ")).not.toContain("from `Item`");
    const empty = await recordQueries(() => saveRules(ActionEndTurn.parse({})));
    expect(empty.result.success).toBe(true);
    expect(empty.statements.join(" ")).not.toMatch(/from `(?:Jutsu|Item)`/i);
  });

  it("gives the active jutsu loadout its own rules, and keeps them while it uses Default", async () => {
    const api = await callerFor(aiRouter, "player");
    const on = await api.toggleAiProfile({ aiId: "player", custom: true });
    expect(on.success).toBe(true);
    const [first] = await loadouts();
    const own = first?.aiProfile?.id as string;
    expect(own).toBeDefined();
    expect(
      (await loadouts()).map((row) => ({
        id: row.id,
        customAi: row.customAi,
        rules: row.aiProfile?.id ?? "none",
      })),
    ).toEqual([
      { id: "l1", customAi: true, rules: own },
      { id: "l2", customAi: false, rules: "none" },
    ]);
    expect((await player())?.aiProfileId).toBe(own as string);
    // The response patches the profile cache for the player's own toggle.
    expect("userPatch" in on && on.userPatch).toEqual({
      aiProfileId: own,
      jutsuLoadout: "l1",
    });

    await api.updateAiProfile({
      id: own as string,
      rules: [...custom(3), ...getBackupRules()],
      includeDefaultRules: true,
    });
    const off = await api.toggleAiProfile({ aiId: "player", custom: false });
    expect(off.success).toBe(true);
    expect((await player())?.aiProfileId).toBeNull();
    expect((await loadouts())[0]?.customAi).toBe(false);

    // Back to custom: the loadout's rules are still there.
    await api.toggleAiProfile({ aiId: "player", custom: true });
    expect((await player())?.aiProfileId).toBe(own as string);
    const kept = await api.getAiProfile({ id: own as string });
    expect(kept.rules).toHaveLength(3 + getBackupRules().length);
  });

  it("flips the active loadout's rules for a page that does not say which way", async () => {
    const api = await callerFor(aiRouter, "player");
    await api.toggleAiProfile({ aiId: "player" });
    expect((await loadouts())[0]?.customAi).toBe(true);
    await api.toggleAiProfile({ aiId: "player" });
    expect((await loadouts())[0]?.customAi).toBe(false);
  });

  it("does not fail when the same loadout is switched to custom twice at once", async () => {
    const api = await callerFor(aiRouter, "player");
    const results = await Promise.all([
      api.toggleAiProfile({ aiId: "player", custom: true }),
      api.toggleAiProfile({ aiId: "player", custom: true }),
    ]);
    expect(results.every((result) => result.success)).toBe(true);
    const rows = await (await getTestDatabase()).query.aiProfile.findMany({
      where: eq(aiProfile.userId, "player"),
    });
    expect(rows).toHaveLength(1);
  });

  it("writes no rules for a loadout the player does not own", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ jutsuLoadout: "o1" })
      .where(eq(userData.userId, "player"));
    // The other player's loadout already fights with its own rules, so nothing changes either way.
    await db
      .update(jutsuLoadout)
      .set({ customAi: true })
      .where(eq(jutsuLoadout.id, "o1"));
    const api = await callerFor(aiRouter, "player");
    const result = await api.toggleAiProfile({ aiId: "player", custom: true });
    expect(result.success).toBe(false);
    const claimed = await db.query.aiProfile.findFirst({
      where: eq(aiProfile.jutsuLoadoutId, "o1"),
    });
    expect(claimed).toBeUndefined();
  });

  it("asks for a jutsu loadout before a player without one writes rules", async () => {
    const api = await callerFor(aiRouter, "unloaded");
    const result = await api.toggleAiProfile({ aiId: "unloaded", custom: true });
    expect(result).toMatchObject({
      success: false,
      message: "Choose a jutsu loadout above first",
    });
  });

  it("lets a player write 20 custom rules besides the backup rules", async () => {
    const api = await callerFor(aiRouter, "player");
    await api.toggleAiProfile({ aiId: "player", custom: true });
    const id = (await player())?.aiProfileId as string;
    const full = await api.updateAiProfile({
      id,
      rules: [...custom(AI_PROFILE_MAX_RULES), ...getBackupRules()],
      includeDefaultRules: true,
    });
    expect(full.success).toBe(true);
    const over = await api.updateAiProfile({
      id,
      rules: [...custom(AI_PROFILE_MAX_RULES + 1), ...getBackupRules()],
      includeDefaultRules: true,
    });
    expect(over).toMatchObject({
      success: false,
      message: `Maximum of ${AI_PROFILE_MAX_RULES} custom rules allowed`,
    });
  });

  it("allows NPC profiles 50 total rules and preserves them after an oversized save", async () => {
    const staff = await callerFor(aiRouter, "staff");
    await staff.toggleAiProfile({ aiId: "bot", custom: true });
    const bot = await (await getTestDatabase()).query.userData.findFirst({
      where: eq(userData.userId, "bot"),
    });
    const id = bot?.aiProfileId as string;
    const row = await (await getTestDatabase()).query.aiProfile.findFirst({
      where: eq(aiProfile.id, id),
    });
    expect(row?.jutsuLoadoutId).toBeNull();
    const rules = [
      ...custom(NPC_AI_PROFILE_MAX_RULES - getBackupRules().length),
      ...getBackupRules(),
    ];
    expect(
      (await staff.updateAiProfile({ id, rules, includeDefaultRules: true })).success,
    ).toBe(true);
    const over = await staff.updateAiProfile({
      id,
      rules: [...custom(1), ...rules],
      includeDefaultRules: true,
    });
    expect(over).toMatchObject({
      success: false,
      message: `Maximum of ${NPC_AI_PROFILE_MAX_RULES} rules allowed`,
    });
    const saved = await staff.getAiProfile({ id });
    expect(saved.rules).toEqual(rules);
  });

  it("keeps player loadout limits when staff edits their rules", async () => {
    const staff = await callerFor(aiRouter, "staff");
    await staff.toggleAiProfile({ aiId: "player", custom: true });
    const id = (await player())?.aiProfileId as string;
    const rules = [...custom(AI_PROFILE_MAX_RULES), ...getBackupRules()];
    expect(
      (await staff.updateAiProfile({ id, rules, includeDefaultRules: true })).success,
    ).toBe(true);
    expect(
      await staff.updateAiProfile({
        id,
        rules: [...custom(1), ...rules],
        includeDefaultRules: true,
      }),
    ).toMatchObject({
      success: false,
      message: `Maximum of ${AI_PROFILE_MAX_RULES} custom rules allowed`,
    });
    expect((await staff.getAiProfile({ id })).rules).toEqual(rules);
  });

  it("keeps the shared Default profile at 20 total rules even with an NPC owner", async () => {
    const staff = await callerFor(aiRouter, "admin");
    const database = await getTestDatabase();
    await database
      .update(aiProfile)
      .set({ userId: "bot" })
      .where(eq(aiProfile.id, "Default"));
    const rules = custom(AI_PROFILE_MAX_RULES);
    expect(
      (
        await staff.updateAiProfile({
          id: "Default",
          rules,
          includeDefaultRules: false,
        })
      ).success,
    ).toBe(true);
    expect(
      await staff.updateAiProfile({
        id: "Default",
        rules: [...rules, ...custom(1)],
        includeDefaultRules: false,
      }),
    ).toMatchObject({
      success: false,
      message: `Maximum of ${AI_PROFILE_MAX_RULES} rules allowed`,
    });
    expect((await staff.getAiProfile({ id: "Default" })).rules).toEqual(rules);
  });

  it("keeps unlinked player profiles at 20 total rules", async () => {
    const staff = await callerFor(aiRouter, "staff");
    await (await getTestDatabase())
      .insert(aiProfile)
      .values({ id: "unlinked-player", userId: "player", rules: [] });
    expect(
      await staff.updateAiProfile({
        id: "unlinked-player",
        rules: custom(AI_PROFILE_MAX_RULES + 1),
        includeDefaultRules: false,
      }),
    ).toMatchObject({
      success: false,
      message: `Maximum of ${AI_PROFILE_MAX_RULES} rules allowed`,
    });
  });

  it("lets a player read the rules of each of their loadouts, but not another player's", async () => {
    const api = await callerFor(aiRouter, "player");
    await api.toggleAiProfile({ aiId: "player", custom: true });
    const id = (await player())?.aiProfileId as string;
    // Rules stay readable to their owner after a switch to another loadout.
    await (await getTestDatabase())
      .update(userData)
      .set({ jutsuLoadout: "l2", aiProfileId: null })
      .where(eq(userData.userId, "player"));
    expect((await api.getAiProfile({ id })).id).toBe(id);
    const other = await callerFor(aiRouter, "other");
    await expect(other.getAiProfile({ id })).rejects.toThrow("Unauthorized");
  });
});
