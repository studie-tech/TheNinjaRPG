import { expect, it } from "bun:test";
import { applyForcedLoadouts } from "@/libs/combat/initiation";
import { compareByLoadoutOrder } from "@/libs/jutsu";

type Args = Parameters<typeof applyForcedLoadouts>;

it("fights with the forced loadout's jutsu order instead of the active loadout's", () => {
  const participants = [
    { userId: "ranked", loadout: { jutsuIds: ["a", "b", "c"] }, items: [], jutsus: [] },
  ] as unknown as Args[0];
  const forced = [
    {
      userId: "ranked",
      loadout: { jutsuIds: ["c", "a", "b"], weaponIds: [], consumableIds: [] },
    },
  ] as unknown as Args[1];
  // The catalogue query returns rows in no particular order.
  const catalogue = [{ id: "b" }, { id: "c" }, { id: "a" }] as unknown as Args[3];

  applyForcedLoadouts(participants, forced, [], catalogue, []);

  const user = participants[0]!;
  // processUsersForBattle sorts by the participant's loadout.
  const order = [...user.jutsus].sort(compareByLoadoutOrder(user.loadout?.jutsuIds));
  expect(order.map((owned) => owned.jutsuId)).toEqual(["c", "a", "b"]);
});
