"use client";

import { MAP_WAKE_ISLAND_SECTOR } from "@/drizzle/constants";
import QuestPicker from "@/layout/QuestPicker";
import { isLeadQuest } from "@/libs/storyGuidance";

/**
 * The Global ANBU HQ's story missions. Leads belong to the Blacksteel Thread and are
 * picked up at the Academy, so they are left out here.
 */
export const StoryMissionPicker: React.FC = () => (
  <QuestPicker
    questType="story"
    title="Story Missions"
    subtitle="Global ANBU HQ"
    startAt={{ sector: MAP_WAKE_ISLAND_SECTOR, name: "Wake Island" }}
    introduction="Visit Global ANBU HQ on Wake Island to accept a story mission. You can follow your active assignment from here."
    initialBreak={true}
    filterQuest={(quest) => !isLeadQuest(quest.id)}
  />
);
