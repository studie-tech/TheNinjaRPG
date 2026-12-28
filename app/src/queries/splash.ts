import { desc, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { SplashAnnouncement } from "@/drizzle/schema";
import { actionLog, notification, splashAnnouncement } from "@/drizzle/schema";
import type { SplashEntry } from "@/libs/splash";
import { splashVideoLink } from "@/libs/splashVideo";
import type { DrizzleClient } from "@/server/db";
import { calculateContentDiff } from "@/utils/diff";
import type { SplashInput } from "@/validators/splash";

/** Read live candidates or the complete editorial archive in one round trip. */
export const listSplashEntries = (
  client: DrizzleClient,
  enabledOnly = false,
  ids?: string[],
) =>
  client
    .select()
    .from(splashAnnouncement)
    .where(
      ids
        ? inArray(splashAnnouncement.id, ids)
        : enabledOnly
          ? eq(splashAnnouncement.enabled, true)
          : undefined,
    )
    .orderBy(
      desc(splashAnnouncement.priority),
      desc(splashAnnouncement.createdAt),
      splashAnnouncement.id,
    )
    .then((rows) => rows.map(readEntry));

/** Load an individual announcement for authorization and content-review version checks. */
export const findSplashEntry = async (client: DrizzleClient, id: string) => {
  const row = await client.query.splashAnnouncement.findFirst({
    where: eq(splashAnnouncement.id, id),
  });
  return row && readEntry(row);
};

/** Find a reserved editorial topic, including topics staff have disabled. */
export const findSplashTopic = (client: DrizzleClient, topicKey: string) =>
  client.query.splashAnnouncement.findFirst({
    where: eq(splashAnnouncement.topicKey, topicKey),
  });

/** Create a complete, validated announcement with an immutable topic identity. */
export const insertSplashEntry = (
  client: DrizzleClient,
  id: string,
  data: SplashInput,
) => client.insert(splashAnnouncement).values({ id, ...columnValues(data) });

/** Remove an announcement by identity for editorial deletion or creation rollback. */
export const deleteSplashEntry = (client: DrizzleClient, id: string) =>
  client.delete(splashAnnouncement).where(eq(splashAnnouncement.id, id));

/** Save one entry without replacing neighboring announcements or their enabled states. */
export const updateSplashEntry = (
  client: DrizzleClient,
  id: string,
  data: SplashInput,
) =>
  client
    .update(splashAnnouncement)
    .set({ ...columnValues(data), updatedAt: new Date() })
    .where(eq(splashAnnouncement.id, id));

/** Enable/disable atomically without overwriting a concurrent content edit. */
export const setSplashEntryEnabled = (
  client: DrizzleClient,
  id: string,
  enabled: boolean,
) =>
  client
    .update(splashAnnouncement)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(splashAnnouncement.id, id));

/** Preserve the authored content diff and actor in the manual content audit log. */
export const logSplashUpdate = (
  client: DrizzleClient,
  userId: string,
  id: string,
  before: Partial<SplashInput>,
  after: Partial<SplashInput>,
  operation: "Update" | "Delete" = "Update",
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId,
    tableName: "splashAnnouncement",
    relatedId: id,
    relatedMsg: `${operation}: ${after.name ?? before.name ?? id}`,
    changes:
      operation === "Delete"
        ? [`Deleted: ${JSON.stringify(before)}`]
        : calculateContentDiff(before, after),
  });

/** Recent announcements give the daily reviewer verified release/event context. */
export const listSplashAnnouncements = (client: DrizzleClient) =>
  client
    .select({ content: notification.content, createdAt: notification.createdAt })
    .from(notification)
    .orderBy(desc(notification.createdAt))
    .limit(12);

/** Match authored names across enabled and disabled entries for proposal duplicate checks. */
export const findSplashNames = (client: DrizzleClient, names: string[]) =>
  client
    .select({ name: splashAnnouncement.name })
    .from(splashAnnouncement)
    .where(inArray(splashAnnouncement.name, names));

/** Only the final, canonical video link belongs to the player. Leave other text intact. */
const readEntry = (row: SplashAnnouncement): SplashEntry => {
  const link = splashVideoLink.exec(row.description);
  return {
    ...row,
    description: link ? row.description.slice(0, link.index) : row.description,
    videoUrl: link?.[1] ?? "",
  };
};

const columnValues = ({ videoUrl, description, ...data }: SplashInput) => ({
  ...data,
  description: videoUrl
    ? `${description}\n\n[Watch on YouTube](${videoUrl})`
    : description,
  startsAt: data.startsAt ? new Date(data.startsAt) : null,
  endsAt: data.endsAt ? new Date(data.endsAt) : null,
});
