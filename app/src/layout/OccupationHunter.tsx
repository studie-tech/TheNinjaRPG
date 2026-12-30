"use client";

import { HUNTING_RANKS, HUNTING_REQUIRED_EXP } from "@/drizzle/constants";
import ContentBox from "@/layout/ContentBox";
import { HuntingBoard } from "@/layout/HuntingBoard";
import QuestPicker from "@/layout/QuestPicker";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Show the contract board and existing hunting progression only to Hunters. */
export default function OccupationHunter() {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    occupation: u.occupation,
  }));
  if (user?.occupation !== "HUNTER") return null;
  return (
    <>
      <HuntingBoard
        adventures={
          <QuestPicker
            title="Hunting adventures"
            questType="hunting"
            filterQuest={(quest) => !!quest.huntingAdventure}
            initialBreak
            hideWhenEmpty
          />
        }
      />
      <ContentBox
        title="Hunting ranks"
        subtitle="Your hunting experience is preserved"
        initialBreak
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {HUNTING_RANKS.filter((r) => r !== "NONE").map((r) => (
            <p key={r}>
              {r}: {HUNTING_REQUIRED_EXP[r].toLocaleString()}+ experience
            </p>
          ))}
        </div>
        <p className="mt-4">
          Look for signs on the sector map. Choose Find tracks, then Track. Follow the
          prints with Approach. Once the timer ends, choose Hunt at the animal to start
          the fight.
        </p>
        <p className="mt-2">
          Victory earns materials and hunting experience. Higher ranks unlock new
          targets. Switching contracts keeps each creature’s remaining allowance.
          Continue accepted hunting quests from your Logbook.
        </p>
      </ContentBox>
    </>
  );
}
