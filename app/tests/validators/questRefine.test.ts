import { describe, expect, it } from "bun:test";
import {
  getObjectiveSchema,
  QuestValidator,
  RaidObjective,
} from "@/validators/objectives";

const objective = (id: string) =>
  getObjectiveSchema("pvp_kills").parse({ id, task: "pvp_kills" });

const quest = (patch: object) => ({
  name: "Quest",
  description: "Quest description",
  successDescription: "Quest done",
  hidden: false,
  consecutiveObjectives: false,
  endsAt: null,
  startsAt: null,
  tierLevel: null,
  ...patch,
});

const messages = (input: object) =>
  QuestValidator.safeParse(input).error?.issues.map((issue) => issue.message) ?? [];

describe("objective walking routes", () => {
  const route = { label: "Follow the convoy." };
  const meeting = { longitude: 3, latitude: 0, label: "Meet the guide." };
  const destination = { longitude: 6, latitude: 4 };
  const escort = {
    name: "Guide",
    gender: "Female",
    clothing: { top: "blue", trousers: "gray", footwear: "brown" },
  };
  const mission = (patch: object) =>
    quest({
      questType: "story",
      content: {
        objectives: [
          { id: "travel", task: "move_to_location", journey: route, ...patch },
        ],
        reward: {},
      },
    });

  it("allows a solo marker and a local meeting point with a leader", () => {
    expect(messages(mission({}))).toEqual([]);
    expect(
      messages(
        mission({
          journey: {
            ...route,
            via: meeting,
            companions: [{ ...escort, lead: true, cart: true }],
          },
        }),
      ),
    ).toEqual([]);
  });

  it.each([
    { sector: 2, longitude: 2, latitude: 2 },
    { longitude: 0, latitude: 4 },
  ])("rejects a meeting skipped by the fixed marker at sector 1 (0, 4): %p", (via) => {
    const result = QuestValidator.safeParse(
      mission({
        sector: 1,
        longitude: 0,
        latitude: 4,
        journey: { ...route, via: { ...meeting, ...via, action: "Meet the scouts" } },
      }),
    );
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "content.objectives.0.journey.via",
    ]);
  });

  const reader = {
    ...meeting,
    sector: 1,
    reader: {
      side: 0,
      resident: { ...escort, role: "Scout", attributes: [], greeting: "Welcome." },
    },
  };
  const speaker = { ...reader, ...destination, sector: 2, objectives: ["report"] };
  const question = (id: string, nextObjectiveId: string, via: object) => ({
    id,
    task: "dialog",
    journey: { ...route, via: { ...meeting, ...via, action: "Meet the scouts" } },
    nextObjectiveId: [{ text: "Continue", nextObjectiveId }],
  });
  const conversation = (start: object, report: object, stop: object) =>
    quest({
      questType: "story",
      consecutiveObjectives: true,
      content: {
        postDialogue: { meeting: stop, topics: [] },
        objectives: [start, report, { id: "win", task: "win_quest" }],
        reward: {},
      },
    });

  it("checks each meeting point against its own dialogue reader", () => {
    const stop = { ...reader, speakers: [speaker] };
    const result = QuestValidator.safeParse(
      conversation(
        question("start", "report", { ...destination, sector: 2 }),
        question("report", "win", destination),
        stop,
      ),
    );
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "content.objectives.0.journey.via",
      "content.objectives.1.journey.via",
    ]);
    expect(
      messages(
        conversation(
          question("start", "report", { ...destination, sector: 1 }),
          question("report", "win", { sector: 2 }),
          stop,
        ),
      ),
    ).toEqual([]);
  });

  it("ignores the private reader for a live NPC and the saved tile of a public speaker", () => {
    const start = question("start", "report", meeting);
    const report = question("report", "win", destination);
    expect(
      messages(
        conversation(
          { ...start, liveSpeaker: true, overworldPlacementId: "scout" },
          report,
          reader,
        ),
      ),
    ).toEqual([]);
    expect(
      messages({
        ...conversation(start, report, { ...meeting, sector: 1, placementId: "guide" }),
        questType: "event",
      }),
    ).toEqual([]);
  });

  it("uses explicit stops and ignores placeholders for rolled or moving targets", () => {
    const journey = { ...route, via: { ...meeting, sector: 1 } };
    const marker = {
      journey,
      sector: 2,
      longitude: meeting.longitude,
      latitude: meeting.latitude,
    };
    expect(
      messages(
        mission({ ...marker, sectorType: "user_village", locationType: "random" }),
      ),
    ).toEqual([]);
    expect(messages(mission({ ...marker, overworldPlacementId: "guide" }))).toEqual([]);
    expect(
      messages(
        mission({
          task: "minutes_passed",
          journey: {
            ...journey,
            destination: { longitude: meeting.longitude, latitude: meeting.latitude },
          },
        }),
      ),
    ).toContain("Choose a meeting point on a different tile from the destination.");
  });

  it("trims meeting actions and accepts the full forty-character label", () => {
    for (const action of ["A", "Play the supper flute", "a".repeat(40)]) {
      const { content } = QuestValidator.parse(
        mission({ journey: { ...route, via: { ...meeting, action: ` ${action} ` } } }),
      );
      expect(content.objectives[0]?.journey?.via?.action).toBe(action);
    }
  });

  it.each(["", "   ", "a".repeat(41)])(
    "rejects an invalid meeting action %p",
    (action) => {
      const result = QuestValidator.safeParse(
        mission({ journey: { ...route, via: { ...meeting, action } } }),
      );
      expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([
        "content.objectives.0.journey.via.action",
      ]);
    },
  );

  it.each(["dialog", "minutes_passed"])(
    "requires a destination only when guiding an unbound %s",
    (task) => {
      expect(messages(mission({ task, journey: undefined }))).toEqual([]);
      expect(messages(mission({ task }))).toContain(
        "Set a destination for this walking route.",
      );
      expect(messages(mission({ task, journey: { ...route, destination } }))).toEqual(
        [],
      );
    },
  );

  it.each([
    { task: "move_to_location" },
    { task: "collect_item" },
    { task: "defeat_opponents", opponentAIs: [{ ids: ["opponent"] }] },
    { task: "dialog", overworldPlacementId: "speaker" },
  ])("keeps an existing destination authoritative for %p", (patch) => {
    expect(messages(mission(patch))).toEqual([]);
    const result = QuestValidator.safeParse(
      mission({ ...patch, journey: { ...route, destination } }),
    );
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "content.objectives.0.journey.destination",
    ]);
  });

  it.each([
    { task: "pvp_kills" },
    { hideLocation: true },
    {
      task: "defeat_opponents",
      battleResultOnly: true,
      opponentAIs: [{ ids: ["opponent"] }],
    },
  ])("rejects a route on an objective without a visible marker %p", (patch) => {
    const result = QuestValidator.safeParse(mission(patch));
    expect(
      result.error?.issues.some(
        (issue) => issue.path.join(".") === "content.objectives.0.journey",
      ),
    ).toBe(true);
  });

  it.each([
    { companions: [escort, escort] },
    {
      companions: [
        { ...escort, lead: true },
        { ...escort, name: "Scout", lead: true },
      ],
    },
    { companions: [{ ...escort, cart: true }] },
    {
      via: { sector: 1, longitude: 10, latitude: 11, label: "Meet here." },
      destination: { sector: 2, longitude: 6, latitude: 4 },
    },
  ])("rejects incompatible companions and meeting points %p", (patch) => {
    expect(
      QuestValidator.safeParse(mission({ journey: { ...route, ...patch } })).success,
    ).toBe(false);
  });
});

