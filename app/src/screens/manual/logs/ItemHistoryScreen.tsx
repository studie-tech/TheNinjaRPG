"use client";

import { RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { ITEM_HISTORY_DAYS, ITEM_HISTORY_KINDS } from "@/drizzle/constants";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import { SearchSelect } from "@/layout/SearchSelect";
import UserSearchSelect from "@/layout/UserSearchSelect";
import { useUserPicker } from "@/utils/search";
import { formatDateTimeShort } from "@/utils/time";

/** Start from an editor link or narrow the retained history by any combination of IDs. */
export function ItemHistoryScreen({ initialItemId }: { initialItemId: string }) {
  const [itemId, setItemId] = useState(initialItemId);
  const [questId, setQuestId] = useState("");
  const [kind, setKind] = useState<Entry["kind"]>();
  const { methods, user } = useUserPicker();
  const items = api.item.getAllNames.useQuery();
  const quests = api.quests.getAllNames.useQuery();
  const enabled = !!(itemId || questId || user?.userId);
  const history = api.logs.getItemHistory.useInfiniteQuery(
    {
      itemId: itemId || undefined,
      questId: questId || undefined,
      userId: user?.userId,
      kind,
    },
    { enabled, getNextPageParam: (page) => page.nextCursor },
  );
  const rows = history.data?.pages.flatMap((page) => page.data) ?? [];
  const listedItems = new Set(items.data?.map((item) => item.id));
  return (
    <ContentBox
      title="Item history"
      subtitle={`Tracked items · Last ${ITEM_HISTORY_DAYS} days`}
      defaultBackHref="/manual/logs"
      topRightContent={
        <Button
          size="icon"
          variant="outline"
          hoverText="Refresh history"
          aria-label="Refresh history"
          disabled={!enabled || history.isFetchingNextPage}
          loading={history.isRefetching || history.isLoading}
          onClick={() => void history.refetch()}
        >
          <RefreshCw className="size-5" />
        </Button>
      }
    >
      <div className="grid grid-cols-2 items-start gap-2">
        <SearchSelect
          label="Item"
          value={itemId}
          disabled={items.isPending && !itemId}
          onChange={setItemId}
          placeholder={itemId ? (rows[0]?.itemName ?? itemId) : "Any item"}
          options={[
            { value: "", label: "Any item" },
            ...(items.data ?? []).map(({ id, name }) => ({ value: id, label: name })),
          ]}
        />
        <SearchSelect
          label="Quest"
          value={questId}
          disabled={quests.isPending && !questId}
          onChange={setQuestId}
          placeholder={questId ? (rows[0]?.questName ?? questId) : "Any quest"}
          options={[
            { value: "", label: "Any quest" },
            ...questOptions(quests.data ?? []),
          ]}
        />
        {user ? (
          <Button
            variant="outline"
            className="justify-between gap-1"
            aria-label={`Clear player ${user.username}`}
            onClick={() => methods.reset()}
          >
            <span className="truncate">{user.username}</span>
            <X className="size-4 shrink-0" />
          </Button>
        ) : (
          <UserSearchSelect
            useFormMethods={methods}
            showYourself
            showAi={false}
            maxUsers={1}
            label="Search player"
          />
        )}
        <SearchSelect
          label="Event"
          value={kind ?? ""}
          onChange={(value) => setKind(ITEM_HISTORY_KINDS.find((k) => k === value))}
          placeholder="All events"
          options={[
            { value: "", label: "All events" },
            ...ITEM_HISTORY_KINDS.map((value) => ({ value, label: labels[value] })),
          ]}
        />
      </div>
      {(items.isError || quests.isError) && (
        <p role="alert" className="mt-2 text-sm">
          Some search options could not load.{" "}
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              if (items.isError) void items.refetch();
              if (quests.isError) void quests.refetch();
            }}
          >
            Try again
          </Button>
        </p>
      )}
      {!enabled ? (
        <p className="text-muted-foreground mt-3 text-sm">
          Choose an item, quest or player to investigate.
        </p>
      ) : history.isPending ? (
        <Loader explanation="Loading item history" />
      ) : (
        <>
          {history.isError && !history.isFetchNextPageError && (
            <p role="alert" className="mt-3 text-sm">
              Could not load history. Refresh to try again.
            </p>
          )}
          {!history.isError && !rows.length && (
            <p className="mt-3 text-sm">No tracked events match these filters.</p>
          )}
          {!kind && rows.length > 0 && <HistorySummary rows={rows} />}
          <div className="mt-2 divide-y">
            {rows.map((entry) => (
              <HistoryEntry
                key={entry.id}
                entry={entry}
                onFilterItem={
                  itemId || listedItems.has(entry.itemId) ? undefined : setItemId
                }
                onFilterQuest={questId ? undefined : setQuestId}
              />
            ))}
          </div>
          {history.isFetchNextPageError && (
            <p role="alert" className="mb-2 text-sm">
              Could not load older events.
            </p>
          )}
          {history.hasNextPage && (
            <Button
              variant="outline"
              disabled={history.isFetching}
              onClick={() => void history.fetchNextPage()}
            >
              {history.isFetchingNextPage
                ? "Loading…"
                : history.isFetchNextPageError
                  ? "Retry loading older events"
                  : "Load older events"}
            </Button>
          )}
        </>
      )}
    </ContentBox>
  );
}

