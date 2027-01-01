import { useSearchParams } from "next/navigation";
import type React from "react";
import { Suspense, useEffect } from "react";
import { api } from "@/app/_trpc/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLocalStorage } from "@/hooks/localstorage";
import ActionLogs from "@/layout/ActionLog";
import { getFilter, useFiltering } from "@/layout/ActionLogFiltering";
import ContentBox from "@/layout/ContentBox";
import { ClanBattles } from "@/layout/clan/ClanBattles";
import { ClanInfo } from "@/layout/clan/ClanInfo";
import { ClanMembers } from "@/layout/clan/ClanMembers";
import { ClanOrders } from "@/layout/clan/ClanOrders";
import { ClanRequests } from "@/layout/clan/ClanRequests";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import Tournament from "@/layout/Tournament";
import { WarRoom } from "@/layout/WarSystem";
import { isOutlawFaction } from "@/libs/war";
import { useRequiredUserData } from "@/utils/UserContext";
import { checkClanLeadership } from "@/validators/clan";
import { ObjectiveReward } from "@/validators/rewards";

/** Tabs a link can open with `?tab=`, such as the sidebar's join request reminder. */
const LINKABLE_TABS = [
  "orders",
  "battles",
  "requests",
  "tournaments",
  "members",
  "war",
];

/** Open the tab named in the URL; search params need their own Suspense boundary. */
const TabFromUrl: React.FC<{ onTab: (tab: string) => void }> = ({ onTab }) => {
  const tab = useSearchParams()?.get("tab");
  useEffect(() => {
    if (tab && LINKABLE_TABS.includes(tab)) onTab(tab);
  }, [tab, onTab]);
  return null;
};

interface ClanProfileProps {
  clanId: string;
  defaultBackHref?: string;
}

/** Clan page with the overview card and its tabs. */
export const ClanProfile: React.FC<ClanProfileProps> = (props) => {
  // Destructure & state
  const [showActive, setShowActive] = useLocalStorage<string>("clanPageTab", "orders");
  const { data: userData } = useRequiredUserData();
  const { clanId, defaultBackHref } = props;

  // Queries
  const {
    data: clanData,
    error: clanError,
    isFetching: isFetchingClan,
    refetch: refetchClan,
  } = api.clan.get.useQuery({ clanId: clanId }, { enabled: !!userData });
  const leaderLike =
    !!userData && !!clanData && checkClanLeadership(userData.userId, clanData);
  // Shares the Requests tab's query, so the count matches the rows it lists.
  const { data: requests } = api.clan.getRequests.useQuery(
    { clanLeaderId: clanData?.leaderId ?? "" },
    { enabled: leaderLike, staleTime: 5000 },
  );
  const pendingRequests = leaderLike
    ? (requests?.filter(
        (r) => r.status === "PENDING" && r.receiverId === clanData?.leaderId,
      ).length ?? 0)
    : 0;

  // Two-level filtering
  const state = useFiltering("clan");

  // Loaders
  if (!clanId) return <Loader explanation="Which clan?" />;
  if (clanData === null)
    return (
      <ContentBox
        title="Clan"
        subtitle="Clan not found"
        defaultBackHref={defaultBackHref ?? "/clanhall"}
      >
        <p className="mb-3">This clan has been disbanded or could not be found.</p>
        <Link href="/clanhall" className="link-inline">
          Back to the clan hall
        </Link>
      </ContentBox>
    );
  if (!clanData && clanError)
    return (
      <ContentBox title="Clan" defaultBackHref={defaultBackHref ?? "/clanhall"}>
        <QueryError
          layout="stacked"
          message="Could not load this clan."
          messageClassName="mb-3"
          onRetry={() => void refetchClan()}
          isRetrying={isFetchingClan}
        />
      </ContentBox>
    );
  if (!clanData) return <Loader explanation="Loading clan data" />;
  if (!userData) return <Loader explanation="Loading user data" />;

  // Render
  return (
    <>
      {/** OVERVIEW */}
      <ClanInfo defaultBackHref={defaultBackHref} clanData={clanData} />
      <div className="w-full pt-2">
        <Suspense fallback={null}>
          <TabFromUrl onTab={setShowActive} />
        </Suspense>
        <Tabs
          value={showActive}
          className="flex flex-col items-center justify-center"
          onValueChange={(value) => {
            setShowActive(value);
            // Drop a linked tab from the URL, so following the link again reopens it.
            const url = new URL(window.location.href);
            if (url.searchParams.has("tab")) {
              url.searchParams.delete("tab");
              window.history.replaceState(null, "", url);
            }
          }}
        >
          <TabsList className="text-center">
            <TabsTrigger value="orders">Orders</TabsTrigger>
            <TabsTrigger value="battles">Battles</TabsTrigger>
            <TabsTrigger value="requests">
              Requests{pendingRequests > 0 ? ` (${pendingRequests})` : ""}
            </TabsTrigger>
            <TabsTrigger value="tournaments">Tournaments</TabsTrigger>
            <TabsTrigger value="members">Members</TabsTrigger>
            <TabsTrigger value="war">War</TabsTrigger>
            {userData.isOutlaw && <TabsTrigger value="logs">Logs</TabsTrigger>}
          </TabsList>
          <TabsContent value="orders">
            <ClanOrders
              clanId={clanData.id}
              order={clanData.leaderOrder}
              canPost={leaderLike}
            />
          </TabsContent>
          <TabsContent value="battles">
            <ClanBattles clanId={clanData.id} canCreate={leaderLike} />
          </TabsContent>
          <TabsContent value="requests">
            <ClanRequests
              clanId={clanData.id}
              clanLeaderId={clanData.leaderId}
              isLeaderOrColeader={leaderLike}
              isMembershipLocked={
                !!userData.activeWorldWarId && isOutlawFaction(clanData, userData)
              }
            />
          </TabsContent>
          <TabsContent value="tournaments">
            <Tournament
              userData={userData}
              tournamentId={clanData.id}
              rewards={ObjectiveReward.parse({ reward_money: clanData.bank })}
              title={`Tournaments`}
              subtitle="Initiated by leader"
              type="CLAN"
              canCreate={leaderLike && clanData.bank > 0}
              canJoin={userData.clanId === clanData.id}
            />
          </TabsContent>
          <TabsContent value="members">
            <ClanMembers userId={userData.userId} clanId={clanData.id} />
          </TabsContent>
          <TabsContent value="war">
            <WarRoom user={userData} initialBreak={true} />
          </TabsContent>
          {userData.isOutlaw && (
            <TabsContent value="logs">
              <ActionLogs
                state={getFilter(state)}
                relatedId={clanData.id}
                initialBreak={true}
              />
            </TabsContent>
          )}
        </Tabs>
      </div>
    </>
  );
};
