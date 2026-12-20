import { describe, expect, it } from "bun:test";
import { sortVillageStructures } from "@/utils/village";

describe("sortVillageStructures", () => {
  it("orders village and safe zone structures by their village names, Z to A", () => {
    const expected = [
      { name: "Warehouse", route: "/warehouse" },
      { name: "Walls", route: "" },
      { name: "Town Hall", route: "/townhall" },
      { name: "Souvenir Shop", route: "/souvenirs" },
      { name: "Shadow Den", route: "/silentBlade" },
      { name: "Scout Post", route: "/chakraStorm" },
      { name: "Protectors", route: "" },
      { name: "Mission Hall", route: "/missionhall" },
      { name: "Home", route: "/home" },
      { name: "History Building", route: "/historybuilding" },
      { name: "Guard Hall", route: "/towerDefense" },
      { name: "Global ANBU HQ", route: "/globalanbuhq" },
      { name: "Colosseum", route: "/colosseum" },
      { name: "Clan Hall", route: "/clanhall" },
      { name: "Battle Arena", route: "/battlearena" },
      { name: "Bank", route: "/bank" },
      { name: "ANBU", route: "/anbu" },
      { name: "Administration Building", route: "/adminbuilding" },
      { name: "Academy", route: "/academy" },
    ];
    expect(sortVillageStructures([...expected].reverse())).toEqual(expected);
  });

  it("keeps renamed faction buildings in their village slots", () => {
    const expected = [
      { name: "Rumours", route: "/townhall" },
      { name: "Shadow Den", route: "/silentBlade" },
      { name: "Crimes Board", route: "/missionhall" },
      { name: "Home", route: "/home" },
      { name: "Factions", route: "/clanhall" },
      { name: "Bank", route: "/bank" },
    ];
    expect(sortVillageStructures([...expected].reverse())).toEqual(expected);
  });

  it("places unknown structures last, by name, without mutating the input", () => {
    const input = [
      { name: "Zeta Tower", route: "/zeta" },
      { name: "Alpha Tower", route: "/alpha" },
      { name: "Bank", route: "/bank" },
    ];
    const copy = [...input];
    expect(sortVillageStructures(input).map((s) => s.name)).toEqual([
      "Bank",
      "Alpha Tower",
      "Zeta Tower",
    ]);
    expect(input).toEqual(copy);
  });
});
