import { z } from "zod";
import {
  FIELD_READER_QUEST_TYPES,
  isPetTaskQuestType,
  LOCAL_GREETING_QUEST_TYPES,
  PET_TASK_QUEST_TYPES,
  POST_DIALOGUE_QUEST_TYPES,
  QUEST_MAX_ATTACKERS,
  type QuestType,
  VILLAGE_ENCOUNTER_QUEST_TYPES,
  VILLAGE_SYNDICATE_ID,
  VILLAGE_WAKE_ISLAND_ID,
} from "@/drizzle/constants";
import { findPredecessor } from "@/libs/quest/objectiveLinks";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { objectKeys } from "@/utils/typeutils";
import { starterClothingValidator } from "@/validators/spriteWardrobe";
import { questStop } from "@/validators/travel";

const label = z.string().trim().min(1).max(100);
const line = z.string().trim().min(1).max(1200);
const anchor = z.string().trim().min(1).max(191);
const npcPortrait = z.url({ protocol: /^https$/ }).max(191);

/** Shared appearance of an anchored resident or a guest who only appears in one shot. */
export const supportingActor = z.strictObject({
  name: label,
  gender: z.enum(["Male", "Female"]),
  clothing: starterClothingValidator,
  npcPortrait: npcPortrait.optional(),
});

const conversation = z.object({
  supportingCast: z.array(supportingActor).max(2).optional(),
  line,
  questions: z
    .array(
      z.object({ prompt: label, answer: line, showDetail: z.literal(true).optional() }),
    )
    .max(9),
});

/** Followers travel on the approach to their own scene. Briefings and standalone
 * visits have no incoming journey, so their cast stays at the post. */
const arrival = conversation.extend({
  onFoot: z.literal(true).optional(),
  supportingCast: z
    .array(supportingActor.extend({ follow: z.literal(true).optional() }))
    .max(2)
    .optional(),
});

/** Small pieces face the approach for a close-up. Larger scenery keeps its street orientation. */
export const villageScenery = {
  blossomBasket: { label: "Blossom basket", closeUp: true },
  taggedBasket: { label: "Tagged flower basket", closeUp: true },
  cutCherry: { label: "Cherry stump with rope-bound shoot", closeUp: true },
  savedCherry: { label: "Cherry stump with staked shoot", closeUp: true },
  campfire: { label: "Campfire", closeUp: false },
  cart: { label: "Loaded handcart", closeUp: true },
  cat: { label: "Cat", closeUp: true },
  cornerChair: { label: "Corner chair", closeUp: true },
  fieldComputer: { label: "Field computer", closeUp: true },
  noticeBoard: { label: "Blue notice board", closeUp: true },
  guardBoard: { label: "Red notice board", closeUp: true },
  firewood: { label: "Firewood", closeUp: false },
  gate: { label: "Gate", closeUp: false },
  gingerCat: { label: "Ginger cat", closeUp: true },
  iceCarving: { label: "Ice carving", closeUp: true },
  inkCase: { label: "Sealed ink case", closeUp: true },
  ledgerPacket: { label: "Ledger packet", closeUp: true },
  auditDesk: { label: "Clerk’s desk with open ledger", closeUp: true },
  canalPost: { label: "Canal marker with service tags", closeUp: true },
  archiveFiles: { label: "Archive cabinet with autumn index", closeUp: true },
  coalChute: { label: "Open coal chute", closeUp: true },
  koiPond: { label: "Koi pond", closeUp: true },
  shrineFalls: { label: "Shrine waterfall", closeUp: true },
  satchelFalls: { label: "Shrine waterfall with satchel", closeUp: true },
  mapStand: { label: "Surveyor's map stand", closeUp: true },
  surveyDraft: { label: "Unfinished survey", closeUp: true },
  overturnedCart: { label: "Overturned cart", closeUp: false },
  chewedRail: { label: "Chewed fence rail", closeUp: true },
  packGoat: { label: "Pack goat", closeUp: true },
  crestedPenguin: { label: "Crested penguin", closeUp: true },
  royalPenguin: { label: "Royal penguin", closeUp: true },
  penguin: { label: "Penguin", closeUp: true },
  crates: { label: "Supply crates", closeUp: false },
  sealedCargo: { label: "Sealed transit crate", closeUp: true },
  letterCrate: { label: "Freight crate with sealed letter", closeUp: true },
  seedPotatoes: { label: "Seed potato crate", closeUp: true },
  grainWall: { label: "Loose wall stone between rice sacks", closeUp: true },
  grainDrop: { label: "Payment box between rice sacks", closeUp: true },
  passShutter: { label: "Barred waystation window", closeUp: true },
  passWindow: { label: "Open waystation window", closeUp: true },
  raidStone: { label: "Scorched stone with one signal strip", closeUp: true },
  recoveryStone: { label: "Scorched stone with two signal strips", closeUp: true },
  blacksteelShard: { label: "Blacksteel shard in split stone", closeUp: true },
  resonantFork: { label: "Tuning fork in split stone", closeUp: true },
  shardCut: { label: "Empty split stone with bell", closeUp: true },
  signalBeacon: { label: "Lit Blacksteel beacon with brass cap", closeUp: true },
  darkBeacon: { label: "Uncapped Blacksteel beacon", closeUp: true },
  clawMarks: { label: "Clawed wooden waymarker", closeUp: true },
  ironPlate: { label: "Wolf shoulder plate on broken post", closeUp: true },
  supplyPost: { label: "Sealed fuel cylinders at broken post", closeUp: true },
  brokenPost: { label: "Broken wooden post", closeUp: true },
  chalkOne: { label: "Slate corner post with one chalk mark", closeUp: true },
  chalkTwo: { label: "Slate corner post with two chalk marks", closeUp: true },
  chalkThree: { label: "Slate corner post with three chalk marks", closeUp: true },
  chalkFour: { label: "Slate corner post with four chalk marks", closeUp: true },
  oilFlask: { label: "Oil flask", closeUp: true },
  coldLamp: { label: "Unlit watch lamp", closeUp: true },
  watchLamp: { label: "Lit watch lamp", closeUp: true },
  roadBell: { label: "Roadside bell", closeUp: true },
  boundBell: { label: "Bound roadside bell", closeUp: true },
  moonSignal: { label: "Patrol signal rack", closeUp: true },
  soundingBuoy: { label: "Sounding buoy", closeUp: true },
  mooringBuoy: { label: "Mooring buoy", closeUp: true },
  well: { label: "Well", closeUp: false },
};

