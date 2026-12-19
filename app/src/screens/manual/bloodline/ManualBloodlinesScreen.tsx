"use client";

import {
  ChartCandlestick,
  ChartPie,
  FilePlus,
  ListChecks,
  Palette,
} from "lucide-react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { LetterRanks, PITY_BLOODLINE_ROLLS } from "@/drizzle/constants";
import { useContentListActions } from "@/hooks/useContentListActions";
import BloodFiltering, { getFilter, useFiltering } from "@/layout/BloodlineFiltering";
import ContentBox from "@/layout/ContentBox";
import ItemWithEffects from "@/layout/ItemWithEffects";
import Link from "@/layout/Link";
import ListLoader from "@/layout/ListLoader";
import NavTabs from "@/layout/NavTabs";
import { useInfinitePagination } from "@/libs/pagination";
import { canChangeContent } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** Render the manual bloodline screen independently of its route adapter. */
export function ManualBloodlinesScreen() {
  // Settings
  const { data: userData } = useUserDataSelector((u) => ({ role: u.role }));
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);

  // Two-level filtering
  const state = useFiltering(undefined, { persistKey: "manual-bloodline" });

  // Data
  const {
    data: bloodlines,
    isFetching,
    isPending,
    refetch,
    fetchNextPage,
    hasNextPage,
  } = api.bloodline.getAll.useInfiniteQuery(
    { limit: 10, ...getFilter(state) },
    {
      enabled: state.cf.isReady,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
    },
  );
  const allBloodlines = bloodlines?.pages.flatMap((page) => page.data);
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  const { onCreated, onDeleted, isOpeningCreated } = useContentListActions(
    refetch,
    "/manual/bloodline/edit",
  );

  // Mutations
  const { mutate: create, isPending: load1 } = api.bloodline.create.useMutation({
    onSuccess: onCreated,
  });

  const { mutate: remove, isPending: load2 } = api.bloodline.delete.useMutation({
    onSuccess: onDeleted,
  });

  // Derived
  const totalLoading = !state.cf.isReady || isFetching || load1 || load2;

  return (
    <>
      <ContentBox
        title="Bloodlines"
        subtitle="What are they?"
        defaultBackHref="/manual"
        topRightContent={
          <div className="flex flex-row gap-1">
            <Link href="/manual/bloodline/balance">
              <Button id="bloodline-statistics" hoverText="Balance Statistics">
                <ChartCandlestick className="h-6 w-6" />
              </Button>
            </Link>
            <Link href="/manual/bloodline/completeness">
              <Button id="bloodline-completeness" hoverText="Content Completeness">
                <ChartPie className="h-6 w-6" />
              </Button>
            </Link>
          </div>
        }
      >
        {userData && canChangeContent(userData.role) && <RouteReview />}
        <p>
          Bloodlines are anomalies of the DNA that allow the wielders unique abilities,
          e.g. enhanced chakra control, enhanced stamina, regenerative effects, improved
          elemental control, etc. The name of the bloodline typically describes both the
          anomaly and the resulting techniques associated with it. Historically
          bloodlines are passed down between generations, however, in the modern age of
          the ninja world it is possible for non-bloodline ninja to acquire the genetic
          traits of bloodlines through ninjutsu-assisted surgery.
        </p>
        <p className="pt-4">
          When you reach the rank of Genin, you can go to the Wake Island&apos;s Science
          Building to take blood samples, in order to learn whether your character was
          born with an innate bloodline. If not, it is also at the Science Building
          where they offer the service of implanting bloodlines into your body; or
          perhaps take a darker path in the Black Market of your village.
        </p>
      </ContentBox>
      <ContentBox
        title="Database"
        subtitle="All bloodlines"
        initialBreak={true}
        topRightContent={
          <div className="flex flex-row items-center gap-1">
            {userData && canChangeContent(userData.role) && (
              <>
                <Button
                  id="create-bloodline"
                  onClick={() => create()}
                  disabled={load1 || isOpeningCreated}
                  loading={load1 || isOpeningCreated}
                >
                  <FilePlus className="h-5 w-5" />
                </Button>
                <Link href="/manual/bloodline/mass_edit">
                  <Button id="mass-edit-bloodline">
                    <ListChecks className="h-5 w-5" />
                  </Button>
                </Link>
                <Link href="/manual/bloodline/reskins">
                  <Button id="bloodline-reskins" hoverText="Reskins (Staff)">
                    <Palette className="h-6 w-6" />
                  </Button>
                </Link>
              </>
            )}
            <BloodFiltering state={state} />
          </div>
        }
      >
        {allBloodlines?.map((bloodline, i) => (
          <div
            key={bloodline.id}
            ref={i === allBloodlines.length - 1 ? setLastElement : null}
          >
            <ItemWithEffects
              item={bloodline}
              key={bloodline.id}
              detailHref={`/manual/bloodline/${bloodline.id}`}
              onDelete={(id: string) => remove({ id })}
              showEdit="bloodline"
              showStatistic="bloodline"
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

function RouteReview() {
  const [open, setOpen] = useState(false);
  const [rank, setRank] = useState("S");
  const { data, isError, refetch } = api.bloodline.inspectRoutes.useQuery(undefined, {
    enabled: open,
    staleTime: 60000,
    retry: false,
  });
  const row = data?.find((r) => r.rank === rank);
  return (
    <details
      onToggle={(e) => {
        if (e.target === e.currentTarget) setOpen(e.currentTarget.open);
      }}
      className="mb-2 open:rounded-md open:border open:bg-popover open:p-3"
    >
      <summary className="text-primary cursor-pointer font-semibold">
        How to obtain bloodlines by rank
      </summary>
      <div className="my-2">
        <NavTabs
          current={rank}
          options={LetterRanks}
          setValue={setRank}
          remember={false}
          className="min-w-[32px] text-center"
        />
      </div>
      {isError ? (
        <Button onClick={() => void refetch()}>Retry route check</Button>
      ) : !row ? (
        <p>Checking rewards…</p>
      ) : (
        <div key={rank} className="space-y-2 text-sm">
          <div className="space-y-1 rounded-md border bg-card p-3">
            <h3 className="font-semibold text-base">{rank}-rank bloodlines</h3>
            {row.starter && (
              <p>Choose a free starter bloodline when creating your character.</p>
            )}
            {row.natural > 0 ? (
              <p>
                After graduation, try once at the Science Building for a{" "}
                <b>{row.natural}% chance</b> of {rank} rank. A successful attempt
                replaces your starter.
              </p>
            ) : (
              <p>
                The Science Building’s one-time attempt cannot grant {rank} rank
                {row.pool.length ? "" : " in your village"}.
              </p>
            )}
            {row.price !== null ? (
              <p>
                With no bloodline equipped, choose an eligible line for{" "}
                <b>{row.price} reputation points</b> at the Black Market or at Science
                after your first attempt. Diamond members can also equip eligible lines
                temporarily.
              </p>
            ) : (
              <p>Black Market purchases and Diamond swaps only cover D through A.</p>
            )}
            {row.pool.length > 0 && (
              <details>
                <summary className="cursor-pointer underline">
                  {row.pool.length} eligible bloodlines in your village
                  {row.natural > 0 &&
                    ` · ${(row.natural / row.pool.length).toFixed(3)}% each at Science`}
                </summary>
                {row.pool.join(", ")}
              </details>
            )}
          </div>
          <h4 className="font-semibold text-base">
            {row.routes.length > 0 && row.routes.every((r) => r.expired)
              ? "Only expired rewards found"
              : "Items and rewards"}{" "}
            ({row.routes.length})
          </h4>
          {!row.routes.length && (
            <p>No visible quest, active pass or shop source found.</p>
          )}
          {row.routes.map((r, i) => (
            <div className="border-t pt-2" key={i}>
              <b>{r.reward}</b>
              <p>{r.label}</p>
              {r.questId && (
                <Link className="underline" href={`/manual/quest/edit/${r.questId}`}>
                  Inspect requirements
                </Link>
              )}
            </div>
          ))}
          <div className="border-t pt-2 text-muted-foreground">
            Recorded characters by grant type ·{" "}
            {row.counts.map((c) => `${c.type} ${c.users}`).join(" · ") || "None"}
            <details>
              <summary className="cursor-pointer underline">
                How to read the odds and history
              </summary>
              Odds assume a new character in your village. After {PITY_BLOODLINE_ROLLS}{" "}
              failed item attempts for one rank, a player can claim that rank if an
              eligible bloodline exists. Historical counts can overlap and don’t
              identify the quest. Verify each route with a new non-subscriber.
            </details>
          </div>
        </div>
      )}
    </details>
  );
}
