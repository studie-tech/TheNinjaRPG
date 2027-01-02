import { describe, expect, it } from "bun:test";
import { SECTOR_MAP_MAX_DIMENSION } from "@/drizzle/constants";
import { placementToSectorUser } from "@/libs/overworldAi";
import {
  fieldLetter,
  fieldVisitUpdate,
  giverPage,
  stageFieldVisit,
} from "@/libs/quest/fieldVisit";
import { villageCast } from "@/libs/quest/villageCast";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { getNeighborCoordinates, postCells } from "@/libs/sector-map/validation";
import {
  dialogueMeeting,
  encounterProblem,
  postDialogue,
} from "@/validators/encounter";
import { QuestTracker } from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

const resident = { ...dutyOfficer, name: "Masked proctor" };
const field = { after: "arrive", resident };
const question = (id: string, nextObjectiveId: string) => ({
  id,
  task: "dialog",
  nextObjectiveId: [{ text: "Yes", nextObjectiveId }],
});
const quest = trackerQuest(
  "paper",
  [
    question("invitation", "arrive"),
    { id: "arrive", task: "move_to_location", nextObjectiveId: "first" },
    question("first", "added"),
    question("added", "last"),
    question("last", "find"),
    { id: "find", task: "move_to_location", nextObjectiveId: "finish" },
    question("finish", "win"),
    { id: "win", task: "win_quest" },
  ],
  "starter",
  {
    consecutiveObjectives: true,
    content: {
      postDialogue: {
        field,
        topics: [
          {
            objectiveId: "invitation",
            greetings: [{ villageId: "v1", anchor: "home", line: "A letter." }],
          },
        ],
      },
    },
  },
);
const goals = [
  { id: "invitation", done: true, selectedNextObjectiveId: "arrive" },
  {
    id: "arrive",
    done: true,
    selectedNextObjectiveId: "first",
    sector: 1,
    longitude: 2,
    latitude: 2,
  },
  { id: "first", done: true, selectedNextObjectiveId: "last" },
];
const attempt = trackerUser([quest]).userQuests;
const progress = (extra: object[] = []) => [
  QuestTracker.parse({ id: quest.id, goals: [...goals, ...extra] }),
];
const map = sectorMap(5, 5, () => ({ zone: "water", terrain: "ocean" }));
const clear = () => false;

