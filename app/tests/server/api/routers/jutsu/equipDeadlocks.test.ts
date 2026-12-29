import { describe, expect, it } from "bun:test";
import { rollbackEquipIfOverCap } from "@/server/api/routers/jutsu";
import type { DrizzleClient } from "@/server/db";

/** Run the over-cap check on a client whose writes answer through `write`. */
const rollback = (write: () => Promise<{ rowsAffected: number }>) =>
  rollbackEquipIfOverCap({
    client: {
      update: () => ({ set: () => ({ where: write }) }),
    } as unknown as DrizzleClient,
    userId: "player",
    userJutsuId: "owned",
    maxEquip: 15,
    flags: {},
    caps: [],
  });

describe("equipment deadlock recovery", () => {
  it.each([
    [0, true],
    [1, false],
  ])(
    "repeats the over-cap check after a deadlock (rows unequipped=%s)",
    async (rowsAffected, isKept) => {
      let writes = 0;
      const kept = await rollback(async () => {
        writes += 1;
        if (writes === 1) {
          throw new Error("Failed query", {
            cause: new Error(
              "Deadlock found when trying to get lock; try restarting transaction",
            ),
          });
        }
        return { rowsAffected };
      });
      expect(kept).toBe(isKept);
      expect(writes).toBe(2);
    },
  );

  it("propagates failures that are not deadlocks without retrying", async () => {
    let writes = 0;
    const failure = new Error("Connection lost");
    await expect(
      rollback(async () => {
        writes += 1;
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(writes).toBe(1);
  });
});
