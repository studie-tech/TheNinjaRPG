"use client";

import {
  BookOpen,
  ChartCandlestick,
  ChartPie,
  ChevronDown,
  FilePlus,
  FlaskConical,
  History,
  ListChecks,
  Palette,
  ScrollText,
  ShoppingBag,
  Users,
} from "lucide-react";
import { useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LetterRanks, PITY_BLOODLINE_ROLLS } from "@/drizzle/constants";
import { useContentListActions } from "@/hooks/useContentListActions";
import BloodFiltering, { getFilter, useFiltering } from "@/layout/BloodlineFiltering";
import ContentBox from "@/layout/ContentBox";
import ContentImage from "@/layout/ContentImage";
import ItemWithEffects from "@/layout/ItemWithEffects";
import Link from "@/layout/Link";
import ListLoader from "@/layout/ListLoader";
import NavTabs from "@/layout/NavTabs";
import { SuggestNewContent } from "@/layout/SuggestNewContent";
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
            <SuggestNewContent type="BLOODLINE" />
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
      className="group/guide open:bg-card mb-2 open:rounded-lg open:border"
    >
      <summary className="text-primary flex cursor-pointer list-none items-center gap-2 py-2 font-semibold group-open/guide:px-3 [&::-webkit-details-marker]:hidden">
        <BookOpen className="size-5" /> How to obtain bloodlines by rank
        <ChevronDown className="ml-auto size-5 group-open/guide:rotate-180" />
      </summary>
      <NavTabs
        current={rank}
        options={LetterRanks}
        setValue={setRank}
        remember={false}
        listClassName="w-full border-y border-border/30 bg-popover"
        itemClassName={() => "mr-0 flex-1"}
        className="aria-current:bg-primary aria-current:text-primary-foreground w-full min-w-0 rounded-none text-base"
      />
      {isError ? (
        <div className="p-3">
          Couldn’t load bloodline rewards.{" "}
          <Button size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : !row ? (
        <p className="p-3" role="status">
          Checking rewards…
        </p>
      ) : (
        <RankAccess key={rank} row={row} />
      )}
    </details>
  );
}