const scenery = z.enum(objectKeys(villageScenery));

const pyramidConversation = z.strictObject({
  label,
  line,
  prompt: label,
  answer: line,
});

/** The anchor is where the player stands. The resident and scenery occupy the adjacent post. */
export const villagePost = z
  .object({
    side: z.int({ error: "Side must be a whole number from 0 to 5." }).min(0).max(5),
    prop: scenery.optional(),
    visitorFrom: anchor.optional(),
    propOnVisit: z.literal(true).optional(),
    // Place the optional visit on the map without revising a player's accepted climb.
    pyramid: z
      .strictObject({
        questId: anchor,
        briefing: pyramidConversation,
        ending: pyramidConversation,
      })
      .optional(),
    // The local story can change without revising a companion's accepted terms.
    companion: z
      .strictObject({
        questId: anchor,
        questType: z.enum(PET_TASK_QUEST_TYPES),
        prompt: label,
        assignment: line,
        searching: line,
        returned: line,
      })
      .optional(),
    resident: z
      .object({
        ...supportingActor.shape,
        role: label,
        isDutyOfficer: z.literal(true).optional(),
        onVisit: z.literal(true).optional(),
        attributes: z.array(z.string().trim().min(1).max(60)).max(15),
        greeting: line,
      })
      .refine((person) => !(person.isDutyOfficer && person.onVisit), {
        message: "The Mission Hall officer must always be present.",
      })
      .optional(),
  })
  .refine((post) => !(post.visitorFrom && post.resident), {
    message: "Choose a resident or a visiting character for this post.",
  })
  .refine((post) => !post.pyramid || (post.resident && !post.resident.onVisit), {
    message: "Pyramid visits need a permanent resident.",
  })
  .refine((post) => !post.companion || (post.resident && !post.resident.onVisit), {
    message: "Companion tasks need a permanent resident.",
  });
export type VillagePost = z.infer<typeof villagePost>;

type PostAnchor = { key: string; post?: VillagePost };

/** A traveler has one editable appearance. Only temporary residents can visit other posts. */
export function postResident(
  post: VillagePost | undefined,
  anchors: readonly PostAnchor[],
) {
  if (!post?.visitorFrom) return post?.resident;
  const visitor = anchors.find((a) => a.key === post.visitorFrom)?.post?.resident;
  return visitor?.onVisit ? visitor : undefined;
}

/** Questions stay local to the current step. Objective choices advance the route at the post. */
export const villageEncounter = z.object({
  briefing: conversation.extend({
    anchor: anchor.optional(),
    boardAnchor: anchor.optional(),
  }),
  steps: z
    .array(
      arrival.extend({
        objectiveId: z.string().min(1).max(191),
        /** Restrict a solo approach to one incoming branch and nearby village variants. */
        walkFrom: z
          .strictObject({ anchor, maxHexes: z.int().positive().optional() })
          .optional(),
        /** The published visitor supplies the entire outfit, including local variations. */
        escort: z
          .strictObject({
            from: anchor,
            role: z.enum(["guest", "approach", "lead", "cart"]),
          })
          .optional(),
        pendingProp: scenery.optional(),
        opponentName: label.optional(),
        opponentPortrait: npcPortrait.optional(),
        anchor,
        label,
        action: label,
        seconds: z.int({ error: "Enter whole seconds from 0 to 300." }).min(0).max(300),
        followUp: z.string().trim().max(1200),
      }),
    )
    .min(1)
    .max(50),
  handIn: arrival.extend({ objectiveId: z.string().min(1).max(191), label }),
});
export type VillageEncounter = z.infer<typeof villageEncounter>;

