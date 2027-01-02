import { describe, expect, it } from "bun:test";
import { CREATOR_USERNAME } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import {
  isAloneOnTile,
  type TravelActorsSnapshot,
  travelActionAvailability,
  travelActorPlacements,
} from "@/libs/rendering/travelPlacements";
import type { SectorUser } from "@/libs/sector-map/world-types";
import type { UserWithRelations } from "@/routers/profile";
import { DefeatOpponents } from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";

const tiles = new Map<string, object>();
const getTile = ({ col, row }: { col: number; row: number }) => {
  const key = `${col},${row}`;
  if (!tiles.has(key))
    tiles.set(key, {
      col,
      row,
      x: col * 20,
      y: row * 10,
      width: 20,
      height: 10,
      center: { x: -col * 20, y: -row * 10 },
    });
  return tiles.get(key);
};
const grid = {
  getHex: getTile,
  pointToHex: ({ x, y }: { x: number; y: number }) =>
    getTile({ col: Math.round(x / 20), row: Math.round(y / 10) }),
} as never;
const player = (patch: Partial<SectorUser> = {}): SectorUser =>
  ({
    userId: "other",
    status: "AWAKE",
    rank: "JONIN",
    allianceStatus: "NEUTRAL",
    longitude: 5,
    latitude: 5,
    experience: 0,
    avatar: "avatar.webp",
    avatarLight: "light.webp",
    ...patch,
  }) as SectorUser;
const viewer = {
  userId: "self",
  sector: 724,
  userQuests: [],
  questData: [],
  rank: "JONIN",
} as unknown as NonNullable<UserWithRelations>;
const recipes = (users: SectorUser[], patch: Partial<TravelActorsSnapshot> = {}) =>
  travelActorPlacements({
    grid,
    users,
    viewer,
    sector: 724,
    bracketFilter: null,
    showUsers: true,
    unmarkedObjectiveIds: new Set(),
    ...patch,
  }).actors;

