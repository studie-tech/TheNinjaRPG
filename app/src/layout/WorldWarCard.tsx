"use client";
import { Globe, ShieldOff } from "lucide-react";
import type React from "react";
import { useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAdminEndWar } from "@/hooks/useWarActions";
import Modal from "@/layout/Modal";
import { WorldWarPanel } from "@/layout/WorldWarPanel";
import type { UserWithRelations } from "@/routers/profile";
import { canTriggerWorldWar } from "@/utils/permissions";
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
}> = ({ war: listedWar, user }) => {
  const adminEnd = useAdminEndWar(listedWar.id);
  // Subscribe to the panel's poll without starting another request. Cancellation deletes the war.
  const { data } = api.war.getObjectiveWarInfo.useQuery(
    { warId: listedWar.id },
    { enabled: false },
  );
  const isStale =
    listedWar.status === "ACTIVE" &&
    data !== undefined &&
    (!data || data.war.status !== "ACTIVE" || !!data.war.endedAt);
  useEffect(() => {
    if (isStale) void adminEnd.onWarEnded();
  }, [isStale, adminEnd.onWarEnded]);
  const war = isStale ? data?.war : listedWar;
  if (!war) return <p>This World War is no longer active.</p>;

  const canEnd =
    canTriggerWorldWar(user.role) && war.status === "ACTIVE" && !war.endedAt;
  const rules = resolveWorldWarRules(war.rules);

  return (
    <div className="space-y-4 rounded-lg border-2 border-destructive/40 bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Globe className="h-5 w-5 text-destructive" aria-hidden />
            <h3 className="font-bold text-lg">World War</h3>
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

        {canEnd && (
          <Button
            variant="outline"
            size="sm"
            className="border-amber-700 text-amber-600 hover:bg-amber-700/10"
            onClick={() => adminEnd.setShowDialog(true)}
          >
            <ShieldOff className="mr-1.5 h-4 w-4" aria-hidden />
            End World War
          </Button>
        )}
      </div>

      <WorldWarPanel warId={war.id} />

      <Modal
        id="world-war-admin-end"
        title="End World War"
        isOpen={adminEnd.showDialog && canEnd}
        setIsOpen={adminEnd.setShowDialog}
        proceed_label="End World War"
        proceed_loading_label="Ending..."
        confirmClassName="bg-amber-700 text-white hover:bg-amber-800"
        isLoading={adminEnd.isPending}
        keepOpenOnAccept={true}
        onAccept={adminEnd.endWar}
      >
        <div className="space-y-3 text-sm">
          <p>
            This administratively cancels the active World War without assigning a
            winner or granting victory rewards. All active Cypher Hunt queues and war
            missions are cleared, and diplomatic alliances resume immediately.
          </p>
          <p className="text-muted-foreground text-xs">
            Already-eliminated settlements keep any defeat caps/cooldowns already
            applied.
          </p>
        </div>
      </Modal>
    </div>
  );
};
