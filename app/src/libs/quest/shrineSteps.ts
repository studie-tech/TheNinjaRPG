import type { Quest } from "@/drizzle/schema";

export const SHRINE_STEPS = "Hs1Gm5zEu8BoYc2tDq6Xf";
export const SHRINE_GATE = "Hs1Gm5zE-s1";
export const SHRINE_WELL = "Hs1Gm5zE-s2";
export const SWEEP_MS = 5000;

/** Only this authored path gets the live interaction. Clones can share objective IDs. */
export function hasShrineScene(quest: Pick<Quest, "id" | "content">) {
  if (quest.id !== SHRINE_STEPS) return false;
  const [gate, well] = quest.content.objectives;
  return (
    quest.content.objectives.length === 2 &&
    gate?.task === "move_to_location" &&
    gate.id === SHRINE_GATE &&
    well?.task === "move_to_location" &&
    well.id === SHRINE_WELL
  );
}

/** A completion belongs to the exact server start. Retire unattended attempts after a short grace period. */
export function canFinishSweep(
  start: string | undefined,
  expected: string,
  now: number,
) {
  if (!start || start !== expected) return false;
  const elapsed = now - Date.parse(start);
  return elapsed >= SWEEP_MS && elapsed <= SWEEP_MS + 15000;
}
