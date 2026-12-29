import type { ResourceSite } from "@/libs/fieldResources";

/** Project a confirmed timer onto its original source. Regeneration and revision changes need rediscovery. */
export const getFieldTimerUpdate = <T extends ResourceSite & { timer?: unknown }>(
  sites: T[],
  source: Pick<
    ResourceSite,
    "questId" | "generation" | "revision" | "mapId" | "sector" | "x" | "y"
  >,
  timer: T["timer"],
) => {
  const match = sites.find((s) => s.questId === source.questId);
  if (
    !match ||
    match.mapId !== source.mapId ||
    match.sector !== source.sector ||
    match.x !== source.x ||
    match.y !== source.y ||
    match.generation !== source.generation ||
    match.revision !== source.revision
  )
    return;
  return sites.map((s) => (s === match ? { ...s, timer } : s));
};
