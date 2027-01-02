type LinkedObjective = {
  id: string;
  nextObjectiveId?: unknown;
  failObjectiveId?: unknown;
  resetObjectiveId?: unknown;
};

/**
 * Outgoing links of an objective, in display order: next (a string, or one per dialog branch),
 * then fail, then reset. Unset and empty ids are left out.
 */
export const objectiveLinks = (objective: LinkedObjective): ObjectiveLink[] => {
  const { nextObjectiveId, failObjectiveId, resetObjectiveId } = objective;
  const nextIds: unknown[] = Array.isArray(nextObjectiveId)
    ? nextObjectiveId.map((branch) => branch?.nextObjectiveId)
    : [nextObjectiveId];
  return [
    ...nextIds.map((target) => ({ target, kind: "next" as const })),
    { target: failObjectiveId, kind: "fail" as const },
    { target: resetObjectiveId, kind: "reset" as const },
  ].filter(
    (link): link is ObjectiveLink => !!link.target && typeof link.target === "string",
  );
};

export type ObjectiveLink = { target: string; kind: "next" | "fail" | "reset" };

/** Whether completing or failing `objective` can lead to `targetId`; a reset is not progress. */
export const leadsTo = (objective: LinkedObjective, targetId: string) =>
  objectiveLinks(objective).some(
    (link) => link.kind !== "reset" && link.target === targetId,
  );

/**
 * Finds the predecessor objective for a given target objective id.
 * @param objectives - The list of all objectives.
 * @param targetId - The id of the objective whose predecessor to find.
 * @returns The predecessor objective, or undefined if none exists.
 */
export const findPredecessor = <T extends LinkedObjective>(
  objectives: readonly T[],
  targetId: string,
): T | undefined => objectives.find((obj) => leadsTo(obj, targetId));
