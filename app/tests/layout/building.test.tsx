import { expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { VillageStructure } from "@/drizzle/schema";
import { structureRewardEntries } from "@/layout/Building";

it("expires raid benefits independently while victory levels only boost defence", () => {
  const start = Date.now();
  const protectors = {
    level: 5,
    temporaryLevelBonus: 3,
    temporaryLevelBonusExpiresAt: new Date(start + 60_000),
    raidBoostExpiresAt: new Date(start + 20_000),
    patrolSlotsPerLvl: 2,
    villageDefencePerLvl: 2,
  } as VillageStructure;
  const rewardsAt = (ms: number) =>
    renderToStaticMarkup(structureRewardEntries(protectors, new Date(start + ms)));
  expect(rewardsAt(0)).toContain("<p>Patrol Slots: +10 (+2)</p>");
  const afterRaid = rewardsAt(30_000);
  expect(afterRaid).toContain("<p>Patrol Slots: +10</p>");
  expect(afterRaid).toContain("<p>Village Defence: +10% (+6%)</p>");
});
