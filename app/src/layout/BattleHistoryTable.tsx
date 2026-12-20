"use client";

import { Lock } from "lucide-react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { type BattleType, IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import { BattleOutcomeLabel } from "@/layout/BattleOutcomeLabel";
import Loader from "@/layout/Loader";
import Table from "@/layout/Table";

export const BattleHistoryTable = ({
  userId,
  secondsBack,
  combatTypes,
  enabled = true,
  showBattleType = false,
  emptyMessage = "No combat history found",
}: {
  userId?: string;
  secondsBack?: number;
  combatTypes?: BattleType[];
  enabled?: boolean;
  showBattleType?: boolean;
  emptyMessage?: string;
}) => {
  const {
    data: history,
    isPending,
    isFetching,
    isFetchNextPageError,
    error,
    fetchNextPage,
    hasNextPage,
    refetch,
  } = api.combat.getBattleHistory.useInfiniteQuery(
    { userId, secondsBack, combatTypes, limit: 20 },
    // Results may settle while this history tab is inactive or closed.
    { enabled, staleTime: 0, getNextPageParam: (lastPage) => lastPage.nextCursor },
  );
  const rows = history?.pages
    .flatMap((page) => page.data)
    .map((entry) => ({
      id: String(entry.id),
      attackerAvatar: entry.attacker?.avatar || IMG_AVATAR_DEFAULT,
      defenderAvatar: entry.defender?.avatar || IMG_AVATAR_DEFAULT,
      battleId: entry.battleId,
      battleType: entry.battleType || "Unknown",
      outcome: (
        <span className="inline-flex items-center gap-1">
          <BattleOutcomeLabel outcome={entry.outcome} />
          {entry.privateWarCamp && (
            <span title="Private War Commander fight">
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">Private War Commander fight</span>
            </span>
          )}
        </span>
      ),
      createdAt: entry.createdAt,
    }));

  if (isPending) return <Loader explanation="Loading battles..." />;

  return (
    <div>
      {rows && rows.length > 0 && (
        <Table
          data={rows}
          columns={[
            { key: "attackerAvatar", header: "Attacker", type: "avatar" },
            { key: "defenderAvatar", header: "Defender", type: "avatar" },
            { key: "outcome", header: "Result", type: "jsx" },
            showBattleType
              ? { key: "battleType", header: "Type", type: "capitalized" }
              : { key: "battleId", header: "Battle ID", type: "string" },
            { key: "createdAt", header: "Date", type: "date" },
          ]}
          linkPrefix="/battlelog/"
          linkColumn="battleId"
        />
      )}
      {!error && rows?.length === 0 && <p className="p-3">{emptyMessage}</p>}
      {error && (
        <p role="alert" className="p-3">
          Could not load battles: {error.message}
        </p>
      )}
      {(hasNextPage || error) && (
        <div className="p-3 text-center">
          <Button
            disabled={isFetching}
            onClick={() =>
              error && !isFetchNextPageError ? void refetch() : void fetchNextPage()
            }
          >
            {isFetching ? "Loading battles..." : error ? "Try again" : "Load more"}
          </Button>
        </div>
      )}
    </div>
  );
};
