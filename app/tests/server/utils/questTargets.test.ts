import { expect, it } from "bun:test";
import { getNewTrackers } from "@/libs/quest";
import published from "@/libs/rendering/world3d/structures.json";
import { checkQuestTargets } from "@/server/utils/questTargets";
import { trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

it.each(["defeat_opponents", "move_to_location"] as const)(
  "moves only blocked home targets and keeps adjacent saved rolls for %s",
  (task) => {
    const hospital = Object.values(published.structures).find(
      (s) => s.route === "/hospital",
    );
    const building = {
      id: "hospital",
      route: "/hospital",
      image: hospital?.sourceImage,
      hasPage: 1,
      longitude: 2,
      latitude: 2,
    };
    const map = sectorMap(16, 16, undefined, {
      buildings: [{ id: building.id, x: 8, y: 8, rotation: 0 }],
    });
    const maps = new Map([[1, map]]);
    const check = (
      latitude: number,
      overrides: object = {},
      tutorialOn = false,
      locationType = "random",
    ) => {
      const quest = trackerQuest(
        "duel",
        [
          {
            id: "fight",
            task,
            sector: 0,
            longitude: 0,
            latitude: 0,
            sectorType: "user_village",
            locationType,
            ...(task === "defeat_opponents"
              ? { opponentAIs: [{ ids: ["opponent"], number: 1 }] }
              : {}),
          },
        ],
        task === "move_to_location" ? "event" : "mission",
      );
      const saved = {
        id: "fight",
        sector: 1,
        longitude: 8,
        latitude,
        done: false,
        locationChecked: true,
        ...overrides,
      };
      const user = trackerUser([quest], [{ id: quest.id, goals: [{ ...saved }] }], {
        tutorialOn,
        village: { sector: 1, id: "v1", type: "VILLAGE", structures: [building] },
      });
      const { trackers } = getNewTrackers(user, [{ task: "any" }]);
      const changed = checkQuestTargets(user, trackers, maps);
      const goal = trackers[0]?.goals[0];
      expect(checkQuestTargets(user, trackers, maps)).toBe(false);
      return { changed, goal };
    };
    const target = check(9);
    expect(target.changed).toBe(true);
    expect(target.goal).toMatchObject({
      sector: 1,
      longitude: 8,
      latitude: 8,
      locationChecked: true,
      done: false,
    });
    expect(check(8)).toMatchObject({
      changed: false,
      goal: { longitude: 8, latitude: 8, sector: 1 },
    });
    expect(check(9, { done: true }).changed).toBe(false);
    expect(check(9, { collected: true }).changed).toBe(false);
    expect(check(9, { sector: 2 }).changed).toBe(false);
    if (task === "move_to_location") {
      expect(check(9, {}, true).changed).toBe(false);
      expect(check(9, {}, false, "specific").changed).toBe(false);
    }
    building.hasPage = 0;
    expect(check(9).changed).toBe(false);
  },
);
