import { forumPost, userNindo } from "@/drizzle/schema";
import { lockWithDailyTimer, runClaimedCron } from "@/libs/gamesettings";
import {
  extractContentUrls,
  LINK_CLEANER_CONCURRENCY,
  planLinkProbes,
} from "@/libs/linkCleaner";
import {
  listForumPostForGET,
  listUserNindoForGET,
  updateTableForProcessContentUrls,
} from "@/queries/cleaner";
import { drizzleDB } from "@/server/db";
import { authenticateCronRequest } from "@/server/utils/cron";
import { mapWithConcurrency } from "@/server/utils/push/batch";
import { isUrlAccessible, isWithinImgTag } from "@/server/utils/url";
import { shuffle } from "@/utils/array";

const ENDPOINT_NAME = "daily-link-cleaner";

export const GET = async (request: Request) => {
  const authError = authenticateCronRequest(request);
  if (authError) return authError;

  // Check timer
  const timerCheck = await lockWithDailyTimer(drizzleDB, ENDPOINT_NAME);

  return runClaimedCron(timerCheck, "/api/daily-link-cleaner", async () => {
    // Find all content with URLs
    const [nindos, posts] = await Promise.all([
      listUserNindoForGET(drizzleDB),
      listForumPostForGET(drizzleDB),
    ]);

    // The probe budget is spent in a fresh order each run, so links it leaves out
    // one day are reached on another.
    const items = shuffle([
      ...nindos.map((item) => ({ item, table: userNindo })),
      ...posts.map((item) => ({ item, table: forumPost })),
    ]);
    const reachability = await probeUrls(planLinkProbes(items.map(({ item }) => item)));

    await Promise.all(
      items.map(({ item, table }) => replaceUnreachableUrls(item, table, reachability)),
    );

    return Response.json(`OK`);
  });
};

/** Probe each planned link once, with bounded concurrency. */
const probeUrls = async (urls: Set<string>) => {
  const results = await mapWithConcurrency(
    [...urls],
    async (url) => {
      // Replacing a link is permanent, so one failed probe is retried before it counts.
      const isAccessible = (await isUrlAccessible(url)) || (await isUrlAccessible(url));
      return [url, isAccessible] as const;
    },
    LINK_CLEANER_CONCURRENCY,
  );
  return new Map(results);
};

/** Replace the links of `item` its probes found unreachable; unprobed links are kept. */
const replaceUnreachableUrls = async (
  item: { id: string; content: string },
  table: typeof userNindo | typeof forumPost,
  reachability: Map<string, boolean>,
) => {
  let newContent = item.content;
  for (const url of extractContentUrls(item.content)) {
    if (reachability.get(url) !== false) continue;
    // Always replace image tags first if present
    const { isImg, fullTag } = isWithinImgTag(item.content, url);
    if (isImg && fullTag) {
      newContent = newContent.replaceAll(fullTag, "[UNREACHABLE_IMG]");
    }
    // Then replace any remaining text occurrences of the URL
    newContent = newContent.replaceAll(url, "[UNREACHABLE_URL]");
  }

  // Only update if content changed
  if (newContent !== item.content) {
    await updateTableForProcessContentUrls(drizzleDB, table, newContent, item);
  }
};