/** A visit can be a conversation, or a greeting at the resident's own post during a chapter. */
const topic = conversation.extend({ label });
const objectiveId = z.string().min(1).max(191);
const greetingTopic = z.strictObject({
  objectiveId,
  greetings: z
    .array(z.strictObject({ villageId: z.string().min(1).max(191), anchor, line }))
    .min(1)
    .max(50),
});
/** The published sector determines whether the meeting tile and its neighbor are usable. */
const readerVisit = questStop.extend({
  label,
  reader: z.strictObject({
    side: villagePost.shape.side,
    resident: villagePost.shape.resident.unwrap(),
    prop: scenery.optional(),
  }),
});
export type ReaderVisit = z.infer<typeof readerVisit>;
export const postDialogue = z
  .strictObject({
    // The Logbook can also be answered at a public character or a private reader.
    meeting: readerVisit
      .extend({
        placementId: anchor.optional(),
        reader: readerVisit.shape.reader.optional(),
        speakers: z
          .array(
            readerVisit.extend({
              objectives: z.array(objectiveId).min(1).max(50),
            }),
          )
          .min(1)
          .max(20)
          .optional(),
        prop: z.literal("campfire").optional(),
      })
      .refine(
        (m) =>
          m.reader
            ? !m.placementId &&
              !m.prop &&
              !m.reader.resident.isDutyOfficer &&
              !m.reader.resident.onVisit
            : !!m.placementId && !m.speakers,
        "Choose one permanent character or private reader.",
      )
      .optional(),
    // A private reader follows the player's saved route between selected stops.
    field: z
      .strictObject({
        after: z.union([objectiveId, z.array(objectiveId).min(1).max(50)]),
        resident: villagePost.shape.resident.unwrap(),
      })
      .optional(),
    briefing: villageEncounter.shape.briefing.extend({ anchor }).optional(),
    topics: z
      .array(z.union([topic.extend({ objectiveId }).strict(), greetingTopic]))
      .max(50),
    ending: arrival.extend({ label }).strict().optional(),
  })
  .refine(
    (v) => !!v.meeting || v.topics.length > 0,
    "Add at least one conversation topic.",
  );
export type PostDialogue = z.infer<typeof postDialogue>;

/** Use the same actor key for navigation and staging. A change of speaker closes the old camera shot. */
export function dialogueMeeting(
  quest: Pick<EncounterQuest, "content"> & { id: string },
  id?: string,
) {
  const base = quest.content.postDialogue?.meeting;
  if (!base) return;
  // A roaming giver asks the opening question wherever the player met them.
  const first = quest.content.objectives[0];
  if (first?.id === id && first?.liveSpeaker) return;
  if (id && base.speakers) {
    for (const [index, speaker] of base.speakers.entries()) {
      if (speaker.objectives.includes(id))
        return {
          ...speaker,
          readerQuestId: `${quest.id}:${index + 1}`,
          placementId: undefined,
          prop: undefined,
        };
    }
  }
  return { ...base, readerQuestId: base.reader ? quest.id : undefined };
}

/** A single stop keeps its original scalar ID in authored content. */
export function readerArrivals(field: PostDialogue["field"]) {
  return !field ? [] : Array.isArray(field.after) ? field.after : [field.after];
}

type ReaderStep = {
  id: string;
  task: string;
  nextObjectiveId?: unknown;
  completionOutcome?: string;
  failObjectiveId?: string;
  resetObjectiveId?: string;
  overworldPlacementId?: string;
};

/** A loss may retry the fight from a letter, but must never lead to its victory reader. */
export function isReaderVictory(o: ReaderStep, objectives: readonly ReaderStep[]) {
  if (
    o.task !== "defeat_opponents" ||
    o.completionOutcome !== "Win" ||
    o.overworldPlacementId
  )
    return false;
  if (!o.failObjectiveId) return true;
  const loss = objectives.find((step) => step.id === o.failObjectiveId);
  if (!loss || loss.id === o.nextObjectiveId || loss.nextObjectiveId) return false;
  if (loss.task === "fail_quest") return !loss.resetObjectiveId;
  if (
    loss.task !== "reset_quest" ||
    !loss.resetObjectiveId ||
    loss.resetObjectiveId === o.nextObjectiveId
  )
    return false;
  const retry = objectives.find((step) => step.id === loss.resetObjectiveId);
  return (
    retry?.task === "dialog" &&
    Array.isArray(retry.nextObjectiveId) &&
    retry.nextObjectiveId.some((reply) => reply?.nextObjectiveId === o.id)
  );
}

/** Only an immediate letter without its own placement can use a field reader. */
export function fieldReaderStops<T extends ReaderStep>(objectives: readonly T[]) {
  return objectives.filter(
    (o) =>
      (o.task === "move_to_location" || isReaderVictory(o, objectives)) &&
      objectives.some(
        (next) =>
          next.id === o.nextObjectiveId &&
          next.task === "dialog" &&
          !next.overworldPlacementId,
      ),
  );
}

/** Match by stable village ID. The published anchor supplies the resident's identity. */
export function homeGreetings(visit: PostDialogue) {
  return visit.topics.flatMap((t) => ("greetings" in t ? t.greetings : []));
}

/** Field readers carry forward a letter introduced by a resident at the start of the quest. */
export function hasOpeningGreeting(
  objectives: EncounterQuest["content"]["objectives"],
  visit: PostDialogue,
) {
  const opening = objectives.find((o) => !findPredecessor(objectives, o.id));
  return (
    opening?.task === "dialog" &&
    !opening.overworldPlacementId &&
    visit.topics.some((t) => t.objectiveId === opening.id && "greetings" in t)
  );
}

/** A shared errand can name a Syndicate resident in place of its village speaker. */
export function briefingAnchor(
  scene?: VillageEncounter | PostDialogue,
  villageId?: string | null,
) {
  const briefing = scene?.briefing;
  return villageId === VILLAGE_SYNDICATE_ID
    ? (briefing?.boardAnchor ?? briefing?.anchor)
    : briefing?.anchor;
}

const farmTasks = [
  "seeds_planted",
  "plants_watered",
  "plants_fertilized",
  "plants_harvested",
];

/** A farm lesson alternates between a resident's dialogue and work at Home. */
export function isFarmLesson(quest: {
  questType: string;
  content: { objectives: readonly { task: string }[] };
}) {
  return (
    quest.questType === "starter" &&
    quest.content.objectives.some((o) => farmTasks.includes(o.task))
  );
}

