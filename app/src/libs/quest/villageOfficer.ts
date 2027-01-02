import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import type { VillagePost } from "@/validators/encounter";

/** Briefings can identify the officer without loading the map's character models. */
export const dutyOfficer: NonNullable<VillagePost["resident"]> = {
  name: "Mission officer",
  role: "Village staff",
  gender: "Male",
  attributes: [
    "Topknot",
    "Gray hair",
    "Olive skin",
    "Brown eyes",
    "Hard features",
    "Short Goatee",
  ],
  clothing: { top: "green", trousers: "gray", footwear: "black" },
  greeting: "I have a stack of requests from the village. Can you take the next one?",
};

/** Use the same authored post in the map, the conversation and the staff preview. */
export function officerPost(anchors: NormalizedSectorMap["anchors"]) {
  return anchors.find((a) => a.post?.resident?.isDutyOfficer);
}
