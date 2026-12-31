import { afterEach, describe, expect, it, vi } from "bun:test";
import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { questsRouter } from "@/server/api/routers/quests";
import type { DrizzleClient } from "@/server/db";
import { resetServerModuleStubs, stubProfile } from "../../../../setup/serverModules";
import { callerForDatabase } from "../../../../setup/testDatabase";

describe("quest abandonment", () => {
  afterEach(resetServerModuleStubs);

  it.each(["story", "overworld", "special"] as const)(
    "allows a player to abandon an unfinished %s attempt",
    async (questType) => {
      const otherTracker = { id: "other-quest", goals: [] };
      stubProfile("fetchUpdatedUser", (async () => ({
        user: {
          userId: "hero",
          role: "USER",
          status: "AWAKE",
          updatedAt: new Date(),
          maxEnergy: 100,
          regeneration: 0,
          userQuests: [
            {
              id: "attempt",
              questId: "contract",
              questType,
              completed: 0,
              endAt: null,
              quest: { questType, content: {} },
            },
          ],
          questData: [{ id: "contract", goals: [] }, otherTracker],
        },
      })) as never);
      const execute = vi.fn(async (_query: SQL) => ({ rowsAffected: 2 }));
      const result = await callerForDatabase(questsRouter, "hero", {
        execute,
      } as unknown as DrizzleClient).abandon({ id: "contract" });

      expect(result).toEqual({ success: true, message: "Quest abandoned" });
      expect(execute).toHaveBeenCalledTimes(1);
      const { params } = new MySqlDialect().sqlToQuery(execute.mock.calls[0]![0]);
      expect(params).toContain(JSON.stringify([otherTracker]));
      expect(params).toContain("attempt");
    },
  );

  it.each([
    ["USER", false],
    ["CONTENT", true],
  ] as const)(
    "applies the shared rule to %s abandoning an ANBU quest",
    async (role, allowed) => {
      stubProfile("fetchUpdatedUser", (async () => ({
        user: {
          userId: "hero",
          role,
          status: "AWAKE",
          updatedAt: new Date(),
          maxEnergy: 100,
          regeneration: 0,
          userQuests: [
            {
              id: "attempt",
              questId: "contract",
              questType: "anbu",
              completed: 0,
              endAt: null,
              quest: { questType: "anbu", content: {} },
            },
          ],
          questData: [{ id: "contract", goals: [] }],
        },
      })) as never);
      const execute = vi.fn().mockResolvedValue({ rowsAffected: 2 });
      const result = await callerForDatabase(questsRouter, "hero", {
        execute,
      } as unknown as DrizzleClient).abandon({ id: "contract" });

      expect(result).toEqual(
        allowed
          ? { success: true, message: "Quest abandoned" }
          : { success: false, message: "Cannot abandon anbu quest type." },
      );
      expect(execute).toHaveBeenCalledTimes(allowed ? 1 : 0);
    },
  );
});