/** Quest and map publication must agree on which villages need the route's posts. */
export function usesEncounterPosts(
  requiredVillage: string | null | undefined,
  scene: VillageEncounter | PostDialogue | undefined,
  village: { id: string; type: string },
) {
  if (scene && "topics" in scene && !scene.briefing)
    return (
      (!requiredVillage || requiredVillage === village.id) &&
      (village.type === "VILLAGE" ||
        village.id === VILLAGE_SYNDICATE_ID ||
        village.id === VILLAGE_WAKE_ISLAND_ID) &&
      homeGreetings(scene).some((g) => g.villageId === village.id)
    );
  return requiredVillage
    ? requiredVillage === village.id
    : village.type === "VILLAGE" ||
        (village.id === VILLAGE_SYNDICATE_ID && !!scene?.briefing?.boardAnchor);
}

/** Only playable stops have map posts. A failed battle can route through a reset node. */
export function isVillageStop(objective: {
  task: string;
  combatLesson?: string;
}): objective is {
  task:
    | "move_to_location"
    | "collect_item"
    | "defeat_opponents"
    | "dialog"
    | "start_battle";
} {
  return (
    objective.task === "move_to_location" ||
    objective.task === "collect_item" ||
    objective.task === "defeat_opponents" ||
    objective.task === "dialog" ||
    (objective.task === "start_battle" && !!objective.combatLesson)
  );
}

/** Timed pickups keep the objective's duration even when a tutorial uses the ordinary tile. */
export function postPickupSeconds(objective?: {
  task: string;
  collect_time_minutes?: number;
}) {
  return objective?.task === "collect_item"
    ? Math.round((objective.collect_time_minutes ?? 0) * 60_000) / 1000
    : 0;
}

type FieldBattle = { objectiveId: string; sectors: number[] };

/** A patrol chooses one sector per attempt. Its post must exist on every candidate map. */
export function fieldBattles(
  objectives: readonly {
    id: string;
    sectorType?: string;
    sectorList?: readonly string[];
  }[],
): FieldBattle[] {
  return objectives.flatMap((o) =>
    o.sectorType === "from_list"
      ? [{ objectiveId: o.id, sectors: (o.sectorList ?? []).map(Number) }]
      : [],
  );
}

type EncounterQuest = {
  questType: QuestType;
  requiredVillage?: string | null;
  consecutiveObjectives: boolean;
  teamEnabled: boolean;
  publicLocations?: boolean;
  content: {
    encounter?: VillageEncounter;
    isolated?: boolean;
    entryItems?: readonly unknown[];
    postDialogue?: PostDialogue;
    objectives: readonly {
      id: string;
      task: string;
      liveSpeaker?: boolean;
      battleResultOnly?: boolean;
      combatLesson?: string;
      collect_time_minutes?: number;
      sectorType?: string;
      sectorList?: readonly string[];
      sector?: number;
      longitude?: number;
      latitude?: number;
      locationType?: string;
      hideLocation?: boolean;
      overworldPlacementId?: string;
      structureAssetId?: string;
      attackers?: unknown[];
      nextObjectiveId?: string | { text: string; nextObjectiveId?: string }[];
      failObjectiveId?: string;
      completionOutcome?: string;
      resetObjectiveId?: string;
      opponentAIs?: readonly { ids: readonly string[]; number: number }[];
      collectItemIds?: readonly string[];
    }[];
  };
};

/** Only a direct incoming connection can select the departure for this approach. */
export function departurePosts(
  steps: VillageEncounter["steps"],
  objectives: EncounterQuest["content"]["objectives"],
  id: string,
) {
  const sources = objectives.filter(
    (o) =>
      o.nextObjectiveId === id ||
      (Array.isArray(o.nextObjectiveId) &&
        o.nextObjectiveId.some((reply) => reply?.nextObjectiveId === id)),
  );
  return new Set(
    steps
      .filter((s) => sources.some((o) => o.id === s.objectiveId))
      .map((s) => s.anchor),
  );
}

function isFixedBattle(o: EncounterQuest["content"]["objectives"][number]) {
  return (
    o.task === "defeat_opponents" &&
    o.completionOutcome === "Win" &&
    o.sectorType === "specific" &&
    o.locationType === "specific" &&
    !o.overworldPlacementId &&
    !o.failObjectiveId &&
    !o.resetObjectiveId &&
    !Array.isArray(o.nextObjectiveId) &&
    !o.combatLesson
  );
}

/** Every stop requires a victory at its own mark and has no alternate outcome. */
export function isFixedBattleRoute(
  objectives: EncounterQuest["content"]["objectives"],
) {
  return objectives.length > 0 && objectives.every(isFixedBattle);
}

/** A survey follows one marked path. Legacy single-sector lists fix a battle just as a named sector does. */
export function isSurveyRoute(objectives: EncounterQuest["content"]["objectives"]) {
  return (
    objectives.some((o) => o.task === "collect_item") &&
    objectives.some((o) => o.task === "move_to_location") &&
    objectives.some((o) => o.task === "defeat_opponents") &&
    objectives.every((o, index) => {
      if (
        o.nextObjectiveId !== objectives[index + 1]?.id ||
        o.overworldPlacementId ||
        o.failObjectiveId ||
        o.resetObjectiveId ||
        o.hideLocation ||
        o.combatLesson ||
        o.attackers?.length ||
        o.locationType !== "specific"
      )
        return false;
      if (o.task === "defeat_opponents") {
        return (
          o.completionOutcome === "Win" &&
          (o.sectorType === "specific" ||
            (o.sectorType === "from_list" &&
              o.sectorList?.length === 1 &&
              o.sectorList[0] === String(o.sector)))
        );
      }
      return (
        o.sectorType === "specific" &&
        (o.task === "move_to_location" ||
          (o.task === "collect_item" &&
            o.collectItemIds?.length === 1 &&
            !o.collect_time_minutes))
      );
    })
  );
}

