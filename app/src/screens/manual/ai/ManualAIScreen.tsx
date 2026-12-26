"use client";

import { ChartCandlestick, FilePlus, ListChecks } from "lucide-react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { useContentListActions } from "@/hooks/useContentListActions";
import ContentBox from "@/layout/ContentBox";
import type { GenericObject } from "@/layout/ItemWithEffects";
import ItemWithEffects from "@/layout/ItemWithEffects";
import Link from "@/layout/Link";
import ListLoader from "@/layout/ListLoader";
import { SuggestNewContent } from "@/layout/SuggestNewContent";
import UserFiltering, { getFilter, useFiltering } from "@/layout/UserFiltering";
import { useInfinitePagination } from "@/libs/pagination";
import { canChangeContent } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** Render the manual ai screen independently of its route adapter. */
export function ManualAIScreen() {
  // Settings
  const { data: userData } = useUserDataSelector((u) => ({ role: u.role }));
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);

  // Two-level filtering
  const state = useFiltering({ persistKey: "manual-ai" });

  // Data
  const {
    data: users,
    fetchNextPage,
    refetch,
    hasNextPage,
    isFetching,
    isPending,
  } = api.profile.getPublicUsers.useInfiniteQuery(
    { ...getFilter(state), limit: 30, orderBy: "Weakest", isAi: true },
    {
      enabled: state.cf.isReady,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
    },
  );
  const allUsers = users?.pages
    .flatMap((page) => page.data)
    .map((user) => {
      return {
        id: user.userId,
        name: user.username,
        image: user.avatar,
        description: "",
        rarity: "COMMON",
        createdAt: user.updatedAt,
        href: `/username/${user.username}`,
        attacks: user.jutsus?.map((jutsu) =>
          "jutsu" in jutsu ? jutsu.jutsu?.name : "Unknown",
        ),
        ...user,
      } as GenericObject;
    });

  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  const { onCreated, onDeleted, isOpeningCreated } = useContentListActions(
    refetch,
    "/manual/ai/edit",
  );

  // Mutations
  const { mutate: create, isPending: load1 } = api.profile.create.useMutation({
    onSuccess: onCreated,
  });

  const { mutate: remove, isPending: load2 } = api.profile.delete.useMutation({
    onSuccess: onDeleted,
  });

  // Derived
  const totalLoading = !state.cf.isReady || isFetching || load1 || load2;

  return (
    <>
      <ContentBox
        title="AI"
        subtitle="NPC Opponents"
        defaultBackHref="/manual"
        topRightContent={
          <div className="flex flex-row gap-1">
            <Link href="/manual/ai/balance">
              <Button id="ai-statistics" hoverText="Balance Statistics">
                <ChartCandlestick className="h-6 w-6" />
              </Button>
            </Link>
            {userData && canChangeContent(userData.role) && (
              <Button asChild id="ai-completeness" hoverText="Animation Completeness">
                <Link href="/manual/ai/completeness">
                  <ListChecks className="h-6 w-6" />
                </Link>
              </Button>
            )}
          </div>
        }
      >
        <p>
          As you progress through the game, the AI opponents will grow more formidable,
          pushing you to continuously improve your ninja abilities and develop new
          strategies. Facing these intelligent opponents will provide a sense of
          achievement when you finally emerge victorious, making the journey through the
          ninja world immersive and rewarding
        </p>
      </ContentBox>
      <ContentBox
        title="Database"
        subtitle="All NPCs"
        initialBreak={true}
        topRightContent={
          <div className="flex flex-row items-center gap-2">
            <SuggestNewContent type="AI" />
            {userData && canChangeContent(userData.role) && (
              <Button
                id="create-ai"
                onClick={() => create()}
                disabled={load1 || isOpeningCreated}
                loading={load1 || isOpeningCreated}
              >
                <FilePlus className="mr-2 h-5 w-5" /> New AI
              </Button>
            )}
            <UserFiltering state={state} aiToggles />
          </div>
        }
      >
        {allUsers?.map((user, i) => (
          <div key={user.id} ref={i === allUsers.length - 1 ? setLastElement : null}>
            <ItemWithEffects
              item={user}
              onDelete={(id: string) => remove({ id })}
              showEdit="ai"
              showStatistic="ai"
              showCopy="ai"
            />
          </div>
        ))}
        <ListLoader
          initialLoading={!state.cf.isReady || isPending}
          loading={totalLoading}
          explanation="Loading data"
        />
      </ContentBox>
    </>
  );
}