function RankAccess({ row }: { row: RankRow }) {
  const expired = row.routes.filter((r) => r.availability === "Expired");
  const upcoming = row.routes.filter((r) => r.availability === "Upcoming");
  const current = row.routes.filter(
    (r) => r.availability !== "Expired" && r.availability !== "Upcoming",
  );
  return (
    <div className="divide-border/25 divide-y">
      <section className="space-y-2 p-3">
        <h3 className="text-primary text-lg font-bold">{row.rank}-rank bloodlines</h3>
        {row.starter && (
          <p>Choose a free D-rank bloodline when you create your character.</p>
        )}
        {row.natural > 0 && (
          <div>
            <div className="flex items-center gap-2 font-semibold">
              <FlaskConical className="text-primary size-5" />
              Science Building
              <strong className="text-primary ml-auto tabular-nums">
                {row.natural}% chance
              </strong>
            </div>
            <p className="text-muted-foreground ml-7 text-sm">
              Try once after graduation. Success replaces your starter.
            </p>
          </div>
        )}
        {row.price !== null && (
          <div>
            <div className="flex items-center gap-2 font-semibold">
              <ShoppingBag className="text-primary size-5" />
              Black Market
              <strong className="text-primary ml-auto tabular-nums">
                {row.price} reputation points
              </strong>
            </div>
            <p className="text-muted-foreground ml-7 text-sm">
              Choose a line when you have none equipped. Science also sells these after
              your first attempt. Diamond members can equip them temporarily.
            </p>
          </div>
        )}
        {!row.natural && row.price === null && (
          <p>
            Science, direct purchases and Diamond swaps don’t offer this rank in your
            village.
          </p>
        )}
        <details className="group/pool">
          <summary className="text-primary flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
            <Users className="size-5" />
            {row.pool.length} eligible in your village
            {row.natural > 0 && (
              <span className="ml-auto text-sm">
                {(row.natural / row.pool.length).toFixed(3)}% each at Science
              </span>
            )}
            <ChevronDown className="size-4 shrink-0 group-open/pool:rotate-180" />
          </summary>
          <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
            {row.pool.map((b) => (
              <Link
                className="flex min-h-10 items-center gap-2 text-sm hover:underline"
                key={b.id}
                href={`/manual/bloodline/${b.id}`}
              >
                <ContentImage
                  image={b.image}
                  alt=""
                  className="size-9 shrink-0 rounded-md border"
                />
                {b.name}
              </Link>
            ))}
          </div>
        </details>
      </section>
      {current.length > 0 && (
        <RouteList title="Items and rewards" routes={current} count={row.pool.length} />
      )}
      {!current.length && (
        <p className="bg-popover px-3 py-2 text-sm">
          No current quest, pass or shop reward found for this rank.
        </p>
      )}
      {upcoming.length > 0 && (
        <RouteList title="Upcoming rewards" routes={upcoming} count={row.pool.length} />
      )}
      {expired.length > 0 && (
        <details className="group/expired">
          <summary className="text-primary flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <ScrollText className="size-5" />
            Expired rewards ({expired.length})
            <ChevronDown className="ml-auto size-4 group-open/expired:rotate-180" />
          </summary>
          <RouteList routes={expired} count={row.pool.length} />
        </details>
      )}
      <details className="group/history px-3 py-2 text-sm">
        <summary className="text-primary flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
          <History className="size-5" />
          Grant history and odds
          <ChevronDown className="ml-auto size-4 group-open/history:rotate-180" />
        </summary>
        <div className="mt-2 space-y-2">
          <p>Characters by source</p>
          <div className="flex flex-wrap gap-2">
            {row.counts.length
              ? row.counts.map((c) => (
                  <Badge key={c.type} variant="secondary">
                    {grantNames[c.type]} · {c.users}
                  </Badge>
                ))
              : "No recorded grants"}
          </div>
          <p>
            Characters can appear under several sources. Records don’t identify the
            quest.
          </p>
          <p>
            Odds assume a new character in your village. After {PITY_BLOODLINE_ROLLS}{" "}
            failed item attempts at the same rank, you can claim a random eligible
            bloodline of that rank.
          </p>
        </div>
      </details>
    </div>
  );
}

function RouteList({
  title,
  routes,
  count,
}: {
  title?: string;
  routes: RankRow["routes"];
  count: number;
}) {
  return (
    <>
      {title && (
        <h4 className="bg-popover text-primary flex items-center gap-2 px-3 py-2 font-semibold">
          <ScrollText className="size-5" />
          {title} ({routes.length})
        </h4>
      )}
      <ul className="divide-border/20 divide-y">
        {routes.map((r, i) => (
          <li className="flex items-start gap-3 p-3" key={i}>
            <ContentImage
              className="size-14 shrink-0 rounded-lg border"
              image={r.image}
              alt=""
            />
            <div className="min-w-0 flex-1 space-y-1 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-base">{r.reward}</strong>
                <Badge variant="secondary" className="capitalize">
                  {r.category.toLowerCase()}
                </Badge>
                {r.availability === "Limited" && (
                  <Badge variant="outline">{r.availability}</Badge>
                )}
              </div>
              {r.item && (
                <p>
                  Level {r.item.level} · <b>{r.item.chance}%</b> per use{" "}
                  {count > 0 && `(${(r.item.chance / count).toFixed(3)}% per line)`}
                </p>
              )}
              {r.questId ? (
                <Link
                  className="text-primary block font-semibold underline underline-offset-2"
                  href={`/manual/quest/edit/${r.questId}`}
                >
                  {r.source}
                </Link>
              ) : (
                <p className="font-semibold">{r.source}</p>
              )}
              {r.stage && <p>{r.stage}</p>}
              {r.requirements && (
                <p className="text-muted-foreground first-letter:uppercase">
                  {r.requirements}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

const grantNames = {
  NATURAL: "Science",
  ITEM: "Item",
  PITY: "Guaranteed claim",
  DIRECT: "Direct",
  QUEST: "Quest",
  REGISTRATION: "Starter",
};
type RankRow = NonNullable<RouterOutputs["bloodline"]["inspectRoutes"]>[number];
