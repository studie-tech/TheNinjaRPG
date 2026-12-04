import { is } from "drizzle-orm";
import { MySqlTransaction } from "drizzle-orm/mysql-core";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";

type Write = () => PromiseLike<unknown>;
type SettledWrites<T extends readonly Write[]> = {
  -readonly [K in keyof T]: PromiseSettledResult<Awaited<ReturnType<T[K]>>>;
};

/** Whether `client` is a transaction rather than the pooled database client. */
export const isTransactionClient = (client: DrizzleClient) =>
  is(client, MySqlTransaction);

/**
 * Run a battle's independent writes, each given as a function that starts it.
 * A transaction owns one PlanetScale session that runs one statement at a time; Vitess
 * aborts a second statement sent while another is in flight ("transaction ... in use"),
 * so on a transaction the writes run strictly in order and the first failure throws,
 * rolling the transaction back. Any other client sends them together and settles every
 * sibling, so the caller can compensate the writes that did land.
 */
export const runBattleWrites = async <const T extends readonly Write[]>(
  client: DrizzleClient,
  writes: T,
): Promise<SettledWrites<T>> => {
  if (!isTransactionClient(client)) {
    return (await Promise.allSettled(
      writes.map((write) => write()),
    )) as SettledWrites<T>;
  }
  const results: PromiseSettledResult<unknown>[] = [];
  for (const write of writes) {
    results.push({ status: "fulfilled", value: await write() });
  }
  return results as SettledWrites<T>;
};

/**
 * Commit a battle with the guarded admission writes it depends on, or roll them all back.
 * For admissions a single guarded statement cannot cover; each caller documents why.
 * `admit` must await its writes sequentially on the transaction's PlanetScale session and
 * calls `reject` to abort with a user-facing message. Expected conflicts return that
 * message, while unexpected database errors propagate to the caller.
 */
export const commitBattleAdmission = async <T>({
  client,
  admit,
  createBattle,
  didClaim,
  claimFailedMessage,
}: {
  client: DrizzleClient;
  admit?: (tx: DrizzleClient, reject: (message: string) => never) => Promise<void>;
  createBattle: (client: DrizzleClient) => Promise<T>;
  didClaim: (result: T) => boolean;
  claimFailedMessage: string;
}) => {
  const rejected = new Error("Battle admission rejected");
  let rejection = claimFailedMessage;
  const reject = (message: string): never => {
    rejection = message;
    throw rejected;
  };
  try {
    const result = await retryOnDeadlock(() =>
      client.transaction(async (tx) => {
        await admit?.(tx, reject);
        const created = await createBattle(tx);
        if (!didClaim(created)) reject(claimFailedMessage);
        return created;
      }),
    );
    return { success: true as const, result };
  } catch (error) {
    if (error === rejected) return { success: false as const, message: rejection };
    throw error;
  }
};