/** Summarize only loaded, unfiltered outcomes. An offer changes no inventory. */
function HistorySummary({ rows }: { rows: Entry[] }) {
  // All tracked items in a reward entry share one roll, even across page boundaries.
  const seen = new Set<string>();
  const rolls = rows.filter(({ chance, referenceId, roll, kind, questId }) => {
    if (chance === null) return false;
    if (!referenceId || roll == null) return true;
    const key = JSON.stringify([referenceId, questId, roll, chance, kind]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const hits = rolls.filter((row) => row.kind !== "ROLL_MISS").length;
  const chance = rolls.reduce((sum, row) => sum + (row.chance ?? 0), 0);
  const units = (...kinds: Entry["kind"][]) =>
    rows.reduce((sum, row) => sum + (kinds.includes(row.kind) ? row.quantity : 0), 0);
  return (
    <div className="mt-3 text-sm">
      <p>
        <strong>
          {rows.length} event{rows.length === 1 ? "" : "s"} loaded
        </strong>{" "}
        · {units("GRANT", "REWARD", "STAFF_GRANT")} granted · {units("CONSUME")}{" "}
        consumed · {units("TRADE", "AUCTION")} traded
      </p>
      {rolls.length > 0 && (
        <p>
          {hits} of {rolls.length} loaded roll{rolls.length === 1 ? "" : "s"} succeeded
          ({formatRate((100 * hits) / rolls.length)}% vs.{" "}
          {formatRate(chance / rolls.length)}% expected). Offers require a separate
          claim.
        </p>
      )}
    </div>
  );
}

/** Keep audit IDs and exact values available without expanding every row. */
function HistoryEntry({
  entry,
  onFilterItem,
  onFilterQuest,
}: {
  entry: Entry;
  onFilterItem?: (id: string) => void;
  onFilterQuest?: (id: string) => void;
}) {
  const { questId } = entry;
  const isTransfer = entry.kind === "TRADE" || entry.kind === "AUCTION";
  return (
    <details className="py-2 text-sm break-words">
      <summary className="cursor-pointer">
        <time
          className="text-muted-foreground float-right ml-2 tabular-nums"
          dateTime={entry.createdAt.toISOString()}
        >
          {formatDateTimeShort(entry.createdAt)} UTC
        </time>
        <strong>{labels[entry.kind]}</strong> ·{" "}
        {entry.quantity !== 0 && `${entry.quantity} × `}
        {entry.itemName ?? entry.itemId}
        <span className="text-muted-foreground block">
          {entry.username ?? entry.userId}
          {entry.otherUserId && (
            <>
              {isTransfer ? " → " : " · Staff "}
              {entry.otherUsername ?? entry.otherUserId}
            </>
          )}
          {questId && <> · {entry.questName ?? questId}</>}
          {entry.chance !== null && <> · {entry.chance}% chance</>}
        </span>
      </summary>
      <div className="bg-muted mt-1 rounded p-2 break-all">
        {entry.detail && <p className="break-words">{entry.detail}</p>}
        {entry.roll !== null && <p>Roll {entry.roll}%</p>}
        <p>
          {entry.createdAt.toISOString()} · Event {entry.id}
        </p>
        <p>
          Item {entry.itemId}
          {onFilterItem && (
            <Button variant="link" size="sm" onClick={() => onFilterItem(entry.itemId)}>
              Filter by this item
            </Button>
          )}{" "}
          · Player {entry.userId}
        </p>
        {entry.otherUserId && (
          <p>
            {isTransfer ? "Recipient" : "Staff"} {entry.otherUserId}
          </p>
        )}
        {questId && (
          <p>
            Quest {questId}
            {onFilterQuest && (
              <Button variant="link" size="sm" onClick={() => onFilterQuest(questId)}>
                Filter by this quest
              </Button>
            )}
          </p>
        )}
        {entry.referenceId && <p>Reference {entry.referenceId}</p>}
      </div>
    </details>
  );
}

/** Keep rare drops visible even when one decimal place would round them to zero. */
const formatRate = (percent: number) =>
  percent > 0 && percent < 1 ? Number(percent.toPrecision(2)) : percent.toFixed(1);

/** Cloned quests can share a name, so show the end of their IDs to distinguish them. */
function questOptions(quests: { id: string; name: string }[]) {
  const counts = new Map<string, number>();
  for (const { name } of quests) counts.set(name, (counts.get(name) ?? 0) + 1);
  return quests.map(({ id, name }) => ({
    value: id,
    label: counts.get(name) === 1 ? name : `${name} · ${id.slice(-6)}`,
  }));
}

const labels = {
  ROLL_MISS: "Roll missed",
  OFFER: "Offered",
  GRANT: "Claimed",
  REWARD: "Rewarded",
  CONSUME: "Consumed",
  AUCTION: "Auction",
  TRADE: "Trade",
  SALE: "Sold",
  DELETE: "Deleted",
  PURCHASE: "Purchased",
  ADJUST: "Adjusted",
  STAFF_GRANT: "Staff grant",
} satisfies Record<Entry["kind"], string>;

type Entry = RouterOutputs["logs"]["getItemHistory"]["data"][number];
