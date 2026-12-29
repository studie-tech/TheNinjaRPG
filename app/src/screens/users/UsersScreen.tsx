"use client";

import { BriefcaseBusiness, ExternalLink } from "lucide-react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import UserFiltering, { getFilter, useFiltering } from "@/layout/UserFiltering";
import { UserInfoCell } from "@/layout/UserInfoCell";
import { getFarmingLevel } from "@/libs/farming";
import { playerViewPagingOptions, useInfinitePagination } from "@/libs/pagination";
import { getRankedRank } from "@/libs/ranked_pvp";
import { canSeeIps, getContentRole } from "@/utils/permissions";
import type { ArrayElement } from "@/utils/typeutils";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type { GetPublicUsersSchema } from "@/validators/user";

/** Render the users screen independently of its route adapter. */
export function UsersScreen() {
  const { data: viewer, isClerkLoaded } = useRequiredUserDataSelector((u) => ({
    role: getContentRole(u),
    playsAsPlayer: u.playsAsPlayer,
  }));
  const role = viewer?.role;
  const tabNames: TabName[] = [
    "Online",
    "Strongest",
    "PvP",
    "Ranked",
    "Outlaws",
    "Community",
    "Crafting",
    "Farming",
    "Medical",
    "Staff",
    "Recruiters",
    ...(role !== "USER" ? (["Dailies"] as const) : []),
  ];
  const [selectedTab, setSelectedTab] = useState<TabName>("Online");
  // The staff tab closes when its viewer starts to play as a regular player.
  const activeTab = tabNames.includes(selectedTab) ? selectedTab : "Online";
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);

  // Two-level filtering
  const state = useFiltering();
  const { ip, ...filter } = getFilter(state);
  const canFilterIps = !!role && canSeeIps(role);

  const {
    data: users,
    fetchNextPage,
    hasNextPage,
  } = api.profile.getPublicUsers.useInfiniteQuery(
    {
      ...filter,
      // An address typed before the field was hidden must not keep narrowing the list.
      ip: canFilterIps && typeof ip === "string" ? ip : undefined,
      limit: 30,
      orderBy: activeTab,
      isAi: false,
    },
    {
      enabled: isClerkLoaded,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      ...playerViewPagingOptions(viewer?.playsAsPlayer),
      staleTime: 1000 * 60 * 5,
    },
  );
  const { data: onlineStats } = api.profile.countOnlineUsers.useQuery(undefined, {
    enabled: isClerkLoaded,
  });
  const { data: topPlayersLP } = api.pvpRank.getCurrentTopPlayers.useQuery(undefined, {
    enabled: isClerkLoaded,
    staleTime: 1000 * 60 * 5,
  });
  const userCountNow = onlineStats?.onlineNow || 0;
  const userCountDay = onlineStats?.onlineDay || 0;
  const maxOnline = onlineStats?.maxOnline || 0;
  const flatUsers = users?.pages.flatMap((page) => page.data);
  const allUsers = flatUsers?.map((user) => {
    const farmingExperience = Math.max(0, user.farmingExperience);
    return {
      ...user,
      info: <UserInfoCell user={user} />,
      pvpRank: getRankedRank(user.rankedLp, topPlayersLP ?? []),
      farmingExperience: `${farmingExperience.toLocaleString()} (${getFarmingLevel(farmingExperience)})`,
    };
  });
  type User = ArrayElement<typeof allUsers>;

  useInfinitePagination({
    fetchNextPage,
    hasNextPage,
    lastElement,
  });

  const columns: ColumnDefinitionType<User, keyof User>[] = [
    { key: "avatar", header: "", type: "avatar" },
    { key: "info", header: "Info", type: "jsx" },
  ];
  if (activeTab === "Strongest") {
    columns.push({ key: "experience", header: "Experience", type: "string" });
  } else if (activeTab === "Online") {
    columns.push({ key: "updatedAt", header: "Last Active", type: "time_passed" });
  } else if (activeTab === "Crafting") {
    columns.push({ key: "craftingExperience", header: "Crafting", type: "string" });
  } else if (activeTab === "Farming") {
    columns.push({
      key: "farmingExperience",
      header: "Experience (level)",
      type: "string",
    });
  } else if (activeTab === "Medical") {
    columns.push({ key: "medicalExperience", header: "Medical", type: "string" });
  } else if (activeTab === "PvP") {
    columns.push({ key: "pvpExperience", header: "PvP XP", type: "number" });
  } else if (activeTab === "Ranked") {
    columns.push({ key: "rankedLp", header: "Ranked PvP LP", type: "string" });
    columns.push({ key: "pvpRank", header: "PvP Rank", type: "string" });
  } else if (activeTab === "Outlaws") {
    columns.push({ key: "villagePrestige", header: "Notoriety", type: "string" });
  } else if (activeTab === "Community") {
    columns.push({ key: "tavernMessages", header: "Yapper Rank", type: "string" });
  } else if (activeTab === "Staff") {
    columns.push({ key: "tavernMessages", header: "Yapper Rank", type: "string" });
    columns.push({ key: "role", header: "Role", type: "capitalized" });
  } else if (activeTab === "Recruiters") {
    columns.push({ key: "nRecruited", header: "Recruits", type: "string" });
  } else if (activeTab === "Dailies") {
    const currentHour = new Date().getUTCHours();
    const currentMinutes = new Date().getUTCMinutes();
    // Ensure minimum of 1 minute (0.0167 hours) to prevent division by zero
    const hoursPassed = Math.max(0.0167, currentHour + currentMinutes / 60).toFixed(2);
    columns.push({
      key: "dailyArenaFights",
      header: "Arena Fights",
      type: "string",
      tooltip: (user: User) =>
        `${(user.dailyArenaFights / Number(hoursPassed)).toFixed(2)} per hour`,
    });
    columns.push({
      key: "dailyMissions",
      header: "Missions",
      type: "string",
      tooltip: (user: User) =>
        `${(user.dailyMissions / Number(hoursPassed)).toFixed(2)} per hour`,
    });
    columns.push({
      key: "dailyErrands",
      header: "Errands",
      type: "string",
      tooltip: (user: User) =>
        `${(user.dailyErrands / Number(hoursPassed)).toFixed(2)} per hour`,
    });
  }
  if (canFilterIps) {
    columns.push({ key: "lastIp", header: "LastIP", type: "string" });
  }

  if (!role) return <Loader explanation="Loading userdata" />;

  return (
    <ContentBox
      title={`Users`}
      subtitle={`Top ${activeTab}`}
      padding={false}
      topRightContent={
        <div className="flex flex-row items-center gap-1">
          <Select
            value={activeTab}
            onValueChange={(value) => setSelectedTab(value as TabName)}
          >
            <SelectTrigger>
              <SelectValue>{activeTab}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {tabNames.map((tab, i) => (
                <SelectItem key={`${tab}-${i}`} value={tab}>
                  {tab}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Link href="/manual/staff">
            <Button>
              <BriefcaseBusiness className="h-6 w-6" />
            </Button>
          </Link>
          <UserFiltering state={state} />
        </div>
      }
    >
      <div className="grid grid-cols-3 p-2 text-center">
        <p>
          <b>Online now (30 min)</b>
          <br /> {userCountNow} users
        </p>
        <p>
          <b>Record online at once</b>
          <br />
          {maxOnline} users
        </p>
        <p>
          <b>Active in last 24h</b>
          <br /> {userCountDay} users
        </p>
      </div>
      <Table
        data={allUsers}
        columns={columns}
        linkPrefix="/username/"
        linkColumn={"username"}
        setLastElement={setLastElement}
        buttons={[
          {
            label: <ExternalLink className="h-5 w-5" />,
            onClick: (user: User) => {
              window.open(`/userid/${user.userId}`, "_blank");
            },
          },
        ]}
      />
    </ContentBox>
  );
}

type TabName = GetPublicUsersSchema["orderBy"];
