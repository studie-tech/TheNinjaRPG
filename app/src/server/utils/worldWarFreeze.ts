import { findActiveWorldWar, lockVillageForWorldWarFreeze } from "@/queries/worldWar";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";

/**
 * Only protected writes take the lock. Ordinary clan and assassin changes pass false.
 * When locked, `write` runs on a transaction client and must await statements in sequence.
 */
export const withWorldWarFreeze = async <T>(
  client: DrizzleClient,
  villageId: string | false,
  write: (db: DrizzleClient) => Promise<T>,
) => {
  if (villageId === false) return write(client);
  // An absent war cannot be locked. The trigger locks every village before
  // inserting the war, so lock one of those rows before taking a read snapshot
  // and hold it through the write, including any dependent leadership changes.
  return retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const [locked] = await lockVillageForWorldWarFreeze(tx, villageId);
      if (!locked || (await findActiveWorldWar(tx))) return null;
      return write(tx);
    }),
  );
};
