import type { KessenMatch } from "@/drizzle/schema";
import { admitKessenMatch, findKessenMatch } from "@/queries/kessen";
import {
  findKessenMatchVersion,
  findKessenPvpMatchById,
  updateKessenPvpMatchesForVoid,
  updatePendingKessenMatchForExpiry,
} from "@/queries/kessenPvp";
import type { DrizzleClient } from "@/server/db";
import { pushKessenDuelVersion } from "@/server/utils/kessenMatchEvents";

/** Abandons a still-pending launch, publishing its actual version after any opening turns. */
export const abandonPendingKessenMatch = async (
  client: DrizzleClient,
  matchId: string,
  now: Date,
) => {
  const expired = await updateKessenPvpMatchesForVoid(client, [matchId], now, true);
  if (expired.rowsAffected !== 1) return false;
  const [committed] = await findKessenMatchVersion(client, matchId);
  if (committed) pushKessenDuelVersion(matchId, committed.version);
  return true;
};

/**
 * Admits a candidate after its overlap check, returning the gameplay version admitted.
 * Opening turns can advance the version without admitting it, so a failed CAS rereads
 * and retries. An overdue opening or sustained contention abandons only a still-pending
 * candidate; admission or a recorded result that wins cleanup remains authoritative.
 */
export const admitKessenMatchAfterOverlap = async (
  client: DrizzleClient,
  row: KessenMatch,
): Promise<KessenMatch | null> => {
  const read = async () =>
    (row.kind === "NPC"
      ? await findKessenMatch(client, row.userId, row.id)
      : await findKessenPvpMatchById(client, row.id))[0];
  let candidate = row;
  for (let attempt = 0; attempt < 3; attempt++) {
    const checkedAt = new Date(Date.now());
    const admitted = await admitKessenMatch(client, candidate);
    if (admitted.rowsAffected === 1) {
      const state = { ...candidate.state };
      delete state.launchPending;
      return { ...candidate, state };
    }
    const fresh = await read();
    if (!fresh) return null;
    if (fresh.status !== "ACTIVE") return fresh.state.result ? fresh : null;
    if (!fresh.state.launchPending) return fresh;
    if (fresh.turnDeadline && fresh.turnDeadline <= checkedAt) {
      const expired = await updatePendingKessenMatchForExpiry(client, fresh, checkedAt);
      if (expired.rowsAffected === 1) {
        pushKessenDuelVersion(fresh.id, fresh.version + 1);
        return null;
      }
      // An on-time opening decision may have extended the clock while expiry waited.
      const current = await read();
      if (!current) return null;
      if (current.status !== "ACTIVE") return current.state.result ? current : null;
      if (!current.state.launchPending) return current;
      candidate = current;
      continue;
    }
    candidate = fresh;
  }
  if (await abandonPendingKessenMatch(client, row.id, new Date(Date.now())))
    return null;
  const fresh = await read();
  return fresh &&
    (fresh.status === "ACTIVE" ? !fresh.state.launchPending : fresh.state.result)
    ? fresh
    : null;
};
