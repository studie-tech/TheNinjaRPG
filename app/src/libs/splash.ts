import { SPLASH_MAX_VISIBLE } from "@/drizzle/constants";
import type { SplashAnnouncement } from "@/drizzle/schema";
import type { SplashInput } from "@/validators/splash";

/** The board and editor receive the video link separately from the story text. */
export type SplashEntry = SplashAnnouncement & { videoUrl: string };

/** An enabled entry is visible only within its inclusive-start, exclusive-end window. */
export const isSplashActive = (
  entry: Pick<SplashAnnouncement, "enabled" | "startsAt" | "endsAt">,
  now = new Date(),
) =>
  entry.enabled &&
  (!entry.startsAt || entry.startsAt <= now) &&
  (!entry.endsAt || entry.endsAt > now);

/** Search the same editorial fields in the staff archive and the review API. */
export const matchesSplashSearch = (entry: SplashEntry, term: string) =>
  [entry.name, entry.description, entry.topicKey, entry.href, entry.videoUrl].some(
    (value) => value.toLowerCase().includes(term),
  );

/** Choose the most important live entries, keeping ties stable across refreshes. */
export const visibleSplashAnnouncements = (entries: SplashEntry[], now = new Date()) =>
  entries
    .filter((entry) => isSplashActive(entry, now))
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        b.createdAt.getTime() - a.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    )
    .slice(0, SPLASH_MAX_VISIBLE);

/** Read the next publication boundary even when the scheduled entry is outside the visible ten. */
export const nextSplashChangeAt = (entries: SplashEntry[], now = new Date()) => {
  const times = entries
    .filter((entry) => entry.enabled)
    .flatMap((entry) => [entry.startsAt, entry.endsAt])
    .filter((date): date is Date => !!date && date > now);
  return times.length
    ? new Date(Math.min(...times.map((date) => date.getTime())))
    : null;
};

/** Project SQL columns to the shared staff form and versioned review payload. */
export const splashEditable = (entry: SplashEntry): SplashInput => ({
  topicKey: entry.topicKey,
  name: entry.name,
  description: entry.description,
  image: entry.image,
  videoUrl: entry.videoUrl,
  href: entry.href,
  linkLabel: entry.linkLabel,
  priority: entry.priority,
  enabled: entry.enabled,
  startsAt: entry.startsAt?.toISOString() ?? null,
  endsAt: entry.endsAt?.toISOString() ?? null,
});
