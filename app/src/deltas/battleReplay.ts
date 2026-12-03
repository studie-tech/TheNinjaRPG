import type { InfiniteData } from "@tanstack/react-query";
import type { RouterOutputs } from "@/app/_trpc/client";

/** Merge a reread tail into chronological pages while retaining the loaded recording prefix. */
export const mergeBattleReplayTail = (
  current: BattleReplayPages,
  incoming: BattleReplayPage,
  afterVersion: number,
): BattleReplayPages | undefined => {
  if (!incoming.entries.length) return current;
  const battleId = current.pages[0]?.entries[0]?.battleId;
  if (battleId && incoming.entries.some((entry) => entry.battleId !== battleId))
    return undefined;
  const overlap = current.pages.findIndex((page) =>
    page.entries.some((entry) => entry.battleVersion > afterVersion),
  );
  const first = overlap < 0 ? Math.max(0, current.pages.length - 1) : overlap;
  const rows = new Map(
    current.pages
      .slice(first)
      .flatMap((page) =>
        page.entries.map((entry) => [
          `${entry.battleVersion}:${entry.battleRound}`,
          entry,
        ]),
      ),
  );
  for (const entry of incoming.entries)
    rows.set(`${entry.battleVersion}:${entry.battleRound}`, entry);
  const entries = [...rows.values()].sort(
    (a, b) => a.battleVersion - b.battleVersion || a.battleRound - b.battleRound,
  );
  const pages = current.pages.slice(0, first);
  const pageParams = current.pageParams.slice(0, first);
  for (let offset = 0; offset < entries.length; offset += 100) {
    const chunk = entries.slice(offset, offset + 100);
    pageParams.push(
      offset === 0 ? current.pageParams[first] : entries[offset - 1]?.battleVersion,
    );
    pages.push({
      entries: chunk,
      nextCursor:
        offset + 100 < entries.length
          ? chunk.at(-1)?.battleVersion
          : incoming.nextCursor,
    });
  }
  return { ...current, pages, pageParams };
};

/** A terminal recording is authoritative only after its chronological pages are exhausted. */
export const isBattleReplayComplete = (data: BattleReplayPages | undefined) => {
  const page = data?.pages.at(-1);
  const record = page?.entries.at(-1)?.replay;
  return page?.nextCursor === undefined && record?.kind === "step" && !!record.complete;
};

export type BattleReplayPage = RouterOutputs["combat"]["getBattleReplay"];
export type BattleReplayPages = InfiniteData<BattleReplayPage>;
