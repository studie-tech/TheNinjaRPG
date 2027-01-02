import type { UserQuest } from "@/drizzle/schema";
import {
  getActiveObjective,
  hasUnclaimedPredecessorReward,
  selectedObjectivePath,
} from "@/libs/objectives";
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
import { hasEndDatePassed } from "@/utils/time";
import {
  dialogueMeeting,
  isReaderVictory,
  readerArrivals,
} from "@/validators/encounter";
import type { QuestTrackerType } from "@/validators/objectives";

/** Bind the logbook and the 3D speaker to the same reply, attempt and saved stop. */
export function fieldLetter(history: UserQuest, tracker?: QuestTrackerType) {
  const { quest } = history;
  const { field, meeting: base } = quest.content.postDialogue ?? {};
  if (
    (!field && !base) ||
    history.completed ||
    history.endAt ||
    quest.hidden ||
    hasEndDatePassed(quest.endsAt) ||
    (!base && !hasFieldNotes(quest))
  )
    return;
  if (
    !tracker ||
    history.questId !== quest.id ||
    tracker.id !== quest.id ||
    tracker.failed
  )
    return;
  const letter = getActiveObjective(quest, tracker);
  if (
    letter?.task !== "dialog" ||
    letter.overworldPlacementId ||
    !letter.nextObjectiveId?.length ||
    hasUnclaimedPredecessorReward(quest, tracker, letter.id)
  )
    return;
  const selection = {
    questId: quest.id,
    attempt: `${history.id}:${history.startedAt?.getTime()}`,
    letter: true,
  };
  const meeting = dialogueMeeting(quest, letter.id);
  if (meeting)
    return {
      selection,
      letter,
      meeting,
      story: {
        post: `field:${meeting.readerQuestId ?? quest.id}`,
        selection,
        name: quest.name,
        label: meeting.label,
        dialogue: { line: "", questions: [] },
        topics: [],
        letter,
      },
    };
  if (!field) return;
  // Only the last stop on this branch can supply the speaker. Old saves can
  // skip questions or retain completed goals from a different branch.
  const { objectives } = quest.content;
  const { ids } = selectedObjectivePath(objectives, tracker);
  const stop = previousStop(objectives, ids);
  if (!stop || !readerArrivals(field).includes(stop)) return;
  const arrival = tracker.goals.find((g) => g.id === stop);
  const battle = objectives.find((o) => o.id === stop && o.task === "defeat_opponents");
  if (
    battle &&
    (!isReaderVictory(battle, objectives) ||
      arrival?.selectedNextObjectiveId !== battle.nextObjectiveId)
  )
    return;
  if (
    !arrival?.done ||
    arrival.sector == null ||
    arrival.longitude == null ||
    arrival.latitude == null
  )
    return;

  const { sector, longitude, latitude } = arrival;
  return {
    selection,
    letter,
    arrival: { sector, longitude, latitude },
    field,
    story: {
      post: `field:${quest.id}`,
      selection,
      name: quest.name,
      label: `Talk to ${field.resident.name}`,
      meeting: undefined,
      reader: undefined,
      dialogue: { line: field.resident.greeting, questions: [] },
      topics: [],
      letter,
    },
  };
}