describe("travel actor snapshots", () => {
  it("leaves a journey handoff on the guard without marking the saved fight tile", () => {
    const guard = player({ isNpc: true, npcPlacementId: "guard", sector: 724 });
    const objective = DefeatOpponents.parse({
      id: "fight",
      task: "defeat_opponents",
      journey: { label: "Find the guard" },
      overworldPlacementId: "guard",
      opponentAIs: [{ ids: ["guard"], number: 1, quantity: 1 }],
      image: "guard.webp",
    });
    const goal = { id: "fight", done: false, sector: 724, longitude: 1, latitude: 2 };
    const viewer = trackerUser(
      [trackerQuest("patrol", [objective])],
      [{ id: "patrol", goals: [goal] }],
      { sector: 724, longitude: 5, latitude: 5, tutorialOn: false },
    );
    expect(recipes([guard], { viewer }).map((actor) => actor.key)).toEqual([
      "npc:guard:0:0",
    ]);
    objective.overworldPlacementId = undefined;
    expect(
      recipes([guard], { viewer }).find((actor) => actor.objective)?.tile,
    ).toMatchObject({
      col: 1,
      row: 2,
    });
  });
  it("shows duty copies across brackets with profile information but no combat or healing actions", () => {
    const protector = player({
      userId: "duty:owner",
      isVillageDuty: true,
      villageDutyUserId: "owner",
      rank: "CHUNIN",
      experience: 0,
    });
    const result = recipes([protector], { bracketFilter: [8] });
    expect(result).toHaveLength(1);
    expect(travelActionAvailability(viewer, protector, true, [])).toEqual({
      attack: false,
      heal: false,
      info: true,
    });
    expect(isAloneOnTile([protector, player()], player(), "self")).toBe(true);
  });
  it.each([
    { brackets: null },
    { brackets: [2] },
    { brackets: [1, 2] },
    { brackets: [] },
  ] as { brackets: number[] | null }[])(
    "keeps the own marker at bracket %s while filtering other players",
    ({ brackets: bracketFilter }) => {
      const result = recipes(
        [
          player({ userId: "self" }),
          player(),
          player({ userId: "matching", longitude: 6, experience: 600_000 }),
        ],
        { bracketFilter },
      );
      expect(result.some((recipe) => recipe.key === "user:self")).toBe(true);
      expect(result.some((recipe) => recipe.key === "user:other")).toBe(
        bracketFilter === null || bracketFilter.includes(1),
      );
      expect(result.some((recipe) => recipe.key === "user:matching")).toBe(
        bracketFilter === null || bracketFilter.includes(2),
      );
    },
  );
  it("keeps only the own marker when active users are hidden", () => {
    expect(
      recipes([player(), player({ userId: "self" })], { showUsers: false }).map(
        (recipe) => recipe.key,
      ),
    ).toEqual(["user:self"]);
  });
  it.each(["FRIENDLY", "HOSTILE"] as const)(
    "keeps independent placement identities for %s NPCs",
    (npcInteractionType) => {
      const result = recipes(
        [
          player({
            isNpc: true,
            npcPlacementId: "one",
            npcInteractionType,
            spriteAppearance: resolveSpriteAppearance({}),
            npcScale: 0.75,
          }),
          player({ isNpc: true, npcPlacementId: "two", npcInteractionType }),
        ],
        { bracketFilter: [8] },
      );
      expect(result.map((recipe) => recipe.key)).toEqual([
        "npc:one:0:0",
        "npc:two:0:0",
      ]);
    },
  );
  it("keeps roaming members on their anchors and follows the Wildlife setting", () => {
    const deer = (member: number) =>
      player({
        userId: "deer",
        isNpc: true,
        npcPlacementId: "herd",
        npcCopy: 2,
        npcMember: member,
        npcInteractionType: "AMBIENT",
        npcScale: 0.5,
        npcWander: {
          seed: "herd:0:2",
          anchor: { x: 5, y: 5 },
          radius: 5,
          wildOnly: true,
        },
      });
    const result = recipes([deer(0), deer(1), deer(2)]);
    expect(result.map((recipe) => recipe.key)).toEqual([
      "npc:herd:2:0",
      "npc:herd:2:1",
      "npc:herd:2:2",
    ]);
    expect(
      result.every((recipe) => recipe.offset.x === 0 && recipe.offset.y === 0),
    ).toBe(true);
    expect(
      recipes([deer(0), player()], { showAmbient: false }).map((recipe) => recipe.key),
    ).toEqual(["user:other"]);
  });
  it("keeps a story scene's figures on the map whatever its filters hide", () => {
    const story = player({
      isNpc: true,
      isStoryActor: true,
      npcInteractionType: "AMBIENT",
      npcPlacementId: "story-double",
      npcWalk: { tiles: [{ x: 5, y: 5 }], startAt: 0, stepMs: 1 },
    });
    const shown = recipes([story, player()], {
      showUsers: false,
      showAmbient: false,
      bracketFilter: [],
    });
    expect(shown.map((recipe) => recipe.key)).toEqual(["npc:story-double:0:0"]);
  });
  it("places one pin per battle whether one or both fighters are visible", () => {
    const fighter = player({ status: "BATTLE", battleId: "fight" });
    const foe = player({ userId: "foe", status: "BATTLE", battleId: "fight" });
    for (const users of [[fighter], [fighter, foe]]) {
      const pins = recipes(users).filter((entry) => !entry.user);
      expect(pins).toHaveLength(1);
      expect(pins[0]).toMatchObject({ key: "battle:fight", battleId: "fight" });
    }
  });
  it("only stages visible pairs, with stable sides across presence refreshes", () => {
    const first = player({ userId: "a", status: "BATTLE", battleId: "fight" });
    const second = { ...first, userId: "b" };
    const pair = recipes([first, second]);
    expect(recipes([second, first])).toEqual(pair);
    expect(pair.map((p) => p.duelSide)).toEqual([undefined, -1, 1]);
    expect(recipes([first])).toHaveLength(1);
    expect(recipes([first, second, { ...first, userId: "c" }])).toHaveLength(1);
    expect(recipes([first, second], { showUsers: false })).toEqual([]);
  });
  it("suppresses the viewer's fight and keeps other fights out of close-ups", () => {
    const other = player({ status: "BATTLE", battleId: "fight" });
    expect(recipes([{ ...other, userId: viewer.userId }])).toEqual([]);
    expect(recipes([other], { viewer: { ...viewer, battleId: "fight" } })).toEqual([]);
    expect(
      recipes([other], { speaker: { key: "npc:host", since: 0, silent: false } }),
    ).toEqual([]);
    expect(recipes([other], { hideBattleMarkers: true })).toEqual([]);
  });
  it("keeps the creator's tile clear of battle pins so challengers can always reach them", () => {
    const creator = player({
      userId: "creator",
      username: CREATOR_USERNAME,
      rank: "STUDENT",
    });
    const challenger = player({
      userId: "challenger",
      status: "BATTLE",
      battleId: "trial",
    });
    const result = recipes([creator, challenger]);
    expect(result.map((recipe) => recipe.key)).toEqual(["user:creator"]);
  });
  it("refreshes the viewer's complete outfit from the profile while leaving masked and other actors authoritative", () => {
    const before = resolveSpriteAppearance({ gender: "Male" });
    const current = {
      ...viewer,
      gender: "Female",
      attributes: [{ attribute: "Ponytail" }],
      spriteWardrobe: {
        clothing: { top: "green", trousers: "blue", footwear: "brown" },
        accessories: { eyeWrap: false, glasses: false, piercing: false },
      },
      items: [
        {
          id: "knife",
          equipped: "HAND_2",
          quantity: 1,
          item: {
            id: "blade",
            slot: "HAND",
            characterProfile: "dagger",
            characterColor: "silver",
          },
        },
      ],
    } as unknown as NonNullable<UserWithRelations>;
    const [self] = recipes([player({ userId: "self", spriteAppearance: before })], {
      viewer: current,
    });
    expect(self?.user?.spriteAppearance).toEqual(resolveSpriteAppearance(current));
    expect(self?.user?.spriteAppearance?.body).toBe("female");
    for (const actor of [
      player({ userId: "self", isMasked: true, spriteAppearance: before }),
      player({ spriteAppearance: before }),
    ]) {
      expect(recipes([actor], { viewer: current })[0]?.user?.spriteAppearance).toBe(
        before,
      );
    }
  });
  it("still pins a battle beside an ordinary player, and once the creator has left the tile", () => {
    const challenger = player({
      userId: "challenger",
      status: "BATTLE",
      battleId: "fight",
    });
    expect(
      recipes([player(), challenger]).some((recipe) => recipe.battleId === "fight"),
    ).toBe(true);
    const fighting = player({
      userId: "creator",
      username: CREATOR_USERNAME,
      status: "BATTLE",
      battleId: "own",
    });
    expect(recipes([fighting, challenger]).map((recipe) => recipe.battleId)).toEqual([
      "fight",
      "own",
    ]);
  });
  it("counts only awake players, not fighters or NPCs, when judging a tile alone", () => {
    const target = player();
    expect(
      isAloneOnTile(
        [
          target,
          player({ userId: "fighter", status: "BATTLE" }),
          player({ userId: "npc", isNpc: true }),
          player({ userId: "self" }),
        ],
        target,
        "self",
      ),
    ).toBe(true);
    expect(isAloneOnTile([target, player({ userId: "two" })], target, "self")).toBe(
      false,
    );
  });
  it("represents a crowd with its individual players and NPC placements", () => {
    const result = recipes([
      player(),
      player({ userId: "two" }),
      player({ userId: "self" }),
      player({ isNpc: true, npcPlacementId: "guide" }),
    ]);
    expect(result).toHaveLength(4);
    expect(result.filter((recipe) => recipe.user).map((recipe) => recipe.key)).toEqual([
      "user:other",
      "user:two",
      "user:self",
      "npc:guide:0:0",
    ]);
    expect(
      new Set(
        result
          .filter((recipe) => recipe.user)
          .map((recipe) => JSON.stringify(recipe.offset)),
      ).size,
    ).toBe(4);
  });
  it("keeps scattered positions through presence reordering, arrivals, departures and appearance updates", () => {
    const users = Array.from({ length: 5 }, (_, index) =>
      player({ userId: `crowd-${index}` }),
    );
    users.push(player({ userId: "fighter", status: "BATTLE", battleId: "fight" }));
    const initial = recipes(users);
    const previous = new Map(initial.map((recipe) => [recipe.key, recipe]));
    const { actors: next } = travelActorPlacements(
      {
        grid,
        users: [
          player({ userId: "arrival" }),
          ...[...users].reverse().map((user) => ({ ...user, avatar: "changed.webp" })),
        ],
        viewer,
        sector: 724,
        bracketFilter: null,
        showUsers: true,
        unmarkedObjectiveIds: new Set(),
      },
      previous,
    );
    for (const recipe of next.filter((recipe) => previous.has(recipe.key)))
      expect(recipe.offset).toEqual(previous.get(recipe.key)!.offset);
    expect(
      recipes([...users].reverse())
        .map((recipe) => [recipe.key, recipe.offset])
        .sort(),
    ).toEqual(initial.map((recipe) => [recipe.key, recipe.offset]).sort());
    const { actors: remaining } = travelActorPlacements(
      {
        grid,
        users: [users[3]!],
        viewer,
        sector: 724,
        bracketFilter: null,
        showUsers: true,
        unmarkedObjectiveIds: new Set(),
      },
      previous,
    );
    expect(remaining[0]!.offset).toEqual(previous.get("user:crowd-3")!.offset);
  });
  it("expands the standing area for 2, 5, 10 and 20 occupants without coincident feet", () => {
    let area = 0;
    for (const count of [2, 5, 10, 20]) {
      const result = recipes(
        Array.from({ length: count }, (_, index) =>
          player({ userId: `crowd-${index.toString().padStart(2, "0")}` }),
        ),
      ).filter((recipe) => recipe.user);
      const xs = result.map((recipe) => recipe.offset.x),
        ys = result.map((recipe) => recipe.offset.y);
      const nextArea =
        (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      expect(nextArea).toBeGreaterThan(area);
      expect(new Set(result.map((recipe) => JSON.stringify(recipe.offset))).size).toBe(
        count,
      );
      area = nextArea;
    }
  });
  it("never exposes self actions or a masked profile", () => {
    expect(
      travelActionAvailability(viewer, player({ userId: "self" }), true, null),
    ).toEqual({ attack: false, heal: false, info: false });
    expect(
      travelActionAvailability(viewer, player({ isMasked: true }), false, null).info,
    ).toBe(false);
  });
});
