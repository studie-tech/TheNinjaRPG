import { Swords } from "lucide-react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  MAP_WAR_TORN_BATTLEGROUND_SECTOR,
  QUICK_PVP_REQUIRED_RANK,
} from "@/drizzle/constants";
import { useSectorVillage } from "@/hooks/useSectorVillage";
import { useCachedTerritoryWar } from "@/hooks/useTerritoryWarNotice";
import Link from "@/layout/Link";
import { hasRequiredRank } from "@/libs/rank";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import { canAccessStructure } from "@/utils/village";

/**
 * Where wins advance the `pvp_kills` objectives of `pvp` quests, as
 * `killObjectiveCountsForQuest` enforces it. Other quest types count wins anywhere or only
 * in wars. Inline content, so it fits both objective cards and dialog descriptions.
 */
export const PvpWinLocations = ({
  acceptsQuickPvp,
  active,
  onNavigate,
}: {
  acceptsQuickPvp?: boolean;
  active?: boolean;
  onNavigate?: () => void;
}) => {
  const { data: user, timeDiff } = useRequiredUserDataSelector((u) => ({
    rank: u.rank,
    villageId: u.villageId,
    village: u.village,
    sector: u.sector,
    isOutlaw: u.isOutlaw,
  }));
  const eligible =
    !!acceptsQuickPvp && !!user && hasRequiredRank(user.rank, QUICK_PVP_REQUIRED_RANK);
  const { sectorVillage } = useSectorVillage(eligible ? user : undefined);
  const canEnterArena =
    user && (user.isOutlaw || canAccessStructure(user, "/battlearena", sectorVillage));
  const { data: queue } = api.quickPvp.status.useQuery(undefined, {
    enabled: eligible && !!canEnterArena,
    staleTime: 15000,
  });
  const showQueue = eligible && canEnterArena && queue?.enabled;

  const war = useCachedTerritoryWar(timeDiff);
  return (
    <>
      {showQueue && (
        <>
          <strong>Quick PvP</strong> lets you fight without traveling. A win counts if
          you haven’t faced that player in Quick PvP in the past hour.
          {active && (
            <Button asChild size="sm" className="my-2 flex w-fit">
              <Link href="/battlearena#Quick%20PvP" onNavigate={onNavigate}>
                <Swords className="mr-2 size-4" aria-hidden />
                Find opponent
              </Link>
            </Button>
          )}{" "}
        </>
      )}
      {showQueue ? "Or win" : "Win"} in the War-Torn Battleground (
      <SectorLink sector={MAP_WAR_TORN_BATTLEGROUND_SECTOR} />) or against players in
      {war ? " the active " : " an active "}
      <Link className={LINK_CLASSES} href="/territory-war">
        Territory War
      </Link>
      {war ? (
        <>
          {" "}
          (<SectorLink sector={war.sector} />)
        </>
      ) : (
        " sector"
      )}
      .
    </>
  );
};

const SectorLink = ({ sector }: { sector: number }) => (
  <Link
    className={`${LINK_CLASSES} whitespace-nowrap`}
    href={`/travel?sector=${sector}`}
    aria-label={`Auto travel to sector ${sector}`}
  >
    sector {sector}
  </Link>
);

const LINK_CLASSES = "text-orange-600 underline dark:text-orange-400";