/** A home delivery stays on its rolled village tile, independent of the optional speaker. */
function isHomeDelivery(objectives: EncounterQuest["content"]["objectives"]) {
  const [stop] = objectives;
  return (
    objectives.length === 1 &&
    stop?.task === "move_to_location" &&
    stop.sectorType === "user_village" &&
    stop.locationType === "random" &&
    !stop.overworldPlacementId &&
    !stop.structureAssetId &&
    !stop.nextObjectiveId &&
    !stop.failObjectiveId &&
    !stop.resetObjectiveId &&
    !stop.hideLocation &&
    !stop.attackers?.length
  );
}

/** Solo events and stories can track victories in parallel, even with editor links. */
export function isParallelRecord(quest: EncounterQuest) {
  const { objectives } = quest.content;
  if (quest.consecutiveObjectives || quest.teamEnabled || quest.content.encounter)
    return false;
  if (quest.questType !== "event" && quest.questType !== "story") return false;
  if (
    objectives.length &&
    objectives.every((o) => o.task === "arena_kills" || o.task === "pvp_kills")
  )
    return true;
  // Event logs may also combine other assignments with fixed battles.
  return (
    quest.questType === "event" &&
    objectives.some((o) => o.task === "complete_specific_quest") &&
    objectives.every(
      (o) =>
        !o.nextObjectiveId &&
        (o.task === "complete_specific_quest" || (o.hideLocation && isFixedBattle(o))),
    )
  );
}

/** A home briefing can introduce field assignments without relocating their objectives. */
export function supportsResidentBriefing(quest: EncounterQuest) {
  const { objectives } = quest.content;
  // At a public lair the party shares the battle, never a choice or a trip home.
  if (quest.teamEnabled)
    return (
      quest.questType === "event" &&
      quest.consecutiveObjectives &&
      !!quest.publicLocations &&
      !quest.content.encounter &&
      objectives.length === 1 &&
      !!objectives[0]?.structureAssetId &&
      !objectives[0].nextObjectiveId &&
      isFixedBattle(objectives[0])
    );
  return (
    quest.questType === "starter" ||
    quest.questType === "anbu" ||
    isParallelRecord(quest) ||
    (quest.questType === "event" &&
      quest.consecutiveObjectives &&
      !quest.content.encounter &&
      (isFixedBattleRoute(objectives) ||
        isSurveyRoute(objectives) ||
        isHomeDelivery(objectives) ||
        (objectives.length === 1 && objectives[0]?.task === "pvp_kills")))
  );
}

/** Local speakers can present only choices that are already playable in the Logbook. */
export function isReaderChoice(o: EncounterQuest["content"]["objectives"][number]) {
  return (
    o.task === "dialog" &&
    !o.liveSpeaker &&
    !o.overworldPlacementId &&
    Array.isArray(o.nextObjectiveId) &&
    o.nextObjectiveId.length > 0
  );
}

/** A published solo adventure with its own speaker can be played alongside habitat hunts. */
export function isHuntingAdventure(quest: EncounterQuest & { hidden: boolean }) {
  return (
    quest.questType === "hunting" &&
    !quest.hidden &&
    !!quest.content.postDialogue?.meeting?.reader &&
    !encounterProblem(quest)
  );
}

