"use client";
import { Globe } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { useWarEndDialog } from "@/hooks/useWarActions";
import { useWorldWarInfo } from "@/hooks/useWarPanelActions";
import Accordion from "@/layout/Accordion";
import { WorldWarEndButton } from "@/layout/WorldWarEndButton";
import { WorldWarPanel } from "@/layout/WorldWarPanel";
import type { UserWithRelations } from "@/routers/profile";
import { canTriggerWorldWar, getContentRole } from "@/utils/permissions";
import { resolveWorldWarRules, type WarRules } from "@/validators/war";

type WorldWarCardWar = {
  id: string;
  status: string;
  startedAt: Date;
  endedAt: Date | null;
  rules: Partial<WarRules> | null;
  winnerVillage?: { id: string; name: string } | null;
};

/** Top-level card for an active or ended World War in the Townhall / Faction Hall war room. */
export const WorldWarCard: React.FC<{
  war: WorldWarCardWar;
  user: NonNullable<UserWithRelations>;
  refreshWarProfile?: () => Promise<void>;
}> = ({ war: listedWar, user, refreshWarProfile }) => {
  const [historyPanel, setHistoryPanel] = useState("");
  const { data } = useWorldWarInfo(listedWar.id, "observe");
  const isStale =
    listedWar.status === "ACTIVE" &&
    data !== undefined &&
    (data?.war.status !== "ACTIVE" || !!data.war.endedAt);
  const war = isStale ? data?.war : listedWar;
  const adminEnd = useWarEndDialog(
    listedWar.id,
    war?.status === "ACTIVE" &&
      !war.endedAt &&
      canTriggerWorldWar(getContentRole(user)),
    refreshWarProfile,
  );
  useEffect(() => {
    if (isStale) void adminEnd.onWarEnded();
  }, [isStale, adminEnd.onWarEnded]);
  if (!war) return <p>This World War is no longer active.</p>;

  const rules = resolveWorldWarRules(war.rules);

  return (
    <div className="border-destructive/40 bg-card space-y-4 rounded-lg border-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Globe className="text-destructive h-5 w-5" aria-hidden />
            <h3 className="text-lg font-bold">World War</h3>
            <Badge variant="destructive">Free-For-All</Badge>
            <Badge variant="secondary">{rules.rewardMultiplier}× Win Rewards</Badge>
            <Badge variant="outline">{war.status}</Badge>
          </div>
          <p className="text-muted-foreground text-xs">
            Started {new Date(war.startedAt).toLocaleString()}
            {war.status === "ACTIVE"
              ? " · No allies, mercenaries, or surrender"
              : war.winnerVillage
                ? ` · Winner: ${war.winnerVillage.name}`
                : ""}
          </p>
        </div>

        {adminEnd.canAdminEnd && <WorldWarEndButton adminEnd={adminEnd} />}
      </div>

      {listedWar.status === "ACTIVE" ? (
        <WorldWarPanel warId={war.id} />
      ) : (
        <Accordion
          title="Standings and contributions"
          selectedTitle={historyPanel}
          onClick={setHistoryPanel}
          collapsible
        >
          <WorldWarPanel warId={war.id} />
        </Accordion>
      )}
    </div>
  );
};
