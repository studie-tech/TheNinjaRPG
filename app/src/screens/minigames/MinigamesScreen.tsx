"use client";

import ContentBox from "@/layout/ContentBox";
import { MinigameGrid } from "@/layout/MinigameGrid";
import { useActiveLayout } from "@/utils/LayoutContext";

/** Wake Island's Minigames building: every minigame, as in the manual's section. */
export function MinigamesScreen() {
  if (useActiveLayout() === "sector")
    return (
      <section data-spotlight-panel>
        <h1 className="text-primary mb-3 font-serif text-4xl font-bold">Arcade</h1>
        <MinigameGrid featured />
      </section>
    );
  return (
    <ContentBox title="Minigames" subtitle="Fun games to play in the ninja world">
      <MinigameGrid priority />
    </ContentBox>
  );
}
