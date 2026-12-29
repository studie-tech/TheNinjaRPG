import { expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { VillageStructure } from "@/drizzle/schema";
import { structureRewardEntries } from "@/layout/Building";

it("shows a war victory bonus for village defence without promising extra patrol slots", () => {
  const protectors = {
    level: 2,
    temporaryLevelBonus: 3,
    temporaryLevelBonusExpiresAt: new Date(Date.now() + 60_000),
    patrolSlotsPerLvl: 2,
    villageDefencePerLvl: 2,
  } as VillageStructure;
  const rewards = renderToStaticMarkup(structureRewardEntries(protectors));
  expect(rewards).toContain("<p>Patrol Slots: +4</p>");
  expect(rewards).toContain("<p>Village Defence: +4% (+6%)</p>");
});
