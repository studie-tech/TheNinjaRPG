import { clerkClient, type User } from "@clerk/nextjs/server";
import { nanoid } from "nanoid";
import { lockWithDailyTimer, runClaimedCron } from "@/libs/gamesettings";
import {
  deleteEmailReminderForDeleteEmailReminder as deleteEmailReminder,
  executeRowsForGET,
  insertEmailReminderForGET,
  listEmailReminderForDailySync as listEmailReminderForGET,
} from "@/queries/emailReminder";
import { clearMetaReminderData } from "@/queries/metaDeletion";
import { drizzleDB } from "@/server/db";
import { normalizeClerkProvider } from "@/server/utils/clerk";
import { authenticateCronRequest } from "@/server/utils/cron";
import { facebookReminderDecisions } from "@/server/utils/metaDeletion/clerk";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { MONTH_S, secondsFromNow } from "@/utils/time";

const ENDPOINT_NAME = "daily-emails-sync";
// Meta deletion waits out this window before its final reminder scrub.
export const maxDuration = 300;

export async function GET(request: Request) {
  const authError = authenticateCronRequest(request);
  if (authError) return authError;

  // Check timer
  const timerCheck = await lockWithDailyTimer(drizzleDB, ENDPOINT_NAME);

  return runClaimedCron(timerCheck, "/api/daily-emails-sync", async () => {
    // Fetch all the emails currently in the database
    const reminders = await listEmailReminderForGET(drizzleDB);
    const userIds = new Set(reminders.map(({ userId }) => userId));

    // Fetch recently active Clerk users page by page
    const clerk = await clerkClient();
    const allClerkUsers: User[] = [];
    let hasMoreUsers = true;
    let offset = 0;
    const limit = 500;
    const lastActiveAtAfter = secondsFromNow(-MONTH_S).getTime();
    while (hasMoreUsers) {
      const { data } = await clerk.users.getUserList({
        offset,
        orderBy: "-created_at",
        limit,
        lastActiveAtAfter,
      });
      allClerkUsers.push(...data.filter((user) => !userIds.has(user.id)));
      if (data.length < limit) {
        hasMoreUsers = false;
      } else {
        offset += limit;
      }
    }

    // A blank reminder preserves signup eligibility without restoring a pending address.
    const decisions = await facebookReminderDecisions(allClerkUsers);
    const newReminders = allClerkUsers.flatMap((user) => {
      const mail = user.primaryEmailAddress;
      const decision = decisions.get(user.id);
      if (!mail || decision === "defer") return [];
      return [
        {
          userId: user.id,
          callName: reminderName(user),
          ...(decision === "scrub"
            ? { email: "", validated: false }
            : { email: mail.emailAddress }),
          secret: nanoid(21),
          lastActivity: new Date(user.lastActiveAt ?? 0),
        },
      ];
    });

    // Every Clerk user may already be known, or none may have a primary email, in
    // which case there is nothing to insert - drizzle rejects an empty values() list.
    if (newReminders.length > 0) {
      await insertEmailReminderForGET(drizzleDB, newReminders);

      // A deletion can scrub before the INSERT commits, then lose the Clerk link
      // before retry. Recheck only copied Facebook addresses against the same snapshot.
      const copied = allClerkUsers.filter(({ id }) => decisions.get(id) === "copy");
      const copiedReminders = newReminders.filter(
        ({ userId }) => decisions.get(userId) === "copy",
      );
      const latest = await facebookReminderDecisions(copied).catch(
        async (error: unknown) => {
          // A retry skips existing rows, so undo unverified copies before releasing the timer.
          await Promise.all(
            copiedReminders.map((row) => deleteEmailReminder(drizzleDB, row)),
          );
          throw error;
        },
      );
      await Promise.all(
        copiedReminders.map((reminder) => {
          const { userId, email } = reminder;
          const decision = latest.get(userId);
          if (decision === "scrub")
            return clearMetaReminderData(drizzleDB, userId, [], [email.toLowerCase()]);
          // Undo only this insert by its fresh secret so a later sync can retry.
          if (decision === "defer") return deleteEmailReminder(drizzleDB, reminder);
          return undefined;
        }),
      );
    }

    // Update emailReminder's lastActivity with userData's updatedAt for matching userIds.
    // Only rows whose value changed are written. Idempotent, so a deadlock with the other
    // midnight crons writing UserData just reruns it.
    await retryOnDeadlock(() => executeRowsForGET(drizzleDB));

    console.log(`Total Clerk users fetched: ${allClerkUsers.length}`);

    return Response.json(`OK - Fetched ${allClerkUsers.length} users`);
  });
}

// A Clerk page can predate a completed deletion. Never copy a Facebook name
// from that snapshot into a new reminder, even if only one field still matches.
const reminderName = (user: User) => {
  if (user.username) return user.username;
  const hasFacebookName = user.externalAccounts.some(
    (account) =>
      normalizeClerkProvider(account.provider) === "facebook" &&
      ((user.firstName && user.firstName === account.firstName) ||
        (user.lastName && user.lastName === account.lastName)),
  );
  if (hasFacebookName) return null;
  return [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || null;
};
