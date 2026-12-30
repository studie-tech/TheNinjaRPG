import type { User } from "@clerk/nextjs/server";
import { z } from "zod";
import { env } from "@/env/server.mjs";
import { findGameSettingByName } from "@/queries/gamesettings";
import {
  clearMetaReminderData,
  listPendingMetaIdentifiers,
} from "@/queries/metaDeletion";
import { drizzleDB } from "@/server/db";
import { normalizeClerkProvider } from "@/server/utils/clerk";
import { metaQueueKey } from "@/server/utils/metaDeletion/request";
import { decryptToken } from "@/server/utils/tokenEncryption";
import { MINUTE_S, secondsFromNow } from "@/utils/time";

const linkTimestamp = z.number().int().positive();

// The SDK's user list lacks provider_user_id filtering. The raw account also
// includes created_at, needed to protect a subsequent Facebook authorization.
const userSchema = z.object({
  id: z.string().regex(/^user_[A-Za-z0-9]+$/),
  created_at: z.number(),
  updated_at: z.number(),
  username: z.string().nullish(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  has_image: z.boolean(),
  image_url: z.string(),
  email_addresses: z.array(
    z.object({
      email_address: z.string().min(1),
      verification: z
        .object({ strategy: z.string().nullish(), status: z.string().nullish() })
        .nullish(),
      linked_to: z.array(z.object({ id: z.string() })),
    }),
  ),
  external_accounts: z.array(
    z.object({
      id: z.string(),
      external_account_id: z.string().nullish(),
      identification_id: z.string().nullish(),
      provider: z.string(),
      provider_user_id: z.string(),
      created_at: z.unknown().optional(),
      email_address: z.string().nullish(),
      first_name: z.string().nullish(),
      last_name: z.string().nullish(),
      image_url: z.string().nullish(),
    }),
  ),
});

const clerkRequest = async (
  path: string,
  method = "GET",
  body?: Record<string, null>,
) => {
  if (!env.CLERK_SECRET_KEY) throw new Error("Clerk is not configured");
  const response = await fetch(`https://api.clerk.com/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.CLERK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  // Only successful lookups consume a response body.
  if (!response.ok || method !== "GET") {
    await response.body?.cancel().catch(() => undefined);
  }
  if (!response.ok) throw new Error("Clerk request failed");
  return response;
};

// Meta gives only the second. A link from that same second may be a reconnection.
const predatesRequest = (createdAt: number, issuedAt: Date) =>
  createdAt < issuedAt.getTime();

/** Only match the Facebook authorization covered by this deletion request. */
const lookup = async (id: string, issuedAt: Date) => {
  const query = new URLSearchParams({
    provider: "oauth_facebook",
    provider_user_id: id,
    limit: "2",
  });
  const result = await clerkRequest(`users?${query}`);
  const [user] = z
    .array(userSchema)
    .max(1)
    .parse(await result.json());
  if (!user) return null;
  const matches = user.external_accounts.filter(
    (a) =>
      normalizeClerkProvider(a.provider) === "facebook" && a.provider_user_id === id,
  );
  const account = matches[0];
  if (!account || matches.length !== 1) throw new Error("Unexpected Clerk match");
  if (!predatesRequest(linkTimestamp.parse(account.created_at), issuedAt)) return null;
  return { user, account };
};

/** Clerk can retain provider links after a separate email verification. */
const dependsOnFacebook = (
  verification: { strategy?: string | null; status?: string | null } | null | undefined,
  links: { id: string }[],
  accountIds: (string | null | undefined)[],
) => {
  const strategy = verification?.strategy;
  if (strategy === "oauth_facebook" || strategy === "from_oauth_facebook") return true;
  if (
    verification?.status === "verified" &&
    (strategy === "email_code" || strategy === "email_link")
  )
    return false;
  return links.some(({ id }) => accountIds.includes(id));
};

/** First sync can occur during review, before a reminder exists to scrub. */
export const facebookReminderDecisions = async (users: User[]) => {
  const candidates = new Map<string, { user: User; accountId: string }>();
  for (const user of users) {
    const mail = user.primaryEmailAddress;
    if (!mail) continue;
    for (const account of user.externalAccounts) {
      if (
        normalizeClerkProvider(account.provider) === "facebook" &&
        dependsOnFacebook(mail.verification, mail.linkedTo ?? [], [
          account.identificationId,
          account.id,
          account.externalAccountId,
        ])
      )
        candidates.set(account.providerUserId, { user, accountId: account.id });
    }
  }

  const decisions = new Map<string, "scrub" | "defer">();
  let unreadable = false;
  if (candidates.size) {
    const pending = await listPendingMetaIdentifiers(drizzleDB);
    for (const { code, encryptedId, issuedAt } of pending) {
      let providerId: string;
      try {
        if (!encryptedId) throw new Error("Missing pending ID");
        providerId = decryptToken(encryptedId, metaQueueKey(code));
      } catch {
        // The worker reports unreadable jobs. Retry only uncertain signups
        // next sync instead of permanently suppressing unrelated addresses.
        unreadable = true;
        continue;
      }
      const candidate = candidates.get(providerId);
      if (!candidate || !predatesRequest(candidate.user.createdAt, issuedAt)) continue;
      const { user, accountId } = candidate;
      // Clerk exposes the link timestamp only on the raw account. An older
      // user can reconnect, so the user's creation date alone cannot justify a scrub.
      const raw = user.raw?.external_accounts?.find(({ id }) => id === accountId);
      const linked = linkTimestamp.safeParse(
        raw && "created_at" in raw && raw.created_at,
      );
      if (!linked.success) {
        if (!decisions.has(user.id)) decisions.set(user.id, "defer");
      } else if (predatesRequest(linked.data, issuedAt)) {
        decisions.set(user.id, "scrub");
      }
    }
    if (unreadable) {
      for (const { user } of candidates.values())
        if (!decisions.has(user.id)) decisions.set(user.id, "defer");
    }
  }
  return decisions;
};

/** A daily sync can still insert a removed address from an earlier Clerk page.
 * Read its claim before scrubbing because a failed sync can release it after inserting.
 * Allow twice the route's five-minute execution limit for clock skew and writes in flight.
 */
const scrubReminders = async (
  userId: string,
  copiedNames: string[],
  obsoleteEmails: string[],
) => {
  const sync = obsoleteEmails.length
    ? await findGameSettingByName(drizzleDB, "daily-emails-sync")
    : undefined;
  const needsRetry = sync && sync.time >= secondsFromNow(-10 * MINUTE_S);
  if (copiedNames.length || obsoleteEmails.length)
    await clearMetaReminderData(drizzleDB, userId, copiedNames, obsoleteEmails);
  return needsRetry;
};

/** Remove Facebook-sourced fields before unlinking so a retry can still find the owner.
 * The game character, independently verified addresses and other providers stay intact.
 */
export const removeFacebookLogin = async (id: string, issuedAt: Date) => {
  const match = await lookup(id, issuedAt);
  if (!match) return;
  const { user, account } = match;
  const externalId = account.external_account_id ?? account.id;
  if (!/^eac_[A-Za-z0-9]+$/.test(externalId))
    throw new Error("Missing external account ID");

  const path = `users/${user.id}`;
  // Clerk can rehost a social signup photo under a different URL. Only infer
  // that origin on an untouched, single-provider signup. Replacing an email
  // during review changes updated_at and loses that evidence.
  const signupPhoto =
    user.external_accounts.length === 1 &&
    !!account.image_url &&
    user.created_at === account.created_at &&
    user.updated_at === user.created_at;
  const removePhoto =
    user.has_image && (user.image_url === account.image_url || signupPhoto);

  const names: Record<string, null> = {};
  if (user.first_name && user.first_name === account.first_name)
    names.first_name = null;
  if (user.last_name && user.last_name === account.last_name) names.last_name = null;

  // Daily sync stores the signup name once. It may predate edits to either
  // Clerk name, so match the provider's original pair as well as today's copy.
  const callNames: string[] = [];
  if (account.first_name || account.last_name)
    callNames.push(`${account.first_name ?? null} ${account.last_name ?? null}`);
  if (Object.keys(names).length) callNames.push(`${user.first_name} ${user.last_name}`);
  // A disconnect during review loses the Clerk match, so scrub dependent
  // addresses while their source is still known, including linked aliases.
  const dependent = user.email_addresses.filter(({ verification, linked_to }) =>
    dependsOnFacebook(verification, linked_to, [
      account.identification_id,
      account.id,
      externalId,
    ]),
  );
  const obsoleteEmails = dependent.map(({ email_address }) =>
    email_address.toLowerCase(),
  );
  const email = account.email_address?.toLowerCase();
  if (
    email &&
    !user.email_addresses.some(
      (address) => address.email_address.toLowerCase() === email,
    )
  )
    obsoleteEmails.push(email);
  const copiedNames = callNames.filter((name) => name !== user.username);
  // Preserve the name and link for a retry if either cleanup fails.
  const [retryAfterSync] = await Promise.all([
    scrubReminders(user.id, copiedNames, obsoleteEmails),
    removePhoto ? clerkRequest(`${path}/profile_image`, "DELETE") : undefined,
  ]);
  if (Object.keys(names).length) await clerkRequest(path, "PATCH", names);
  if (retryAfterSync) return "retry" as const;

  if (dependent.length) return "review" as const;

  await clerkRequest(`${path}/external_accounts/${externalId}`, "DELETE");
  if (await lookup(id, issuedAt)) {
    throw new Error("Facebook connection still present");
  }
};