/** Keep location resolution and progression unambiguous. Other quest graphs keep their own rules. */
export function encounterProblem(quest: EncounterQuest) {
  const { encounter, objectives, postDialogue: visit } = quest.content;
  if (
    objectives.some(
      (o) =>
        o.battleResultOnly &&
        (quest.questType !== "achievement" ||
          encounter ||
          quest.content.isolated ||
          quest.content.entryItems?.length ||
          o.hideLocation ||
          o.overworldPlacementId ||
          o.structureAssetId ||
          o.attackers?.length),
    )
  )
    return "Battle results alone require an achievement without a placed encounter or ambush.";
  if (visit?.meeting) {
    const choices = objectives.filter(isReaderChoice);
    if (
      encounter ||
      visit.field ||
      visit.briefing ||
      visit.ending ||
      visit.topics.length ||
      (quest.questType !== "event" &&
        !(
          (isPetTaskQuestType(quest.questType) ||
            quest.questType === "special" ||
            quest.questType === "story" ||
            quest.questType === "pvp" ||
            quest.questType === "overworld") &&
          visit.meeting.reader
        )) ||
      quest.teamEnabled ||
      !quest.consecutiveObjectives ||
      !choices.length
    )
      return "A map conversation needs a solo, consecutive story, event, overworld, PvP, Special, hunting or gathering quest with a choice in the Logbook.";
    const available = new Set(choices.map((o) => o.id));
    for (const speaker of visit.meeting.speakers ?? []) {
      if (speaker.reader.resident.isDutyOfficer || speaker.reader.resident.onVisit)
        return "Choose a private speaker for each conversation.";
      if (speaker.objectives.some((id) => !available.delete(id)))
        return "Assign each Logbook choice to one speaker and remove missing choices.";
    }
    if (!available.size) return "Keep at least one choice for the main speaker.";
    return;
  }
  if (visit) {
    if (encounter || !POST_DIALOGUE_QUEST_TYPES.includes(quest.questType))
      return "Optional visits belong to starters, stories, events, ANBU assignments, medical and PvP missions, achievements, tiers and dailies without an assigned route.";
    const allowsGreetings =
      LOCAL_GREETING_QUEST_TYPES.includes(quest.questType) && !isParallelRecord(quest);
    const canBrief = supportsResidentBriefing(quest);
    if (
      allowsGreetings &&
      (!quest.consecutiveObjectives ||
        (quest.teamEnabled && !(visit.briefing && canBrief)))
    )
      return "Choose a consecutive solo quest or brief a team on one public battle.";
    if (
      allowsGreetings &&
      !canBrief &&
      (visit.briefing || visit.ending || !visit.topics.length)
    )
      return "Choose local greetings without a separate briefing or ending.";
    if (quest.requiredVillage && visit.briefing?.boardAnchor)
      return "Choose just the local speaker for a village-specific visit.";
    if (visit.field) {
      const arrivals = readerArrivals(visit.field);
      const available = fieldReaderStops(objectives);
      if (
        !FIELD_READER_QUEST_TYPES.includes(quest.questType) ||
        visit.briefing ||
        visit.field.resident.onVisit ||
        visit.field.resident.isDutyOfficer ||
        !arrivals.length ||
        new Set(arrivals).size !== arrivals.length ||
        !arrivals.every((id) => available.some((o) => o.id === id))
      )
        return "Choose distinct arrivals followed by letters on a starter, ANBU assignment, medical mission or event.";
      if (!hasOpeningGreeting(objectives, visit))
        return "A field reader needs a local greeting on the opening dialogue without an overworld placement.";
    }
    const ids = new Set(objectives.map((o) => o.id));
    if (
      ids.size !== objectives.length ||
      visit.topics.some((t) => !ids.delete(t.objectiveId)) ||
      (!allowsGreetings && ids.size)
    )
      return allowsGreetings
        ? "Choose a different quest objective for each topic."
        : "Each objective needs exactly one conversation topic.";
    if (!visit.briefing) {
      if (!allowsGreetings || visit.ending)
        return "Only local greetings can omit the briefing. They have no ending.";
      for (const t of visit.topics) {
        if (!("greetings" in t)) return "Choose the residents for each greeting.";
        const homes = new Set(t.greetings.map((g) => g.villageId));
        if (
          homes.size !== t.greetings.length ||
          (quest.requiredVillage && !homes.has(quest.requiredVillage)) ||
          (quest.requiredVillage && homes.size > 1)
        )
          return "Use one greeting per home village for each objective.";
      }
      return;
    }
    if (!allowsGreetings && !visit.ending) return "Add an ending for the visit.";
    if (visit.topics.some((t) => "greetings" in t))
      return "Use either local greetings or a conversation with a briefing.";
    if (
      [visit.briefing, ...visit.topics, visit.ending].some(
        (d) => d && "questions" in d && d.questions.some((q) => q.showDetail),
      )
    )
      return "Optional visits stay with the speaker. Remove prop close-ups.";
    return;
  }
  if (!encounter) return;
  if (
    !VILLAGE_ENCOUNTER_QUEST_TYPES.includes(quest.questType) ||
    !quest.consecutiveObjectives ||
    quest.teamEnabled
  )
    return "Village encounters require a solo mission, crime, errand or starter quest with consecutive objectives.";
  if (quest.questType === "crime" && quest.requiredVillage !== VILLAGE_SYNDICATE_ID)
    return "Choose the Syndicate for a Crimes Board encounter.";
  // A public entrance pins the tracker to its own tile and would reset the post timer.
  if (quest.publicLocations && objectives.some((o) => o.structureAssetId))
    return "Use a village post instead of a public structure for encounter stops.";
  const route = objectives.filter((o) => o.task !== "reset_quest");
  const ids = new Set(encounter.steps.map((s) => s.objectiveId));
  const farm = isFarmLesson(quest);
  const stops = farm ? route.filter((o) => ids.has(o.id)) : route;
  const first = objectives[0];
  if (farm) {
    if (
      first?.task !== "dialog" ||
      !ids.has(first.id) ||
      !encounter.briefing.anchor ||
      encounter.steps.some((step) => step.anchor !== encounter.briefing.anchor) ||
      stops.some((o) => o.task !== "dialog")
    )
      return "Start at the instructor and assign only spoken dialogue to that post.";
    if (
      route.some(
        (o) =>
          (o.task !== "dialog" &&
            o.task !== "win_quest" &&
            !farmTasks.includes(o.task)) ||
          (o.task === "dialog" &&
            !ids.has(o.id) &&
            (!Array.isArray(o.nextObjectiveId) || o.nextObjectiveId.length !== 1)) ||
          o.overworldPlacementId ||
          o.attackers?.length ||
          o.hideLocation ||
          o.sector !== undefined ||
          o.longitude !== undefined ||
          o.latitude !== undefined,
      )
    )
      return "Use dialogue, farm work and a final win without locations, ambushes or NPC bindings.";
  }
  if (!first || !isVillageStop(first) || (!farm && first.task === "dialog"))
    return "Start the route with a travel, pickup or battle objective.";
  if (
    encounter.briefing.boardAnchor &&
    ((quest.questType !== "errand" && quest.questType !== "starter") ||
      quest.requiredVillage)
  )
    return "Only errands and starter quests open to every village can add a Crimes Board resident.";
  const home = stops.find((o) => o.task !== "dialog" && o.sectorType !== "from_list");
  if (
    quest.requiredVillage === VILLAGE_SYNDICATE_ID &&
    (home?.sectorType !== "specific" || !encounter.briefing.anchor)
  )
    return "Choose a briefing resident and a fixed sector for the Crimes Board.";
  for (const o of stops) {
    if (o.sectorType !== "from_list") continue;
    if (o.task !== "defeat_opponents" || home?.sectorType !== "specific")
      return "Use sector lists for battles with a fixed village to return to.";
    if (o.id === encounter.handIn.objectiveId)
      return "Choose a village post to collect the reward.";
    if (
      !o.sectorList?.length ||
      o.sectorList.some(
        (id) =>
          !isValidSectorId(Number(id)) ||
          String(Number(id)) !== id ||
          Number(id) === home.sector,
      )
    )
      return "Choose field sectors outside the village for each patrol.";
  }
  if (home?.sectorType === "specific") {
    if (!quest.requiredVillage?.trim())
      return "Choose a required village for a fixed-sector encounter.";
    if (
      home.sector === undefined ||
      !isValidSectorId(home.sector) ||
      stops.some(
        (o) =>
          o.task !== "dialog" &&
          o.sectorType !== "from_list" &&
          o.sector !== home.sector,
      )
    )
      return "Use the same village sector for every local stop.";
  } else if (
    !farm &&
    home?.task !== "start_battle" &&
    home?.sectorType !== "user_village"
  )
    return "Choose the player's village or a specific village sector.";
  if (
    stops.some(
      (o) =>
        !isVillageStop(o) ||
        (o.task !== "dialog" &&
          o.task !== "start_battle" &&
          ((o.sectorType !== home?.sectorType && o.sectorType !== "from_list") ||
            o.locationType !== "specific")) ||
        o.hideLocation ||
        o.overworldPlacementId ||
        o.attackers?.length,
    )
  )
    return "Use visible travel, pickup, battle or dialogue stops with specific tiles. Remove ambushes and NPC bindings.";
  for (const o of stops) {
    const step = encounter.steps.find((s) => s.objectiveId === o.id);
    if (step?.walkFrom) {
      if (
        !step.onFoot ||
        step.escort ||
        step.supportingCast?.some((actor) => actor.follow)
      )
        return "Choose a solo walk before limiting the departure post.";
      if (!departurePosts(encounter.steps, objectives, o.id).has(step.walkFrom.anchor))
        return "Choose a departure post connected directly to this stop.";
    }
    if (step?.escort) {
      if (
        o.sectorType === "from_list" ||
        !encounter.steps.some((s) => s.anchor === step.escort?.from)
      )
        return "Choose a visiting character from a post on the village route.";
      if (step.supportingCast?.length === 2)
        return "Leave room in the supporting cast for the visiting character.";
    }
    if (step?.opponentPortrait && !step.opponentName)
      return "Name the opponent whose outfit you copied.";
    if (step?.opponentName && o.task !== "defeat_opponents")
      return "Only a battle can name an opponent.";
    if (o.task === "dialog" && (step?.seconds || step?.followUp))
      return "Dialogue choices advance immediately. Put the reply on the next stop.";
    if (o.task === "defeat_opponents" || o.task === "start_battle") {
      const roster = o.opponentAIs;
      if (
        !roster?.length ||
        roster.some(
          ({ ids, number }) =>
            !ids.length ||
            ids.some((id) => !id) ||
            !Number.isInteger(number) ||
            number < 1,
        ) ||
        roster.reduce((n, entry) => n + entry.ids.length * entry.number, 0) >
          QUEST_MAX_ATTACKERS
      )
        return `Choose 1–${QUEST_MAX_ATTACKERS} opponents for each battle.`;
      if (
        step?.opponentName &&
        (roster.length !== 1 || roster[0]?.number !== 1 || roster[0].ids.length !== 1)
      )
        return "A battle name requires exactly one opponent.";
      if (step?.seconds || step?.followUp)
        return "Battle actions start combat immediately. Put the outcome on the battle objective.";
    }
    const seconds = postPickupSeconds(o);
    if (seconds > 300) return "A live pickup can take at most five minutes.";
    if (
      seconds &&
      encounter.steps.some((step) => step.objectiveId === o.id && step.seconds)
    )
      return "This pickup uses the collection timer. Set the stop duration to zero.";
  }
  const props = encounter.steps.filter((step) => step.pendingProp);
  if (new Set(props.map((step) => step.anchor)).size !== props.length)
    return "Only one objective can change the prop at a given post.";
  if (
    ids.size !== stops.length ||
    encounter.steps.length !== ids.size ||
    stops.some((o) => !ids.has(o.id))
  )
    return "Assign exactly one interaction to each objective.";
  const byId = new Map(objectives.map((o) => [o.id, o]));
  if (byId.size !== objectives.length) return "Give each objective a unique ID.";
  if (!ids.has(encounter.handIn.objectiveId))
    return "Choose a return location on the route.";
  const pending = new Map(
    route.map((stop) => [stop.id, { stop, parents: new Set<string>() }]),
  );
  let terminals = 0;
  for (const stop of route) {
    const next = stop.nextObjectiveId;
    const targets: string[] = [];
    if (stop.task === "dialog") {
      if (!Array.isArray(next) || !next.length)
        return "Add at least one choice to each dialogue.";
      for (const choice of next) {
        if (!choice?.text?.trim() || !choice.nextObjectiveId?.trim())
          return "Give each dialogue choice text and a next objective.";
        targets.push(choice.nextObjectiveId);
      }
    } else if (next) {
      if (typeof next !== "string")
        return "Connect each stop to a valid next objective.";
      targets.push(next);
    }
    if (farm && (stop.task === "win_quest") !== !targets.length)
      return "End the lesson with a final win.";
    if (!targets.length) terminals++;
    for (const target of targets) {
      const successor = pending.get(target);
      if (!successor) return "Connect each stop to a valid next objective.";
      if (
        farm &&
        (stop.id === encounter.handIn.objectiveId) !==
          (successor.stop.task === "win_quest")
      )
        return "End the lesson with a reply at the hand-in post leading to the win.";
      successor.parents.add(stop.id);
    }
  }
  if (terminals !== 1) return "Bring all routes together at a single final stop.";
  const resets = new Set(objectives.filter((o) => o.task === "reset_quest"));
  const retryable = new Map<string, Set<string>>();
  while (pending.size) {
    const ready = [...pending.values()].find(({ parents }) =>
      [...parents].every((id) => retryable.has(id)),
    );
    if (!ready) return "Remove cycles from the route. Use resets for battle retries.";
    const { stop: current, parents } = ready;
    if (!parents.size && current !== first)
      return "Connect all interactions from the first objective.";
    pending.delete(current.id);
    // At a merge, a retry must be reachable on every incoming route without
    // replaying an inventory grant. A pickup that grants an item clears the set.
    const [path = [], ...others] = [...parents].map((parent) => retryable.get(parent));
    const allowed = new Set<string>();
    if (!current.collectItemIds?.length) {
      for (const stop of path) {
        if (others.every((route) => route?.has(stop))) allowed.add(stop);
      }
      allowed.add(current.id);
    }
    retryable.set(current.id, allowed);
    if (current.task === "defeat_opponents" && current.failObjectiveId) {
      const reset = byId.get(current.failObjectiveId);
      if (
        reset?.task !== "reset_quest" ||
        reset.nextObjectiveId ||
        !reset.resetObjectiveId ||
        !allowed.has(reset.resetObjectiveId)
      )
        return "On defeat, reset to this fight or an earlier stop after the last item pickup.";
      resets.delete(reset);
    }
  }
  if (resets.size) return "Connect each reset to a battle’s failure path.";
}

