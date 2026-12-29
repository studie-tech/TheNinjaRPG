import type { UserQuest } from "@/drizzle/schema";
import { getActiveObjective, hasUnclaimedPredecessorReward } from "@/libs/objectives";
import { isWanderTile } from "@/libs/overworldWander";
import type { ResidentVisit } from "@/libs/quest/missionEncounter";
import { hasFieldNotes } from "@/libs/quest/residentStory";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import {
  getNeighborCoordinates,
  getSectorTile,
  postCells,
} from "@/libs/sector-map/validation";
import type { SectorUser } from "@/libs/sector-map/world-types";
import type { QuestTrackerType } from "@/validators/objectives";

/** The saved arrival, including a random tile, fixes a private speaker's position until the letters end. */
export function stageFieldVisit(
  map: NormalizedSectorMap,
  attempts: readonly UserQuest[],
  trackers: readonly QuestTrackerType[],
  covered: (tile: SectorCoordinate, check: "footing") => boolean,
  npcs: readonly SectorUser[] = [],
) {
  for (const history of attempts) {
    const { quest } = history;
    const { field, meeting } = quest.content.postDialogue ?? {};
    if (
      (!field && !meeting) ||
      history.completed ||
      history.endAt ||
      quest.hidden ||
      (meeting ? meeting.sector !== map.sector : !hasFieldNotes(quest))
    )
      continue;
    const tracker = trackers.find((t) => t.id === quest.id);
    if (!tracker || tracker.failed) continue;
    const letter = getActiveObjective(quest, tracker);
    if (
      letter?.task !== "dialog" ||
      letter.overworldPlacementId ||
      !letter.nextObjectiveId?.length ||
      hasUnclaimedPredecessorReward(quest, tracker, letter.id)
    )
      continue;
    const selection = {
      questId: quest.id,
      attempt: `${history.id}:${history.startedAt?.getTime()}`,
      letter: true,
    };
    const key = `field:${quest.id}`;
    if (meeting) {
      const story = {
        post: key,
        selection,
        name: quest.name,
        label: meeting.label,
        dialogue: { line: "", questions: [] },
        topics: [],
        letter,
      };
      if (meeting.reader) {
        const at = { x: meeting.longitude, y: meeting.latitude };
        const position = getNeighborCoordinates(at)[meeting.reader.side];
        if (!position || map.anchors.some((a) => a.key === key)) continue;
        const cells = map.anchors.flatMap(postCells);
        if (
          [at, position].some((point) => {
            const tile = getSectorTile(map, point);
            return (
              !tile ||
              tile.blocked ||
              tile.zone === "structure" ||
              tile.zone === "shrine" ||
              cells.some((c) => c.x === point.x && c.y === point.y) ||
              npcs.some((u) => u.longitude === point.x && u.latitude === point.y)
            );
          }) ||
          covered(position, "footing")
        )
          continue;
        const reader = { key, ...at, post: meeting.reader };
        return {
          map: { ...map, anchors: [...map.anchors, reader] },
          story: { ...story, reader, meeting: undefined },
        };
      }
      // Only a live, stationary speaker can offer this visit. A moved or retired
      // placement leaves all conversation choices in the Logbook.
      const npc = npcs.find(
        (u) =>
          u.isNpc &&
          u.npcInteractionType === "FRIENDLY" &&
          !u.npcWander &&
          !u.npcCopy &&
          !u.npcMember &&
          u.npcPlacementId === meeting.placementId &&
          u.sector === meeting.sector &&
          u.longitude === meeting.longitude &&
          u.latitude === meeting.latitude,
      );
      if (!npc) continue;
      return {
        map,
        story: {
          ...story,
          reader: undefined,
          meeting: { npc, prop: meeting.prop },
        },
      };
    }
    if (!field) continue;
    const arrival = tracker.goals.find((g) => g.id === field.after);
    if (
      !arrival?.done ||
      arrival.sector !== map.sector ||
      arrival.longitude == null ||
      arrival.latitude == null
    )
      continue;
    // Follow the player's saved answers, including earlier routes with fewer questions.
    let next = arrival.selectedNextObjectiveId;
    const visited = new Set<string>();
    while (next && next !== letter.id && !visited.has(next)) {
      visited.add(next);
      if (
        !quest.content.objectives.some(
          (o) => o.id === next && o.task === "dialog" && !o.overworldPlacementId,
        )
      )
        break;
      next = tracker.goals.find(
        (g) => g.id === next && g.done,
      )?.selectedNextObjectiveId;
    }
    if (next !== letter.id) continue;

    const at = { x: arrival.longitude, y: arrival.latitude };
    if (!getSectorTile(map, at) || map.anchors.some((a) => a.key === key)) continue;
    const occupied = map.anchors.flatMap(postCells);
    const neighbors = getNeighborCoordinates(at);
    const available = neighbors
      .map((p, side) => ({ side, tile: getSectorTile(map, p) }))
      .filter(
        ({ tile }) =>
          tile &&
          !tile.blocked &&
          tile.zone !== "structure" &&
          tile.zone !== "shrine" &&
          // The conversation frames the reader itself. Trees in front of the
          // travelling camera must not hide a speaker with clear footing.
          !covered(tile, "footing") &&
          !occupied.some((a) => a.x === tile.x && a.y === tile.y),
      );
    // Open-water arrivals may have no neighboring shore.
    const spot =
      available.find(({ tile }) => isWanderTile(tile, false)) ?? available[0];
    if (!spot) continue;
    const post = { side: spot.side, resident: field.resident };
    return {
      map: { ...map, anchors: [...map.anchors, { key, ...at, post }] },
      story: {
        post: key,
        selection,
        name: quest.name,
        label: "Read the letter",
        meeting: undefined,
        reader: undefined,
        dialogue: { line: field.resident.greeting, questions: [] },
        topics: [],
        letter,
      },
    };
  }
}

/** A confirmed answer can return the paper to its opening or unlock the next leg of travel. */
export function fieldVisitUpdate(
  visit: ResidentVisit,
  attempts: readonly UserQuest[],
  trackers?: readonly QuestTrackerType[] | null,
) {
  const selected = visit.selection;
  if (!selected?.letter || visit.post !== `field:${selected.questId}`) return;
  const entry = attempts.find(
    (q) => q.questId === selected.questId && !q.completed && !q.endAt,
  );
  const tracker = trackers?.find((t) => t.id === selected.questId);
  if (
    !entry ||
    !tracker ||
    tracker.failed ||
    selected.attempt !== `${entry.id}:${entry.startedAt?.getTime()}`
  )
    return;
  const { quest } = entry;
  const field = quest.content.postDialogue?.field;
  if (!field) return;
  const step = getActiveObjective(quest, tracker);
  if (!step || (step.task !== "dialog" && step.task !== "move_to_location")) return;
  const reset =
    step.task === "dialog"
      ? quest.content.objectives.find(
          (o) => o.task === "reset_quest" && o.resetObjectiveId === step.id,
        )
      : undefined;
  if (!reset && step.task === "dialog") return;
  const message = reset?.description || step.description;
  if (message)
    return {
      questId: quest.id,
      title: quest.name,
      message,
      label: reset ? "Read letter" : "Show route",
    };
}