/** The saved arrival, including a random tile, fixes a private speaker's position until the letters end. */
export function stageFieldVisit(
  map: NormalizedSectorMap,
  attempts: readonly UserQuest[],
  trackers: readonly QuestTrackerType[],
  covered: (tile: SectorCoordinate, check: "footing") => boolean,
  npcs: readonly SectorUser[] = [],
  questId?: string,
) {
  for (const history of attempts) {
    const { quest } = history;
    if (!quest.content.postDialogue || (questId && questId !== quest.id)) continue;
    const pending = fieldLetter(
      history,
      trackers.find((t) => t.id === quest.id),
    );
    if (!pending) continue;
    const { story, meeting, field, arrival } = pending;
    const key = story.post;
    if (meeting) {
      if (meeting.sector !== map.sector) continue;
      if (meeting.reader) {
        const at = { x: meeting.longitude, y: meeting.latitude };
        const reader = { key, ...at, post: meeting.reader };
        const portrait = meeting.reader.resident.npcPortrait;
        if (quest.questType === "overworld" && portrait) {
          const matches = npcs.filter(
            (npc) => npc.isNpc && npc.sector === map.sector && npc.avatar === portrait,
          );
          const [npc] = matches;
          if (npc) {
            // The trail remains the destination, but only the actual giver appears on the map.
            // Ambiguous lookalikes leave the choices in the Logbook.
            const opening = quest.content.objectives[0];
            if (
              matches.length !== 1 ||
              meeting.readerQuestId !== quest.id ||
              opening?.task !== "dialog" ||
              !opening.liveSpeaker ||
              !npc.npcPlacementId ||
              npc.npcInteractionType !== "FRIENDLY" ||
              !npc.npcWander ||
              npc.npcCopy ||
              npc.npcMember
            )
              continue;
            return {
              map,
              story: {
                ...story,
                reader,
                meeting: { npc, prop: undefined },
              },
            };
          }
        }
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
    if (!arrival || arrival.sector !== map.sector) continue;
    const at = { x: arrival.longitude, y: arrival.latitude };
    if (!getSectorTile(map, at) || map.anchors.some((a) => a.key === key)) continue;
    const occupied = map.anchors.flatMap(postCells);
    const place = (origin: SectorCoordinate) => {
      if (!getSectorTile(map, origin)) return;
      const available = getNeighborCoordinates(origin)
        .map((p, side) => ({ side, tile: getSectorTile(map, p) }))
        .filter(
          ({ tile }) =>
            tile &&
            (tile.x !== at.x || tile.y !== at.y) &&
            !tile.blocked &&
            tile.zone !== "structure" &&
            tile.zone !== "shrine" &&
            // The camera frames the reader itself. Only their footing must be clear.
            !covered(tile, "footing") &&
            !occupied.some((a) => a.x === tile.x && a.y === tile.y) &&
            !npcs.some((u) => u.longitude === tile.x && u.latitude === tile.y),
        );
      // Open-water arrivals may have no neighboring shore.
      const spot =
        available.find(({ tile }) => isWanderTile(tile, false)) ?? available[0];
      if (spot)
        return { key, ...origin, post: { side: spot.side, resident: field.resident } };
    };
    // A village square can have a resident on every adjacent tile. Only move
    // the reader's framing anchor, never the saved destination or the player.
    let reader = place(at);
    if (!reader) {
      for (const neighbor of getNeighborCoordinates(at)) {
        reader = place(neighbor);
        if (reader) break;
      }
    }
    if (!reader) continue;
    return {
      map: { ...map, anchors: [...map.anchors, reader] },
      story: pending.story,
    };
  }
}

/** Explain a missing speaker or show the next leg of travel after a confirmed answer. */
export function fieldVisitUpdate(
  visit: ResidentVisit,
  attempts: readonly UserQuest[],
  trackers?: readonly QuestTrackerType[] | null,
  missingStory?: { sector: number; world: boolean },
) {
  const selected = visit.selection;
  if (!selected?.letter) return;
  const entry = attempts.find(
    (q) => q.questId === selected.questId && !q.completed && !q.endAt,
  );
  const tracker = trackers?.find((t) => t.id === selected.questId);
  if (
    !entry ||
    entry.pendingRewardChoice ||
    !tracker ||
    tracker.failed ||
    selected.attempt !== `${entry.id}:${entry.startedAt?.getTime()}`
  )
    return;
  const { quest } = entry;
  // A visit can end because the speaker is missing or because the answer advanced the quest.
  const pending = (visit.returnToCard || missingStory) && fieldLetter(entry, tracker);
  if (
    pending?.story.post === visit.post &&
    (!missingStory ||
      (pending.meeting ?? pending.arrival).sector === missingStory.sector)
  )
    return {
      questId: quest.id,
      title: quest.name,
      message:
        (pending.meeting && !missingStory?.world) || quest.questType === "medical"
          ? "The speaker is unavailable. Use “Read and answer here” in the Logbook."
          : "The speaker is unavailable. You can still answer in the Logbook.",
      label: visit.returnToCard ? undefined : "Open Logbook",
    };
  // The card already shows the next objective when a temporary map closes.
  if (visit.returnToCard) return;
  if (quest.hidden || hasEndDatePassed(quest.endsAt)) return;
  const step = getActiveObjective(quest, tracker);
  if (!step || hasUnclaimedPredecessorReward(quest, tracker, step.id)) return;
  const { objectives, postDialogue } = quest.content;
  const field = postDialogue?.field;
  const assignment = quest.questType === "event" || quest.questType === "anbu";
  const greetedAt = (id: string) => {
    const topic = postDialogue?.topics.find((t) => t.objectiveId === id);
    return (
      topic &&
      "greetings" in topic &&
      topic.greetings.some((g) => g.anchor === visit.post)
    );
  };
  if (
    ((assignment || quest.questType === "overworld") &&
      step.task === "move_to_location") ||
    (assignment && isReaderVictory(step, objectives))
  ) {
    // Routes may converge. Only the reader whose answer started this leg can offer it.
    const { ids } = selectedObjectivePath(objectives, tracker);
    const previous = objectives.find((o) => o.id === ids.at(-2));
    if (
      ids.at(-1) !== step.id ||
      previous?.task !== "dialog" ||
      previous.overworldPlacementId ||
      !step.description
    )
      return;
    const source = dialogueMeeting(quest, previous.id);
    if (source) {
      if (visit.post !== `field:${source.readerQuestId ?? quest.id}`) return;
    } else {
      if (!assignment || !hasFieldNotes(quest)) return;
      if (field && visit.post === `field:${quest.id}`) {
        const stop = previousStop(objectives, ids);
        if (!stop || !readerArrivals(field).includes(stop)) return;
      } else if (!greetedAt(previous.id)) return;
    }
    return {
      questId: quest.id,
      title: quest.name,
      message: step.description,
      label: "Show route",
    };
  }
  if (!field) {
    if (
      step.task !== "dialog" ||
      step.overworldPlacementId ||
      !step.nextObjectiveId?.length
    )
      return;
    const next = dialogueMeeting(quest, step.id);
    if (next?.readerQuestId && visit.post !== `field:${next.readerQuestId}`)
      return {
        questId: quest.id,
        title: quest.name,
        message: next.label,
        label: "Show route",
      };
    return;
  }
  const stops = readerArrivals(field);
  if (
    step.task !== "dialog" &&
    step.task !== "move_to_location" &&
    !(stops.includes(step.id) && isReaderVictory(step, objectives))
  )
    return;
  if (visit.post !== `field:${selected.questId}`) {
    // A letter can point straight to a guarded battle, or to the approach before it.
    if (step.task === "dialog") return;
    if (
      !stops.includes(step.id) &&
      !objectives.some(
        (o) =>
          o.id === step.nextObjectiveId &&
          stops.includes(o.id) &&
          isReaderVictory(o, objectives),
      )
    )
      return;
    const previous = selectedObjectivePath(objectives, tracker).ids.at(-2);
    if (!previous || !greetedAt(previous)) return;
  }

  const reset =
    step.task === "dialog"
      ? objectives.find(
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

/** Follow only the selected branch back from the active step to the last field stop. */
function previousStop(
  objectives: UserQuest["quest"]["content"]["objectives"],
  ids: string[],
) {
  return ids
    .slice(0, -1)
    .reverse()
    .find((id) => {
      const o = objectives.find((entry) => entry.id === id);
      return o?.task !== "dialog" || !!o.overworldPlacementId;
    });
}

/** After a giver's reply, open the next journal choice only if the saved page agrees. */
export function giverPage(
  questId: string,
  next: string,
  attempts: readonly UserQuest[],
  trackers?: readonly QuestTrackerType[] | null,
) {
  const entry = attempts.find((e) => e.questId === questId);
  const tracker = trackers?.find((t) => t.id === questId);
  if (!entry || entry.completed || entry.endAt || !tracker || tracker.failed) return;
  const { quest } = entry;
  const first = quest.content.objectives[0];
  if (
    quest.questType !== "overworld" ||
    quest.hidden ||
    hasEndDatePassed(quest.endsAt) ||
    first?.task !== "dialog" ||
    !first.liveSpeaker ||
    first.overworldPlacementId ||
    !first.nextObjectiveId.some((reply) => reply.nextObjectiveId === next)
  )
    return;
  const page = getActiveObjective(quest, tracker);
  return (
    page?.id === next &&
    page.task === "dialog" &&
    !page.overworldPlacementId &&
    !dialogueMeeting(quest, next) &&
    !hasUnclaimedPredecessorReward(quest, tracker, next)
  );
}