describe("private field readers", () => {
  it("requires a local greeting on the unplaced opening dialogue only for field readers", () => {
    const row = structuredClone(attempt[0]!);
    const { objectives } = row.quest.content;
    const visit = row.quest.content.postDialogue!;
    const opening = objectives[0]!;
    objectives.reverse();
    visit.topics.unshift({ ...visit.topics[0]!, objectiveId: "first" });
    expect(encounterProblem(row.quest)).toBeUndefined();
    expect(fieldLetter(row, progress()[0])?.letter.id).toBe("last");

    const greeting = visit.topics.pop()!;
    expect(postDialogue.safeParse(visit).success).toBe(true);
    expect(fieldLetter(row, progress()[0])).toBeUndefined();
    expect(encounterProblem(row.quest)).toContain("opening dialogue");

    delete visit.field;
    expect(encounterProblem(row.quest)).toBeUndefined();

    visit.field = field;
    visit.topics.push(greeting);
    opening.overworldPlacementId = "giver";
    expect(fieldLetter(row, progress()[0])).toBeUndefined();
    expect(encounterProblem(row.quest)).toContain("opening dialogue");
  });

  it("binds to a completed move and follows the selected route even if a question was added", () => {
    const def = attempt[0]?.quest;
    if (!def) throw new Error("Missing quest");
    expect(encounterProblem(def)).toBeUndefined();
    expect(
      encounterProblem({
        ...def,
        content: {
          ...def.content,
          postDialogue: {
            ...def.content.postDialogue!,
            field: { after: "first", resident },
          },
        },
      }),
    ).toContain("arrival");
    const visit = stageFieldVisit(map, attempt, progress(), clear);
    expect(visit?.story.letter.id).toBe("last");
    expect(visit?.map.anchors.at(-1)).toMatchObject({ key: "field:paper", x: 2, y: 2 });
    expect(map.anchors).toHaveLength(1);
    const actors = visit && villageCast(visit.map).actors;
    expect(actors).toHaveLength(1);
    expect(actors?.[0]).toMatchObject({
      username: resident.name,
      isStoryActor: true,
      npcInteractionType: "FRIENDLY",
    });
  });
  it("opens the selected report when another quest has a reader in the same sector", () => {
    const row = attempt[0]!;
    const second = { ...row, questId: "other", quest: { ...row.quest, id: "other" } };
    const saved = [...progress(), QuestTracker.parse({ id: second.questId, goals })];
    const visit = stageFieldVisit(map, [row, second], saved, clear, [], second.questId);
    expect(visit?.story.post).toBe("field:other");
    expect(
      stageFieldVisit(map, [row], saved, clear, [], second.questId),
    ).toBeUndefined();
  });

  it("follows the most recent selected stop and ignores stale coordinates on other branches", () => {
    const def = attempt[0]!.quest;
    const medical = (after: string[]) => ({
      ...def,
      questType: "medical" as const,
      content: {
        ...def.content,
        postDialogue: { ...def.content.postDialogue!, field: { after, resident } },
      },
    });
    const route = medical(["find", "arrive"]);
    expect(encounterProblem(route)).toBeUndefined();
    expect(postDialogue.parse(route.content.postDialogue)).toEqual(
      route.content.postDialogue,
    );
    for (const ids of [["find", "find"], ["arrive", "missing"], ["arrive", "last"], []])
      expect(encounterProblem(medical(ids))).toContain("arrival");
    expect(encounterProblem({ ...route, teamEnabled: true })).toContain("solo");
    expect(encounterProblem({ ...route, questType: "story" })).toContain("arrival");

    const attempts = [{ ...attempt[0]!, quest: route }];
    const second = {
      id: "find",
      done: true,
      selectedNextObjectiveId: "finish",
      sector: 2,
      longitude: 3,
      latitude: 3,
    };
    const away = { ...map, sector: 2 };
    const stale = progress([second]);
    expect(stageFieldVisit(map, attempts, stale, clear)?.story.letter.id).toBe("last");
    expect(stageFieldVisit(away, attempts, stale, clear)).toBeUndefined();
    const back = progress([
      { id: "last", done: true, selectedNextObjectiveId: "find" },
      second,
    ]);
    expect(stageFieldVisit(map, attempts, back, clear)).toBeUndefined();
    const visit = stageFieldVisit(away, attempts, back, clear);
    expect(visit?.story.letter.id).toBe("finish");
    expect(visit?.map.anchors.at(-1)).toMatchObject({ x: 3, y: 3 });
    second.sector = 1;
    const local = progress([
      { id: "last", done: true, selectedNextObjectiveId: "find" },
      second,
    ]);
    expect(
      stageFieldVisit(map, attempts, local, clear)?.map.anchors.at(-1),
    ).toMatchObject({ x: 3, y: 3 });
    local[0]!.failed = true;
    expect(stageFieldVisit(map, attempts, local, clear)).toBeUndefined();
  });

  it.each(["event", "anbu"] as const)(
    "offers the next route from a local %s letter only after claims settle",
    (kind) => {
      for (const task of ["move_to_location", "defeat_opponents"]) {
        const current = structuredClone(attempt);
        const row = current[0]!;
        row.quest.questType = kind;
        const content = row.quest.content;
        delete content.postDialogue!.field;
        const leg = {
          id: "arrive",
          task,
          description: "Check the north gate.",
          completionOutcome: "Win",
          nextObjectiveId: "first",
        };
        content.objectives[1] = leg as (typeof content.objectives)[number];
        expect(encounterProblem(row.quest)).toBeUndefined();
        const source = {
          post: "home",
          selection: {
            questId: row.questId,
            attempt: `${row.id}:${row.startedAt?.getTime()}`,
            letter: true,
          },
        };
        const saved = [QuestTracker.parse({ id: row.questId, goals: [goals[0]] })];
        const hint = () => fieldVisitUpdate(source, current, saved);
        expect(hint()).toMatchObject({ label: "Show route", message: leg.description });
        expect(
          fieldVisitUpdate({ ...source, post: "other" }, current, saved),
        ).toBeUndefined();
        expect(
          fieldVisitUpdate(source, current, [{ ...saved[0]!, failed: true }]),
        ).toBeUndefined();
        row.pendingRewardChoice = {
          id: "offer",
          pickCount: 1,
          cards: [{ id: "cash", field: "reward_money", amount: 5 }],
        };
        expect(hint()).toBeUndefined();
        row.pendingRewardChoice = null;
        content.objectives[0]!.reward_money = 5;
        expect(hint()).toBeUndefined();
        saved[0]!.goals[0]!.collected = true;
        expect(hint()?.message).toBe(leg.description);
        content.postDialogue!.field = field;
        expect(hint()?.message).toBe(leg.description);
        expect(
          fieldVisitUpdate({ ...source, post: "field:paper" }, current, saved),
        ).toBeUndefined();
        row.completed = 1;
        expect(hint()).toBeUndefined();
      }
    },
  );

  it("offers the field scout’s next ANBU battle only after a saved arrival", () => {
    const current = structuredClone(attempt);
    const row = current[0]!;
    row.quest.questType = "anbu";
    const content = row.quest.content;
    const battle = {
      id: "duel",
      task: "defeat_opponents",
      completionOutcome: "Win",
      description: "Stop the couriers.",
      nextObjectiveId: "win",
    };
    content.objectives.splice(
      2,
      5,
      ...([question("first", "duel"), battle] as typeof content.objectives),
    );
    expect(encounterProblem(row.quest)).toBeUndefined();
    const source = stageFieldVisit(
      map,
      current,
      [QuestTracker.parse({ id: quest.id, goals: goals.slice(0, 2) })],
      clear,
    )!.story;
    const saved = [
      QuestTracker.parse({
        id: quest.id,
        goals: [
          goals[0],
          goals[1],
          { id: "first", done: true, selectedNextObjectiveId: "duel" },
        ],
      }),
    ];
    expect(fieldVisitUpdate(source, current, saved)?.message).toBe(battle.description);
    expect(
      fieldVisitUpdate({ ...source, post: "home" }, current, saved),
    ).toBeUndefined();
  });

  it("offers an approach but waits for a verified victory at the battle tile", () => {
    const current = structuredClone(attempt);
    const row = current[0]!;
    row.quest.questType = "medical";
    const content = row.quest.content;
    content.postDialogue!.field = { after: "boar", resident };
    const approach = content.objectives[1]!;
    if (approach.task !== "move_to_location") throw new Error("Missing approach");
    approach.description = "Check the canyon.";
    approach.nextObjectiveId = "boar";
    const encounter = {
      id: "boar",
      task: "defeat_opponents",
      completionOutcome: "Win",
      nextObjectiveId: "first",
    };
    const validate = (change: object) =>
      encounterProblem({
        ...row.quest,
        content: {
          ...content,
          objectives: [...content.objectives, { ...encounter, ...change }],
        },
      });
    expect(validate({})).toBeUndefined();
    for (const change of [
      { completionOutcome: "Any" },
      { completionOutcome: "Lose" },
      { failObjectiveId: "first" },
      { overworldPlacementId: "post" },
      { nextObjectiveId: "missing" },
      { nextObjectiveId: "find" },
    ])
      expect(validate(change)).toContain("arrival");
    content.objectives.splice(2, 0, encounter as (typeof content.objectives)[number]);

    const visit = {
      post: "home",
      selection: {
        questId: row.questId,
        attempt: `${row.id}:${row.startedAt?.getTime()}`,
        letter: true,
      },
    };
    const saved = (scout: boolean, won: boolean, selected = "first") => [
      QuestTracker.parse({
        id: quest.id,
        goals: [
          goals[0],
          { ...goals[1], done: scout, selectedNextObjectiveId: "boar" },
          {
            id: "boar",
            done: won,
            sector: 1,
            longitude: 3,
            latitude: 3,
            selectedNextObjectiveId: selected,
          },
        ],
      }),
    ];
    expect(fieldVisitUpdate(visit, current, saved(false, false))).toMatchObject({
      label: "Show route",
      message: "Check the canyon.",
    });
    for (const progress of [
      saved(false, false),
      saved(false, true),
      saved(true, false),
      saved(true, true, "last"),
    ])
      expect(stageFieldVisit(map, current, progress, clear)).toBeUndefined();
    const won = stageFieldVisit(map, current, saved(true, true), clear);
    expect(won?.story.letter.id).toBe("first");
    expect(won?.map.anchors.at(-1)).toMatchObject({ x: 3, y: 3 });
  });

  it("routes an event's first letter to a fight and reserves the field reader for a confirmed win", () => {
    const current = structuredClone(attempt);
    const row = current[0]!;
    row.quest.questType = "event";
    const content = row.quest.content;
    const battle = {
      id: "arrive",
      task: "defeat_opponents",
      completionOutcome: "Win",
      description: "Protect the boat.",
      nextObjectiveId: "first",
      failObjectiveId: "lost",
    };
    const lost = { id: "lost", task: "fail_quest" };
    content.objectives.splice(1, 1, battle as (typeof content.objectives)[number]);
    content.objectives.push(lost as (typeof content.objectives)[number]);
    expect(encounterProblem(row.quest)).toBeUndefined();
    expect(encounterProblem({ ...row.quest, questType: "anbu" })).toBeUndefined();
    for (const change of [{ teamEnabled: true }, { consecutiveObjectives: false }])
      expect(encounterProblem({ ...row.quest, ...change })).toContain("solo");
    for (const redirect of [
      { nextObjectiveId: "first" },
      { resetObjectiveId: "first" },
    ]) {
      const objectives = content.objectives.map((o) =>
        o.id === lost.id ? { ...o, ...redirect } : o,
      );
      expect(
        encounterProblem({ ...row.quest, content: { ...content, objectives } }),
      ).toContain("arrival");
    }
    const saved = (done: boolean, selectedNextObjectiveId?: string, failed = false) => [
      QuestTracker.parse({
        id: row.questId,
        failed,
        goals: [goals[0], { ...goals[1], done, selectedNextObjectiveId }],
      }),
    ];
    const visit = {
      post: "home",
      selection: {
        questId: row.questId,
        attempt: `${row.id}:${row.startedAt?.getTime()}`,
        letter: true,
      },
    };
    expect(fieldVisitUpdate(visit, current, saved(false))).toMatchObject({
      label: "Show route",
      message: battle.description,
    });
    for (const pending of [
      saved(false),
      saved(false, "first"),
      saved(true),
      saved(true, "lost"),
      saved(true, "first", true),
    ])
      expect(stageFieldVisit(map, current, pending, clear)).toBeUndefined();
    expect(
      stageFieldVisit(map, current, saved(true, "first"), clear)?.story.letter.id,
    ).toBe("first");
  });

  it("keeps a retry on the offer letter and stages the victory letter only for a live win", () => {
    const current = structuredClone(attempt);
    const row = current[0]!;
    row.quest.questType = "medical";
    const content = row.quest.content;
    content.postDialogue!.field = { after: ["arrive", "duel"], resident };
    const battle = {
      id: "duel",
      task: "defeat_opponents",
      completionOutcome: "Win",
      description: "Win the duel.",
      nextObjectiveId: "added",
      failObjectiveId: "reset",
    };
    const reset = { id: "reset", task: "reset_quest", resetObjectiveId: "first" };
    const offer = question("first", "duel");
    content.objectives.splice(
      2,
      1,
      ...([offer, battle, reset] as typeof content.objectives),
    );
    expect(encounterProblem(row.quest)).toBeUndefined();
    for (const target of ["added", "unknown", "arrive", "last"]) {
      reset.resetObjectiveId = target;
      expect(encounterProblem(row.quest)).toContain("arrival");
    }
    reset.resetObjectiveId = "first";
    const visit = {
      post: "field:paper",
      selection: {
        questId: row.questId,
        attempt: `${row.id}:${row.startedAt?.getTime()}`,
        letter: true,
      },
    };
    const saved = (done: boolean, selectedNextObjectiveId?: string) => [
      QuestTracker.parse({
        id: row.questId,
        goals: [
          goals[0],
          goals[1],
          { id: "first", done: true, selectedNextObjectiveId: "duel" },
          {
            id: "duel",
            sector: 1,
            longitude: 3,
            latitude: 3,
            done,
            selectedNextObjectiveId,
          },
        ],
      }),
    ];
    expect(fieldVisitUpdate(visit, current, saved(false))).toMatchObject({
      label: "Show route",
      message: battle.description,
    });
    for (const progress of [
      saved(false),
      saved(false, "added"),
      saved(true),
      saved(true, "reset"),
    ])
      expect(stageFieldVisit(map, current, progress, clear)).toBeUndefined();
    const won = saved(true, "added");
    expect(stageFieldVisit(map, current, won, clear)?.story.letter.id).toBe("added");
    const retry = [QuestTracker.parse({ id: row.questId, goals: goals.slice(0, 2) })];
    expect(stageFieldVisit(map, current, retry, clear)?.story.letter.id).toBe("first");
    row.quest.endsAt = "2021-01-01";
    expect(stageFieldVisit(map, current, won, clear)).toBeUndefined();
    expect(fieldVisitUpdate(visit, current, saved(false))).toBeUndefined();
  });

  it("keeps a crowded arrival beside its speaker when all six neighboring tiles have posts", () => {
    const at = { x: 2, y: 2 };
    const anchors = getNeighborCoordinates(at).map((p, i) => ({
      ...p,
      key: `stall-${i}`,
    }));
    const village = { ...map, anchors };
    const saved = progress();
    const before = structuredClone(saved);
    const visit = stageFieldVisit(village, attempt, saved, clear);
    const post = visit!.map.anchors.at(-1)!;
    expect(anchors).toHaveLength(6);
    expect(anchors.map(({ x, y }) => ({ x, y }))).toContainEqual({
      x: post.x,
      y: post.y,
    });
    const actor = postCells(post)[1]!;
    expect(actor).not.toEqual(at);
    expect(anchors.map(({ x, y }) => ({ x, y }))).not.toContainEqual(actor);
    expect(saved).toEqual(before);
    expect(stageFieldVisit(village, attempt, saved, () => true)).toBeUndefined();
  });

  it("offers travel after a home letter introduces a reader on this attempt", () => {
    const current = structuredClone(attempt);
    const row = current[0]!;
    row.quest.content.objectives[1]!.description = "Inspect the samples.";
    const selection = {
      questId: row.questId,
      attempt: `${row.id}:${row.startedAt?.getTime()}`,
      letter: true,
    };
    const saved = progress();
    saved[0]!.goals[1]!.done = false;
    const visit = { post: "home", selection };
    expect(fieldVisitUpdate(visit, current, saved)).toMatchObject({
      label: "Show route",
      message: "Inspect the samples.",
    });
    expect(
      fieldVisitUpdate({ ...visit, returnToCard: true }, current, saved),
    ).toBeUndefined();
    expect(
      fieldVisitUpdate({ ...visit, post: "other" }, current, saved),
    ).toBeUndefined();
    expect(
      fieldVisitUpdate(
        { ...visit, selection: { ...selection, attempt: "past" } },
        current,
        saved,
      ),
    ).toBeUndefined();
    row.quest.content.postDialogue!.field = { after: "find", resident };
    expect(fieldVisitUpdate(visit, current, saved)).toBeUndefined();
  });

  it("keeps a reader on clear ground even if trees block the travelling camera", () => {
    const visit = stageFieldVisit(
      map,
      attempt,
      progress(),
      (tile, check) => check !== "footing" || tile.x !== 2 || tile.y !== 1,
    );
    expect(visit?.map.anchors.at(-1)?.post?.side).toBe(1);
  });
  it("does not place the reader before arrival, across sectors, inside scenery or beyond the next stop", () => {
    const before = progress();
    before[0]!.goals[1]!.done = false;
    expect(stageFieldVisit(map, attempt, before, clear)).toBeUndefined();
    expect(
      stageFieldVisit({ ...map, sector: 2 }, attempt, progress(), clear),
    ).toBeUndefined();
    expect(stageFieldVisit(map, attempt, progress(), () => true)).toBeUndefined();
    const after = progress([
      { id: "last", done: true, selectedNextObjectiveId: "find" },
      { id: "find", done: true, selectedNextObjectiveId: "finish" },
    ]);
    expect(stageFieldVisit(map, attempt, after, clear)).toBeUndefined();
    expect(
      stageFieldVisit(
        map,
        attempt.map((a) => ({ ...a, completed: 1 })),
        progress(),
        clear,
      ),
    ).toBeUndefined();
  });
});

