import type { KessenMatch } from "@/drizzle/schema";
import { admitKessenMatch, findKessenMatch } from "@/queries/kessen";
import {
  findKessenPvpMatchById,
  updateKessenPvpMatchesForVoid,
} from "@/queries/kessenPvp";
import type { DrizzleClient } from "@/server/db";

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
    const admitted = await admitKessenMatch(client, candidate, checkedAt);
    if (admitted.rowsAffected === 1) {
      const state = { ...candidate.state };
      delete state.launchPending;
      return { ...candidate, state };
    }
    const fresh = await read();
    if (!fresh) return null;
    if (fresh.status !== "ACTIVE") return fresh.state.result ? fresh : null;
    if (!fresh.state.launchPending) return fresh;
    if (fresh.turnDeadline && fresh.turnDeadline <= checkedAt) break;
    candidate = fresh;
  }
  const expired = await updateKessenPvpMatchesForVoid(
    client,
    [row.id],
    new Date(Date.now()),
    true,
  );
  if (expired.rowsAffected === 1) return null;
  const fresh = await read();
  return fresh &&
    (fresh.status === "ACTIVE" ? !fresh.state.launchPending : fresh.state.result)
    ? fresh
    : null;
};
