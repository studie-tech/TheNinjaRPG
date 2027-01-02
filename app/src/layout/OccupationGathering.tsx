"use client";

import { Info, Star, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  GATHERING_ITEM_DROP_CHANCES,
  GATHERING_RANKS,
  GATHERING_REQUIRED_EXP,
} from "@/drizzle/constants";
import ContentBox from "@/layout/ContentBox";
import QuestPicker from "@/layout/QuestPicker";
import { getGatheringRank, getGatheringRankProgress } from "@/libs/gathering";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

export default function OccupationGathering() {
  // State
  const { data: userData } = useRequiredUserDataSelector((u) => ({
    occupation: u.occupation,
    gatheringExperience: u.gatheringExperience,
  }));

  // Guard
  if (userData?.occupation !== "GATHERING") return null;

  // Derived data
  const gatheringRank = getGatheringRank(userData.gatheringExperience);
  const rankProgress = getGatheringRankProgress(userData.gatheringExperience);

  return (
    <>
      <QuestPicker
        questType="gathering"
        title="Gathering"
        subtitle="Plants and deposits"
        introduction="Choose a sector or explore on foot. On the map, open Resources or tap the nearby resource name. Choose Walk, then Gather or Mine. Stay on the tile until you can select Collect."
        initialBreak={true}
      />
      <ContentBox title="Overview" subtitle="Your experience and rank" initialBreak>
        <div className="space-y-6">
          {/* Gathering Rank */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Star className="h-5 w-5" />
                Gathering Rank: {capitalizeFirstLetter(gatheringRank)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span>
                    Experience: {userData.gatheringExperience.toLocaleString()}
                  </span>
                  {rankProgress.nextRankExperience && (
                    <span>
                      Next: {rankProgress.nextRankExperience.toLocaleString()}
                    </span>
                  )}
                </div>
                <Progress value={rankProgress.progress} className="h-2" />
              </div>
            </CardContent>
          </Card>

          {/* Drop Chances */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5" />
                Item Drop Chances
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="text-muted-foreground text-sm">
                  Your current drop chances for {gatheringRank}:
                </div>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  {Object.entries(GATHERING_ITEM_DROP_CHANCES[gatheringRank]).map(
                    ([rarity, chance], i) => (
                      <div key={`${rarity}-${i}`} className="text-center">
                        <Badge variant="outline" className="mb-2 capitalize">
                          {rarity.toLowerCase()}
                        </Badge>
                        <div className="font-bold text-lg">{chance}%</div>
                      </div>
                    ),
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Gathering Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Info className="h-5 w-5" />
                Gathering Information
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div>
                  <h4 className="mb-2 font-medium">Gathering Ranks & Requirements</h4>
                  <div className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
                    {GATHERING_RANKS.map((rank, i) => (
                      <div key={`${rank}-${i}`}>
                        <Badge variant="outline" className="mb-2">
                          {rank} ({GATHERING_REQUIRED_EXP[rank].toLocaleString()}+ exp)
                        </Badge>
                        <div className="ml-2 space-y-1 text-muted-foreground">
                          <div>Drop Chances:</div>
                          <ul className="space-y-1">
                            {Object.entries(GATHERING_ITEM_DROP_CHANCES[rank]).map(
                              ([rarity, chance], i) => (
                                <li
                                  key={`${rarity}-${i}`}
                                  className="flex justify-between"
                                >
                                  <span>
                                    • {capitalizeFirstLetter(rarity.toLowerCase())}:
                                  </span>
                                  <span>{chance}%</span>
                                </li>
                              ),
                            )}
                          </ul>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 font-medium">How Gathering Works</h4>
                  <ul className="space-y-1 text-muted-foreground text-sm">
                    <li>
                      • Each harvest earns materials and Gathering XP. The next patch
                      grows in a fresh spot.
                    </li>
                    <li>
                      • Walking away stops your work. Return to the resource to start
                      over.
                    </li>
                    <li>
                      • Look for rarer deposits in snowfields, grasslands and deserts.
                    </li>
                    <li>
                      • Gathering rank improves your chance of finding extra materials.
                    </li>
                    <li>
                      • Send a companion on an eligible contract while you gather
                      elsewhere. It earns the final rewards, without the pickup or extra
                      XP from the site.
                    </li>
                    <li>• Gathering materials can be used for crafting and trading</li>
                  </ul>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </ContentBox>
    </>
  );
}
