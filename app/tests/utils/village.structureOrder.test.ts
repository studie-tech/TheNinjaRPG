import { describe, expect, it } from "bun:test";
import { sortVillageStructures } from "@/utils/village";

const village = [
  ["Academy", "/academy"],
  ["Bank", "/bank"],
  ["Clan Hall", "/clanhall"],
  ["Home", "/home"],
  ["Mission Hall", "/missionhall"],
  ["Protectors", ""],
  ["Town Hall", "/townhall"],
  ["Walls", ""],
  ["Warehouse", "/warehouse"],
  ["Battle Arena", "/battlearena"],
  ["Scout Post", "/chakraStorm"],
  ["Shadow Den", "/silentBlade"],
  ["Guard Hall", "/towerDefense"],
  ["ANBU", "/anbu"],
].map(([name, route]) => ({ name: name as string, route: route as string }));

const outlawNames: Record<string, string> = {
  "/missionhall": "Crimes Board",
  "/townhall": "Rumours",
  "/clanhall": "Factions",
};
const outlaw = village
  .filter((structure) => structure.route !== "/anbu")
  .map((structure) => ({
    ...structure,
    name: outlawNames[structure.route] ?? structure.name,
  }))
  .reverse();

const routes = (structures: { route: string; name: string }[]) =>
  structures.map((structure) => structure.route || structure.name);

describe("sortVillageStructures", () => {
  it("keeps the order villages have always shown (names, Z to A)", () => {
    const sorted = sortVillageStructures(village).map((s) => s.name);
    const byNameDesc = [...village]
      .map((s) => s.name)
      .sort((a, b) => b.toLowerCase().localeCompare(a.toLowerCase()));
    expect(sorted).toEqual(byNameDesc);
  });

  it("puts renamed faction counterparts in the same slot as the village building", () => {
    const villageOrder = routes(sortVillageStructures(village)).filter(
      (key) => key !== "/anbu",
    );
    expect(routes(sortVillageStructures(outlaw))).toEqual(villageOrder);
    const names = sortVillageStructures(outlaw).map((s) => s.name);
    expect(names.indexOf("Crimes Board")).toBe(villageOrder.indexOf("/missionhall"));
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