describe("event conversations at a friendly placement", () => {
  const place = {
    id: "guide",
    sector: 1,
    longitude: 3,
    latitude: 2,
    aiTemplateUserId: "speaker",
    interactionType: "FRIENDLY",
    positionVersion: 3,
    wanderRadius: 0,
    wildOnly: false,
  } as const;
  const npc = placementToSectorUser(place, {
    userId: "speaker",
    username: "Guide",
    avatar: null,
    avatarLight: null,
    curHealth: 100,
    maxHealth: 100,
    level: 1,
    rank: "JONIN",
  });
  const talk = {
    topics: [],
    meeting: {
      placementId: "guide",
      sector: 1,
      longitude: 3,
      latitude: 2,
      label: "Ask about the wreck",
      prop: "campfire" as const,
    },
  };
  const intro = trackerQuest(
    "beach",
    [
      question("intro", "ask"),
      question("ask", "claim"),
      { id: "claim", task: "win_quest" },
    ],
    "event",
    { consecutiveObjectives: true, content: { postDialogue: talk } },
  );
  const attempts = trackerUser([intro]).userQuests;
  const trackers = [QuestTracker.parse({ id: "beach", goals: [] })];
  const shore = sectorMap(5, 5);
  it("uses the current choice on the existing character without adding a resident", () => {
    const current = attempts[0]!.quest;
    expect(encounterProblem(current)).toBeUndefined();
    expect(postDialogue.parse(talk)).toEqual(talk);
    const opening = stageFieldVisit(shore, attempts, trackers, clear, [npc]);
    expect(opening?.map).toBe(shore);
    const invitation = fieldLetter(attempts[0]!, trackers[0]);
    expect(invitation?.story.post).toBe(opening?.story.post);
    expect(invitation?.story.selection).toEqual(opening?.story.selection);
    expect(opening?.story.meeting?.npc).toBe(npc);
    expect(opening?.story.label).toBe("Ask about the wreck");
    expect(opening?.story.letter.id).toBe("intro");
    const saved = QuestTracker.parse({
      id: "beach",
      goals: [{ id: "intro", done: true, selectedNextObjectiveId: "ask" }],
    });
    const resumed = stageFieldVisit(shore, attempts, [saved], clear, [npc]);
    expect(resumed?.story.letter.id).toBe("ask");
    expect(resumed?.story.selection).toEqual(opening?.story.selection);
    expect(resumed?.story.meeting?.npc).toBe(npc);
  });
  it("does not offer an optional meeting from a stale or unrelated map character", () => {
    for (const tweak of [
      { longitude: 4 },
      { sector: 2 },
      { npcCopy: 1 },
      { npcMember: 1 },
      { npcPlacementId: "elsewhere" },
      { isNpc: false },
      { npcInteractionType: "HOSTILE" as const },
    ]) {
      expect(
        stageFieldVisit(shore, attempts, trackers, clear, [{ ...npc, ...tweak }]),
      ).toBeUndefined();
    }
    expect(stageFieldVisit(shore, attempts, trackers, clear, [])).toBeUndefined();
    expect(
      stageFieldVisit(
        shore,
        attempts.map((a) => ({ ...a, completed: 1 })),
        trackers,
        clear,
        [npc],
      ),
    ).toBeUndefined();
    expect(
      stageFieldVisit(
        shore,
        attempts,
        [QuestTracker.parse({ id: "beach", failed: true })],
        clear,
        [npc],
      ),
    ).toBeUndefined();
  });
  it("accepts only optional solo event choices and valid coordinates", () => {
    const current = attempts[0]!.quest;
    for (const tweak of [
      { teamEnabled: true },
      { consecutiveObjectives: false },
      { questType: "starter" as const },
      { questType: "special" as const },
      { content: { ...current.content, objectives: [] } },
    ])
      expect(encounterProblem({ ...current, ...tweak })).toContain("solo");
    expect(postDialogue.safeParse({ topics: [] }).success).toBe(false);
    expect(
      postDialogue.safeParse({ ...talk, meeting: { ...talk.meeting, longitude: -1 } })
        .success,
    ).toBe(false);
  });
});