describe("daily quest objectives", () => {
  const COUNT_MESSAGE = "Daily quests must have between 3 and 7 objectives";
  const daily = (count: number, questType = "daily") =>
    quest({
      questType,
      content: {
        objectives: Array.from({ length: count }, (_, index) =>
          objective(`objective-${index}`),
        ),
        reward: {},
      },
    });

  it("allows three to seven", () => {
    expect(messages(daily(3))).not.toContain(COUNT_MESSAGE);
    expect(messages(daily(7))).not.toContain(COUNT_MESSAGE);
  });

  it("rejects other counts", () => {
    expect(messages(daily(2))).toContain(COUNT_MESSAGE);
    expect(messages(daily(8))).toContain(COUNT_MESSAGE);
  });

  it("leaves other quest types alone", () => {
    expect(messages(daily(2, "story"))).not.toContain(COUNT_MESSAGE);
  });
});

describe("raid boss health", () => {
  const CURRENT_MISSING = "Raid quests require current boss health";
  const CURRENT_TOO_HIGH = "Raid boss current health cannot exceed max health";
  const raid = (health: object) =>
    quest({
      questType: "raid",
      content: {
        objectives: [
          RaidObjective.parse({
            id: "boss",
            task: "open_raid",
            sector: 42,
            opponentAIs: [{ ids: ["boss"], number: 1 }],
          }),
        ],
        reward: {},
      },
      ...health,
    });

  it("accepts current health up to the maximum, including zero", () => {
    for (const current of [0, 100]) {
      const found = messages(
        raid({ raidBossMaxHealth: 100, raidBossCurrentHealth: current }),
      );
      expect(found).not.toContain(CURRENT_TOO_HIGH);
      expect(found).not.toContain(CURRENT_MISSING);
    }
  });

  it("rejects current health above the maximum", () => {
    expect(
      messages(raid({ raidBossMaxHealth: 100, raidBossCurrentHealth: 101 })),
    ).toContain(CURRENT_TOO_HIGH);
  });

  it("does not compare health while either side is missing", () => {
    for (const health of [
      { raidBossMaxHealth: 100 },
      { raidBossMaxHealth: 100, raidBossCurrentHealth: null },
      { raidBossCurrentHealth: 100 },
      { raidBossMaxHealth: null, raidBossCurrentHealth: 100 },
    ]) {
      expect(messages(raid(health))).not.toContain(CURRENT_TOO_HIGH);
    }
    expect(messages(raid({ raidBossMaxHealth: 100 }))).toContain(CURRENT_MISSING);
  });
});