/** Fixed stops must belong to the published village whose posts they use. */
export function encounterSectorProblem(
  objectives: readonly { sectorType?: string; sector?: number }[],
  sector: number,
) {
  if (objectives.some((o) => o.sectorType === "specific" && o.sector !== sector))
    return `Set every stop to the required village’s sector (${sector}).`;
}

/** A route must remain playable in every village where it can be drawn. */
export function missingPost(
  encounter: VillageEncounter | PostDialogue,
  anchors: readonly PostAnchor[],
  villageId?: string,
  fields: readonly FieldBattle[] = [],
) {
  const briefing = briefingAnchor(encounter, villageId);
  if ("topics" in encounter) {
    const posts = briefing
      ? [briefing]
      : homeGreetings(encounter)
          .filter((g) => g.villageId === villageId)
          .map((g) => g.anchor);
    for (const key of posts) {
      const speaker = anchors.find((a) => a.key === key)?.post?.resident;
      if (!speaker || speaker.onVisit)
        return `Choose a permanent resident at “${key}”.`;
    }
    return;
  }
  if (briefing && !postResident(anchors.find((a) => a.key === briefing)?.post, anchors))
    return `The briefing post “${briefing}” needs a resident.`;
  for (const step of encounter.steps) {
    if (fields.some((f) => f.objectiveId === step.objectiveId)) continue;
    const post = anchors.find((a) => a.key === step.anchor)?.post;
    if (!post) return `Missing quest post “${step.anchor}”.`;
    if (step.escort) {
      const source = anchors.find((a) => a.key === step.escort?.from)?.post;
      const visitor = postResident(source, anchors);
      if (!visitor?.onVisit)
        return `Choose a temporary resident at “${step.escort.from}” to walk this route.`;
      if (
        step.escort.role === "guest" &&
        (visitor === postResident(post, anchors) || !postResident(post, anchors))
      )
        return "A guest needs a different speaker to meet at the destination.";
      if (step.escort.role === "cart" && (post.prop !== "cart" || !post.propOnVisit))
        return "Choose a destination where the cart appears on arrival.";
    }
    if (post.visitorFrom && !postResident(post, anchors))
      return `Missing visitor at “${step.anchor}”.`;
    if (step.pendingProp && (!post.prop || post.propOnVisit))
      return `Choose a permanent finished prop at “${step.anchor}” on the village map.`;
    if (
      step.objectiveId === encounter.handIn.objectiveId &&
      !postResident(post, anchors)
    )
      return `The hand-in post “${step.anchor}” needs a resident.`;
  }
}

/** Check only the patrols that can send a player to this sector, even on maps without villages. */
export function missingFieldPost(
  encounter: VillageEncounter | PostDialogue,
  anchors: readonly PostAnchor[],
  sector: number,
  fields: readonly FieldBattle[],
) {
  if ("topics" in encounter) return;
  for (const field of fields) {
    if (!field.sectors.includes(sector)) continue;
    const step = encounter.steps.find((s) => s.objectiveId === field.objectiveId);
    if (!step) continue;
    const post = anchors.find((a) => a.key === step.anchor)?.post;
    if (!postResident(post, anchors))
      return `The field post “${step.anchor}” needs a resident.`;
    if (step.pendingProp && (!post?.prop || post.propOnVisit))
      return `Choose a permanent finished prop at “${step.anchor}”.`;
  }
}