describe("private readers for item-started quests and events", () => {
  const visit = {
    topics: [],
    meeting: {
      label: "Visit the watch",
      sector: 1,
      longitude: 2,
      latitude: 2,
      reader: { side: 1, resident, prop: "ledgerPacket" as const },
    },
  };
  const intro = trackerQuest(
    "chart",
    [
      question("terms", "sail"),
      question("sail", "claim"),
      { id: "claim", task: "win_quest" },
    ],
    "special",
    { consecutiveObjectives: true, content: { postDialogue: visit } },
  );
  const attempts = trackerUser([intro]).userQuests;
  const trackers = [QuestTracker.parse({ id: "chart", goals: [] })];
  const shore = sectorMap(5, 5);
  it("accepts main and additional speakers up to the last authored map tile", () => {
    const size = SECTOR_MAP_MAX_DIMENSION;
    const edge = { ...visit.meeting, longitude: size - 1, latitude: size - 1 };
    const speaker = { ...edge, sector: 2, objectives: ["sail"] };
    const meeting = { ...edge, speakers: [speaker] };
    const scene = postDialogue.parse({ ...visit, meeting });
    const content = { ...intro.content, postDialogue: scene };
    const history = trackerUser([{ ...intro, content }]).userQuests;
    const map = sectorMap(size, size);
    expect(stageFieldVisit(map, history, trackers, clear)?.story.reader).toMatchObject({
      x: size - 1,
      y: size - 1,
    });
    expect(stageFieldVisit(shore, history, trackers, clear)).toBeUndefined();
    for (const invalid of [
      { ...meeting, longitude: size },
      { ...meeting, speakers: [{ ...speaker, latitude: size }] },
    ]) {
      expect(
        postDialogue.safeParse({ ...visit, meeting: invalid }).success,
      ).toBeFalse();
    }
  });

  it("renders private speakers with their fitted outfit or authored clothing", () => {
    const scene = (npcPortrait?: string) => ({
      ...visit,
      meeting: {
        ...visit.meeting,
        reader: {
          ...visit.meeting.reader,
          resident: { ...resident, npcPortrait },
        },
      },
    });
    const actor = (npcPortrait?: string) => {
      const content = {
        ...intro.content,
        postDialogue: postDialogue.parse(scene(npcPortrait)),
      };
      const history = trackerUser([{ ...intro, content }]).userQuests;
      const staged = stageFieldVisit(shore, history, trackers, clear)!;
      return villageCast(staged.map).actors[0]!;
    };
    const portrait = "https://ui0arpl8sm.ufs.sh/f/courier.png";
    const fallback = actor(portrait);
    expect(fallback.avatar).toBeNull();
    expect(fallback.spriteAppearance).toBeDefined();
    expect(fallback.npcInteractionType).toBe("FRIENDLY");
    const fitted = actor(
      "https://ui0arpl8sm.ufs.sh/f/061acfd1-d3c6-4cf7-b055-46483e03b4c4-9b12xj.png",
    );
    expect(fitted.avatar).toBeNull();
    expect(fitted.spriteAppearance?.layers).toContainEqual({
      slot: "HEAD",
      profile: "hood",
      color: "black",
    });
    const weaver = actor(
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-BLWL6UByLFSTdgPzJItLJ-main-2418a49c2bcc.webp",
    );
    expect(weaver.spriteAppearance?.layers[0]?.profile).toBe("mutated-spider");
  });
  it.each(["hunting", "gathering", "pvp"] as const)(
    "offers a private reader for an authored %s route only during its season",
    (questType) => {
      const history = trackerUser([{ ...intro, questType }]).userQuests;
      const current = history[0]!.quest;
      expect(encounterProblem(current)).toBeUndefined();
      expect(stageFieldVisit(shore, history, trackers, clear)?.story.letter.id).toBe(
        "terms",
      );
      for (const change of [
        { teamEnabled: true },
        { consecutiveObjectives: false },
        {
          content: {
            ...current.content,
            objectives: [{ id: "catch", task: "collect_item" }],
          },
        },
      ]) {
        expect(encounterProblem({ ...current, ...change })).toContain(
          "map conversation",
        );
      }
      for (const change of [
        { hidden: true },
        { endsAt: "2001-01-01" },
        { content: { ...current.content, postDialogue: undefined } },
      ]) {
        const other = history.map((row) => ({
          ...row,
          quest: { ...current, ...change },
        }));
        expect(stageFieldVisit(shore, other, trackers, clear)).toBeUndefined();
      }
    },
  );
  it("reserves the opening for a roaming giver and never doubles that actor at a later private stop", () => {
    const portrait = "https://example.com/guide.png";
    const story = trackerQuest(
      "chart",
      [
        { ...question("terms", "sail"), liveSpeaker: true },
        question("sail", "claim"),
        { id: "claim", task: "win_quest" },
      ],
      "overworld",
      {
        consecutiveObjectives: true,
        content: {
          postDialogue: {
            ...visit,
            meeting: {
              ...visit.meeting,
              reader: {
                ...visit.meeting.reader,
                resident: { ...resident, npcPortrait: portrait },
              },
            },
          },
        },
      },
    );
    const history = trackerUser([story]).userQuests;
    const def = history[0]!.quest;
    expect(encounterProblem(def)).toBeUndefined();
    expect(encounterProblem({ ...def, teamEnabled: true })).toContain("solo");
    expect(dialogueMeeting(def, "terms")).toBeUndefined();
    expect(stageFieldVisit(shore, history, trackers, clear)).toBeUndefined();
    const saved = [
      QuestTracker.parse({
        id: "chart",
        goals: [{ id: "terms", done: true, selectedNextObjectiveId: "sail" }],
      }),
    ];
    expect(stageFieldVisit(shore, history, saved, clear)?.story.letter.id).toBe("sail");
    const npc = {
      isNpc: true,
      avatar: portrait,
      sector: shore.sector,
      longitude: 0,
      latitude: 0,
    } as ReturnType<typeof placementToSectorUser>;
    expect(stageFieldVisit(shore, history, saved, clear, [npc])).toBeUndefined();
    const giver = {
      ...npc,
      npcPlacementId: "guide",
      npcInteractionType: "FRIENDLY" as const,
      npcWander: { seed: "route", anchor: { x: 0, y: 0 }, radius: 4, wildOnly: false },
    };
    const stop = stageFieldVisit(shore, history, saved, clear, [giver]);
    expect(stop?.map).toBe(shore);
    expect(stop?.story.meeting?.npc).toBe(giver);
    expect(stop?.story.reader).toMatchObject({ x: 2, y: 2 });
    const moved = stageFieldVisit(shore, history, saved, clear, [
      { ...giver, sector: 2 },
    ]);
    expect(moved?.map.anchors.at(-1)).toEqual(stop?.story.reader);
    expect(moved?.story.selection).toEqual(stop?.story.selection);
    expect(moved?.story.meeting).toBeUndefined();
    for (const roster of [
      [giver, { ...giver, npcPlacementId: "lookalike" }],
      [{ ...giver, npcInteractionType: "HOSTILE" as const }],
      [{ ...giver, npcCopy: 1 }],
      [{ ...giver, npcMember: 1 }],
      [{ ...giver, npcWander: undefined }],
    ])
      expect(stageFieldVisit(shore, history, saved, clear, roster)).toBeUndefined();
    const other = structuredClone(history);
    other[0]!.quest.questType = "special";
    expect(
      stageFieldVisit(shore, other, saved, clear, [giver])?.story.meeting,
    ).toBeUndefined();
    expect(
      stageFieldVisit(shore, other, saved, clear, [giver])?.map.anchors.at(-1),
    ).toEqual(stop?.story.reader);
    expect(
      stageFieldVisit(shore, history, saved, clear, [{ ...npc, avatar: null }])?.story
        .letter.id,
    ).toBe("sail");
  });
  it("offers the selected event reader’s fight without treating a loss as a victory", () => {
    const battle = {
      id: "watch",
      task: "defeat_opponents",
      description: "Protect the watch.",
      completionOutcome: "Win",
      nextObjectiveId: "end",
      failObjectiveId: "loss",
    };
    const story = trackerQuest(
      "chart",
      [
        question("orders", "watch"),
        battle,
        { id: "loss", task: "fail_quest" },
        { id: "end", task: "win_quest" },
      ],
      "event",
      { consecutiveObjectives: true, content: { postDialogue: visit } },
    );
    const history = trackerUser([story]).userQuests;
    const source = stageFieldVisit(shore, history, trackers, clear)!.story;
    const order = { id: "orders", done: true, selectedNextObjectiveId: "watch" };
    const saved = [QuestTracker.parse({ id: "chart", goals: [order] })];
    expect(fieldVisitUpdate(source, history, saved)?.message).toBe(battle.description);
    const lost = [
      QuestTracker.parse({
        id: "chart",
        goals: [order, { id: "watch", done: true, selectedNextObjectiveId: "loss" }],
      }),
    ];
    expect(fieldVisitUpdate(source, history, lost)).toBeUndefined();
    battle.completionOutcome = "Lose";
    expect(fieldVisitUpdate(source, history, saved)).toBeUndefined();
  });

  it("offers a new overworld route only from the reader who sent the player", () => {
    const speaker = { ...visit.meeting, objectives: ["depart"] };
    const scene = { ...visit, meeting: { ...visit.meeting, speakers: [speaker] } };
    const story = trackerQuest(
      "chart",
      [
        question("terms", "depart"),
        question("depart", "walk"),
        {
          id: "walk",
          task: "move_to_location",
          description: "Follow the cook through the gate.",
          nextObjectiveId: "end",
        },
        { id: "end", task: "win_quest" },
      ],
      "overworld",
      { consecutiveObjectives: true, content: { postDialogue: scene } },
    );
    const history = trackerUser([story]).userQuests;
    const arrived = { id: "terms", done: true, selectedNextObjectiveId: "depart" };
    const tracker = QuestTracker.parse({ id: "chart", goals: [arrived] });
    const first = stageFieldVisit(shore, history, trackers, clear)!.story;
    const second = stageFieldVisit(shore, history, [tracker], clear)!.story;
    const saved = [
      QuestTracker.parse({
        id: "chart",
        goals: [arrived, { id: "depart", done: true, selectedNextObjectiveId: "walk" }],
      }),
    ];
    expect(fieldVisitUpdate(second, history, saved)).toMatchObject({
      questId: "chart",
      message: "Follow the cook through the gate.",
      label: "Show route",
    });
    const event = structuredClone(history);
    event[0]!.quest.questType = "event";
    expect(fieldVisitUpdate(second, event, saved)?.message).toBe(
      "Follow the cook through the gate.",
    );
    expect(fieldVisitUpdate(first, event, saved)).toBeUndefined();
    expect(fieldVisitUpdate(first, history, saved)).toBeUndefined();
    expect(
      fieldVisitUpdate({ ...second, returnToCard: true }, history, saved),
    ).toBeUndefined();
    expect(
      fieldVisitUpdate(second, [{ ...history[0]!, id: "retry" }], saved),
    ).toBeUndefined();
    expect(
      fieldVisitUpdate(second, history, [{ ...saved[0]!, failed: true }]),
    ).toBeUndefined();
    const def = history[0]!.quest;
    const objectives = def.content.objectives.map((o) =>
      o.id === "depart" ? { ...o, reward_money: 30 } : o,
    );
    const pending = { ...def, content: { ...def.content, objectives } };
    expect(
      fieldVisitUpdate(second, [{ ...history[0]!, quest: pending }], saved),
    ).toBeUndefined();
  });

  it("hands a saved story choice to a new speaker and closes the old shot", () => {
    const speaker = {
      ...visit.meeting,
      sector: 2,
      label: "Meet the custodian",
      reader: { side: 1, resident: { ...resident, name: "Custodian" } },
      objectives: ["sail"],
    };
    const scene = { ...visit, meeting: { ...visit.meeting, speakers: [speaker] } };
    const story = {
      ...attempts[0]!.quest,
      questType: "story" as const,
      content: { ...attempts[0]!.quest.content, postDialogue: scene },
    };
    const history = [{ ...attempts[0]!, quest: story }];
    expect(postDialogue.parse(scene)).toEqual(scene);
    expect(encounterProblem(story)).toBeUndefined();
    const first = stageFieldVisit(shore, history, trackers, clear)!.story;
    const saved = [
      QuestTracker.parse({
        id: "chart",
        goals: [{ id: "terms", done: true, selectedNextObjectiveId: "sail" }],
      }),
    ];
    expect(first.reader?.key).toBe("field:chart");
    expect(stageFieldVisit(shore, history, saved, clear)).toBeUndefined();
    const second = stageFieldVisit(
      { ...shore, sector: 2 },
      history,
      saved,
      clear,
    )!.story;
    expect(second.reader?.post.resident.name).toBe("Custodian");
    expect(second.post).toBe(`field:${dialogueMeeting(story, "sail")?.readerQuestId}`);
    expect(second.post).not.toBe(first.post);
    expect(fieldVisitUpdate(first, history, saved)?.message).toBe(speaker.label);
    expect(fieldVisitUpdate(second, history, saved)).toBeUndefined();
    const unsettled = {
      ...story,
      content: {
        ...story.content,
        objectives: story.content.objectives.map((o) =>
          o.id === "terms" ? { ...o, reward_money: 30 } : o,
        ),
      },
    };
    const pending = [{ ...attempts[0]!, quest: unsettled }];
    expect(fieldVisitUpdate(first, pending, saved)).toBeUndefined();
    expect(
      stageFieldVisit({ ...shore, sector: 2 }, pending, saved, clear),
    ).toBeUndefined();
    for (const ids of [["terms", "sail"], ["sail", "sail"], ["claim"], ["deleted"]]) {
      const meeting = { ...scene.meeting, speakers: [{ ...speaker, objectives: ids }] };
      expect(
        encounterProblem({
          ...story,
          content: { ...story.content, postDialogue: { ...visit, meeting } },
        }),
      ).toContain("choice");
    }
  });

  it("keeps a reader at the same post between choices without changing the saved map", () => {
    expect(postDialogue.parse(visit)).toEqual(visit);
    expect(encounterProblem(attempts[0]!.quest)).toBeUndefined();
    const first = stageFieldVisit(shore, attempts, trackers, clear);
    expect(first?.story.reader?.key).toBe("field:chart");
    expect(first?.story.letter.id).toBe("terms");
    const saved = QuestTracker.parse({
      id: "chart",
      goals: [{ id: "terms", done: true, selectedNextObjectiveId: "sail" }],
    });
    const second = stageFieldVisit(shore, attempts, [saved], clear);
    expect(second?.story.reader).toEqual(first?.story.reader);
    expect(second?.story.letter.id).toBe("sail");
    expect(shore.anchors).toHaveLength(1);
    expect(villageCast(second!.map).actors).toMatchObject([
      { username: resident.name, longitude: 2, latitude: 1 },
    ]);
  });
  it("leaves a blocked, occupied or absent route to the Logbook", () => {
    expect(stageFieldVisit(shore, [], trackers, clear)).toBeUndefined();
    expect(
      stageFieldVisit({ ...shore, sector: 2 }, attempts, trackers, clear),
    ).toBeUndefined();
    expect(stageFieldVisit(shore, attempts, trackers, () => true)).toBeUndefined();
    expect(
      stageFieldVisit(shore, attempts, trackers, clear, [
        { longitude: 2, latitude: 1 } as ReturnType<typeof placementToSectorUser>,
      ]),
    ).toBeUndefined();
    expect(
      stageFieldVisit(
        { ...shore, anchors: [{ key: "other", x: 2, y: 1 }] },
        attempts,
        trackers,
        clear,
      ),
    ).toBeUndefined();
    expect(
      postDialogue.safeParse({
        ...visit,
        meeting: { ...visit.meeting, placementId: "duplicate" },
      }).success,
    ).toBe(false);
    const event = { ...attempts[0]!.quest, questType: "event" as const };
    expect(encounterProblem(event)).toBeUndefined();
    expect(encounterProblem({ ...event, teamEnabled: true })).toContain("solo");
    expect(encounterProblem({ ...event, consecutiveObjectives: false })).toContain(
      "solo",
    );
    expect(encounterProblem({ ...event, questType: "starter" })).toContain("solo");
  });
});

