import { describe, expect, it } from "bun:test";
import type { UserData } from "@/drizzle/schema";
import { villageRouter } from "@/server/api/routers/village";
import type { DrizzleClient } from "@/server/db";
import { callerForDatabase } from "../../../setup/testDatabase";

/** Rejected expulsions must stop before the guarded write or any membership cleanup. */
const rejectionClient = (
  target: Partial<UserData> = {},
  kageId = "kage",
  actor: Partial<UserData> = {},
  activeWorldWar: { id: string } | null = null,
  startsDuringLock = false,
) => {
  let reads = 0;
  let writes = 0;
  let locked = false;
  const db = {
    transaction: async (
      write: (tx: DrizzleClient) => Promise<unknown>,
    ): Promise<unknown> => write(db as unknown as DrizzleClient),
    select: () => ({
      from: () => ({
        where: () => ({
          for: async () => {
            locked = true;
            return [{ id: "home" }];
          },
        }),
      }),
    }),
    query: {
      userData: {
        findFirst: async () =>
          reads++ === 0
            ? {
                userId: "kage",
                villageId: "home",
                village: { id: "home", type: "VILLAGE", kageId },
                ...actor,
              }
            : {
                userId: "member",
                villageId: "home",
                rank: "JONIN",
                tutorialOn: false,
                ...target,
              },
      },
      war: {
        findFirst: async () =>
          startsDuringLock && locked ? { id: "new-war" } : activeWorldWar,
      },
    },
    execute: async () => {
      writes++;
      return { rowsAffected: 0 };
    },
  };
  return {
    caller: callerForDatabase(villageRouter, "kage", db as unknown as DrizzleClient),
    writes: () => writes,
    reads: () => reads,
  };
};

describe("Kage expulsion admission", () => {
  it("requires a nonblank, sufficiently detailed reason before reading or writing", async () => {
    for (const reason of ["", "   ", "too short"]) {
      const client = rejectionClient();
      await expect(
        client.caller.kickMember({ userId: "member", reason }),
      ).rejects.toThrow();
      expect(client.reads()).toBe(0);
      expect(client.writes()).toBe(0);
    }
  });

  it("rejects non-Kage actors, self-expulsion, foreign members, active tutorials and cooldowns", async () => {
    const clients = [
      rejectionClient({}, "someone-else"),
      rejectionClient({}, "kage", { isBanned: true }),
      rejectionClient({}, "kage", { isOutlaw: true }),
      rejectionClient({}, "kage", { villageId: null }),
      rejectionClient({ userId: "kage" }),
      rejectionClient({ villageId: "other" }),
      rejectionClient({ tutorialOn: true, tutorialStep: 0 }),
      rejectionClient({}, "kage", { lastKageKickAt: new Date() }),
      rejectionClient({ status: "BATTLE" }),
      rejectionClient({ status: "QUEUED" }),
    ];
    for (const client of clients) {
      expect(
        (
          await client.caller.kickMember({
            userId: "member",
            reason: "Repeated harassment of village members",
          })
        ).success,
      ).toBe(false);
      expect(client.writes()).toBe(0);
    }
  });

  it("protects elders and ranks below the village-leaving requirement before writing", async () => {
    for (const member of [
      { rank: "JONIN", isElder: true },
      { rank: "NONE", isElder: false },
      { rank: "STUDENT", isElder: false },
      { rank: "GENIN", isElder: false },
    ] as const) {
      const client = rejectionClient(member);
      const result = await client.caller.kickMember({
        userId: "member",
        reason: "Repeated harassment of village members",
      });
      expect(result.success).toBe(false);
      expect(result.message).toContain(member.isElder ? "elders" : "chunin");
      expect(client.writes()).toBe(0);
    }
  });

  it("requires clan and ANBU members to leave their affiliations before expulsion", async () => {
    for (const target of [
      { clanId: "clan" },
      { anbuId: "squad" },
      { clanId: "clan", anbuId: "squad" },
    ]) {
      const client = rejectionClient(target);
      const result = await client.caller.kickMember({
        userId: "member",
        reason: "Repeated harassment of village members",
      });
      expect(result.success).toBe(false);
      expect(result.message).toContain(target.anbuId ? "ANBU" : "clan");
      expect(client.writes()).toBe(0);
    }
  });

  it("blocks expelling village members during an active World War", async () => {
    const client = rejectionClient({}, "kage", {}, { id: "ww-active" });
    const result = await client.caller.kickMember({
      userId: "member",
      reason: "Repeated harassment of village members",
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("World War");
    expect(client.writes()).toBe(0);
  });

  it("blocks an expulsion if the World War starts before the village lock is acquired", async () => {
    const client = rejectionClient({}, "kage", {}, null, true);
    const result = await client.caller.kickMember({
      userId: "member",
      reason: "Repeated harassment of village members",
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("World War");
    expect(client.writes()).toBe(0);
  });

  it("reports a lost atomic guard without logging or cleaning up membership", async () => {
    const client = rejectionClient();
    const result = await client.caller.kickMember({
      userId: "member",
      reason: "Repeated harassment of village members",
    });
    expect(result.success).toBe(false);
    expect(result.message).toContain("changed");
    expect(client.writes()).toBe(1);
  });
});
