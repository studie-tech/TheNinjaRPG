import {
  deleteUserLiveActivityForPushActivityUpdate,
  selectUserLiveActivityForPushActivityUpdate,
} from "@/queries/push";
/**
 * Server-driven Live Activity updates.
 *
 * The device starts the activity and reports a token that addresses that one activity;
 * updates then ride the same APNs connection as ordinary alerts but with
 * `apns-push-type: liveactivity` and the `.push-type.liveactivity` topic suffix, which
 * `apns.ts` derives from the push type.
 */

import * as Sentry from "@sentry/nextjs";
import { LIVE_ACTIVITY_MAX_PER_KIND, type LiveActivityKind } from "@/drizzle/constants";
import type { DrizzleClient } from "@/server/db";
import * as apns from "./apns";
import type { PushResult } from "./types";

export interface ActivityState {
  title: string;
  subtitle?: string;
  endsAt: Date;
  /** 0-1. Omitted for activities that only count down. */
  progress?: number;
}

/**
 * `content-state` must match `TNRActivityAttributes.ContentState` field for field, and
 * `endsAtEpoch` is a number on purpose: ActivityKit decodes with a stock `JSONDecoder`,
 * whose default date strategy would read a Unix timestamp as seconds since 2001.
 */
const contentState = (state: ActivityState): Record<string, unknown> => ({
  title: state.title,
  subtitle: state.subtitle ?? null,
  endsAtEpoch: Math.floor(state.endsAt.getTime() / 1000),
  progress: state.progress ?? null,
});

export const buildActivityPayload = (
  state: ActivityState,
  event: "update" | "end",
): Record<string, unknown> => ({
  aps: {
    timestamp: Math.floor(Date.now() / 1000),
    event,
    "content-state": contentState(state),
    // After this the system dims the activity as out of date rather than showing a
    // countdown that stopped being true.
    "stale-date": Math.floor(state.endsAt.getTime() / 1000),
    ...(event === "end"
      ? // Leave the finished activity up briefly so the player sees it completed.
        { "dismissal-date": Math.floor(Date.now() / 1000) + 60 }
      : {}),
  },
});

/**
 * An end delivery retires a token only once APNs accepted it or confirmed it was dead.
 * Keeping failed tokens is what leaves a transient provider failure retryable.
 */
export const activityTokensToPrune = (
  results: PushResult[],
  event: "update" | "end",
): string[] =>
  results
    .filter(
      (result) =>
        result.status === "expired" || (event === "end" && result.status === "sent"),
    )
    .map((result) => result.token);

/**
 * The distinct tokens one update addresses: at most `LIVE_ACTIVITY_MAX_PER_KIND` per
 * account, taken in the order given (newest first), and each token once however many
 * activity rows repeat it.
 */
export const activityTokensToNotify = (
  activities: { userId: string; token: string }[],
): string[] => {
  const perUser = new Map<string, number>();
  const tokens = new Set<string>();
  for (const { userId, token } of activities) {
    if (tokens.has(token)) continue;
    const count = perUser.get(userId) ?? 0;
    if (count >= LIVE_ACTIVITY_MAX_PER_KIND) continue;
    perUser.set(userId, count + 1);
    tokens.add(token);
  }
  return [...tokens];
};

/**
 * Push a new state to `userIds`' activities of this kind, newest first and capped per
 * account by `activityTokensToNotify`. Never throws; activities whose token APNs has
 * retired are deleted.
 */
export const pushActivityUpdate = async (
  client: DrizzleClient,
  userIds: string[],
  kind: LiveActivityKind,
  state: ActivityState,
  event: "update" | "end" = "update",
): Promise<void> => {
  const recipients = [...new Set(userIds)].filter(Boolean);
  if (recipients.length === 0 || !apns.isConfigured()) return;

  try {
    const activities = await selectUserLiveActivityForPushActivityUpdate(
      client,
      recipients,
      kind,
    );
    const tokens = activityTokensToNotify(activities);
    if (tokens.length === 0) return;

    const payload = buildActivityPayload(state, event);
    const results = await apns.sendBatch(
      tokens.map((token) => ({
        token,
        payload,
        pushType: "liveactivity" as const,
      })),
    );

    const gone = activityTokensToPrune(results, event);
    if (gone.length > 0) {
      await deleteUserLiveActivityForPushActivityUpdate(client, gone);
    }
  } catch (error) {
    Sentry.captureException(error, {
      level: "warning",
      tags: { source: "pushActivityUpdate", kind },
    });
  }
};