it("continues a roaming giver’s accepted answer in the journal when no meeting takes over", () => {
  const first = { ...question("open", "harbour"), liveSpeaker: true };
  const page = question("harbour", "end");
  const ready = QuestTracker.parse({
    id: "sea",
    goals: [
      { id: "open", done: true, collected: true, selectedNextObjectiveId: "harbour" },
    ],
  });
  const entries = (step: object, opener = first) =>
    trackerUser([
      trackerQuest(
        "sea",
        [opener, step, { id: "end", task: "win_quest" }],
        "overworld",
        { consecutiveObjectives: true },
      ),
    ]).userQuests;
  const read = (step: object) => giverPage("sea", "harbour", entries(step), [ready]);
  expect(read(page)).toBe(true);
  expect(read({ ...page, overworldPlacementId: "other" })).toBeFalsy();
  expect(
    read({ id: "harbour", task: "move_to_location", nextObjectiveId: "end" }),
  ).toBeFalsy();
  expect(giverPage("sea", "end", entries(page), [ready])).toBeFalsy();
  expect(giverPage("sea", "harbour", entries(page), [])).toBeFalsy();
  expect(
    giverPage("sea", "harbour", entries(page), [{ ...ready, failed: true }]),
  ).toBeFalsy();
  expect(
    giverPage("sea", "harbour", entries(page, { ...first, liveSpeaker: false }), [
      ready,
    ]),
  ).toBeFalsy();
});
