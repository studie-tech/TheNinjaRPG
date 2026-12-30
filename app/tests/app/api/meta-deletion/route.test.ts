import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
  vi,
} from "bun:test";
import { createHmac } from "node:crypto";
import * as clerkSdk from "@clerk/nextjs/server";
import * as sentry from "@sentry/nextjs";
import { GET as syncEmails } from "@/app/api/daily-emails-sync/route";
import { GET, POST } from "@/app/api/webhooks/meta/data-deletion/route";
import { SITE_URL } from "@/drizzle/constants";
import {
  emailReminder,
  gameSetting,
  metaDeletion,
  sanctionTombstone,
} from "@/drizzle/schema";
import { env } from "@/env/server.mjs";
import * as queries from "@/queries/metaDeletion";
import * as clerk from "@/server/utils/metaDeletion/clerk";
import { processMetaDeletions } from "@/server/utils/metaDeletion/process";
import * as metaRequest from "@/server/utils/metaDeletion/request";
import { hashSanctionIdentifier } from "@/server/utils/sanctionTombstone";
import { DAY_S, MINUTE_S, secondsFromNow } from "@/utils/time";
import { afterTasks } from "../../../setup/after";
import {
  resetServerModuleStubs,
  stubCronAuth,
  stubDatabase,
} from "../../../setup/serverModules";
import { beforeStatements } from "../../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const secret = "test-app-secret";
const id = "12345678901234567";
const now = Math.floor(Date.now() / 1000);
const url = "https://untrusted.example/api/webhooks/meta/data-deletion";
const sign = (changes: Record<string, unknown> = {}) => {
  const body = Buffer.from(
    JSON.stringify({
      user_id: id,
      algorithm: "HMAC-SHA256",
      issued_at: now,
      ...changes,
    }),
  ).toString("base64url");
  return `${createHmac("sha256", secret).update(body).digest("base64url")}.${body}`;
};
const request = (value = sign()) =>
  new Request(url, {
    method: "POST",
    body: new URLSearchParams({ signed_request: value }),
  });
const original = {
  FACEBOOK_APP_SECRET: env.FACEBOOK_APP_SECRET,
  CLERK_SECRET_KEY: env.CLERK_SECRET_KEY,
};
beforeEach(() => {
  env.FACEBOOK_APP_SECRET = secret;
  env.CLERK_SECRET_KEY = "test-clerk-key";
});
afterEach(() => {
  setSystemTime();
  Object.assign(env, original);
  resetServerModuleStubs();
  vi.restoreAllMocks();
});

describe("Meta callback authentication", () => {
  it("fails closed without configuration and does not trust a request URL", async () => {
    env.FACEBOOK_APP_SECRET = undefined;
    expect((await POST(request())).status).toBe(503);
    expect((await GET(new Request(`${url}?code=invalid`))).status).toBe(404);
  });
  it("rejects malformed, tampered, stale and wrongly scoped requests before storage", async () => {
    const insert = vi.fn();
    stubDatabase({ insert });
    for (const signed of [
      "bad",
      `${sign()}x`,
      `${sign()}.extra`,
      sign({ algorithm: "SHA256" }),
      sign({ issued_at: now + 600 }),
      sign({ issued_at: now - 8 * DAY_S }),
      sign({ user_id: 123 }),
      sign({ user_id: "not-an-id" }),
    ]) {
      expect((await POST(request(signed))).status).toBe(401);
    }
    const form = new FormData();
    form.append("signed_request", sign());
    form.append("signed_request", sign());
    expect((await POST(new Request(url, { method: "POST", body: form }))).status).toBe(
      400,
    );
    expect(insert).not.toHaveBeenCalled();
  });
  it("cancels a chunked form that exceeds 16 KiB even without a length header", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(16384));
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    const form = new Request(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    expect((await POST(form)).status).toBe(413);
    expect(cancel).toHaveBeenCalled();
  });
  it("does not acknowledge or schedule an unsaved request", async () => {
    stubDatabase({
      insert: () => {
        throw new Error(id);
      },
    });
    const tasks: Array<() => unknown> = [];
    const response = await afterTasks.run(tasks, () => POST(request()));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(id);
    expect(tasks).toHaveLength(0);
  });
  it("claims the accepted job without reading the queue or guessing its retry count", async () => {
    const report = vi.spyOn(sentry, "captureException").mockReturnValue("test");
    const remove = vi
      .spyOn(clerk, "removeFacebookLogin")
      .mockRejectedValue(new Error(id));
    const findMany = vi.fn();
    const claim = vi.fn().mockResolvedValue({ rowsAffected: 1 });
    stubDatabase({
      insert: () => ({ values: () => ({ onDuplicateKeyUpdate: vi.fn() }) }),
      query: { metaDeletion: { findMany } },
      update: () => ({ set: () => ({ where: claim }) }),
    });
    const tasks: Array<() => unknown> = [];
    const response = await afterTasks.run(tasks, () => POST(request()));
    const { confirmation_code } = (await response.json()) as {
      confirmation_code: string;
    };
    expect(claim).not.toHaveBeenCalled();
    for (const task of tasks) await task();
    expect(findMany).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(id, new Date(now * 1000));
    expect(report).toHaveBeenCalledWith(
      new Error("Facebook data deletion needs a retry"),
      {
        tags: { task: "meta-deletion" },
        extra: { receiptPrefix: confirmation_code.slice(0, 12) },
      },
    );
  });
});

describe("public Meta receipts", () => {
  const code = "abcdef012345".padEnd(64, "9");
  const link = new Request(`${url}?code=${code}`);

  it("shows a mobile receipt and shares only the support prefix by email", async () => {
    const findFirst = vi.fn().mockResolvedValue({ attempts: 3, completedAt: null });
    stubDatabase({ query: { metaDeletion: { findFirst } } });
    const response = await GET(link);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    const page = new DOMParser().parseFromString(await response.text(), "text/html");
    expect(
      page.querySelector('meta[name="viewport"]')?.getAttribute("content"),
    ).toContain("width=device-width");
    expect(page.querySelector("main")?.textContent).toContain("Delayed");
    expect(page.querySelector("code")?.textContent).toBe(code);
    expect(page.querySelector("script")).toBeNull();
    const mail = page.querySelector('a[href^="mailto:"]')?.getAttribute("href");
    expect(mail).toContain("contact@theninja-rpg.com");
    expect(mail).toEndWith(code.slice(0, 12));
  });

  it("offers help without reflecting invalid codes or lookup failures", async () => {
    const findFirst = vi.fn().mockRejectedValue(new Error(id));
    stubDatabase({ query: { metaDeletion: { findFirst } } });
    const invalid = await GET(new Request(`${url}?code=<script>bad</script>`));
    expect(invalid.status).toBe(404);
    const missing = await invalid.text();
    expect(missing).not.toContain("<script>");
    expect(missing).toContain("mailto:contact@theninja-rpg.com");
    expect(findFirst).not.toHaveBeenCalled();
    const error = await GET(link);
    expect(error.status).toBe(503);
    const html = await error.text();
    expect(html).toContain("Refresh status");
    expect(html).not.toContain(id);
  });
});

it("claims due work even when receipt cleanup fails and sanitizes the error", async () => {
  const report = vi.spyOn(sentry, "captureException").mockReturnValue("test");
  vi.spyOn(queries, "pruneMetaReceipts").mockRejectedValue(new Error(id));
  const claim = vi.fn().mockResolvedValue({ rowsAffected: 0 });
  stubDatabase({
    query: { metaDeletion: { findMany: async () => [{ code: "due" }] } },
    update: () => ({ set: () => ({ where: claim }) }),
  });
  await processMetaDeletions();
  expect(claim).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledWith(new Error("Facebook receipt cleanup failed"), {
    tags: { task: "meta-deletion" },
  });
});

describeWithDatabase("durable Meta requests", () => {
  beforeEach(async () => {
    await getTestDatabase();
    await resetTables(metaDeletion, sanctionTombstone);
    vi.spyOn(sentry, "captureException").mockReturnValue("test");
  });
  const accept = async (value = sign()) => {
    const tasks: Array<() => unknown> = [];
    const response = await afterTasks.run(tasks, () => POST(request(value)));
    expect(response.status).toBe(200);
    const data = (await response.json()) as { url: string; confirmation_code: string };
    expect(data.confirmation_code).toMatch(/^[a-f0-9]{64}$/);
    expect(data.url).toBe(
      `${SITE_URL}/api/webhooks/meta/data-deletion?code=${data.confirmation_code}`,
    );
    expect(data.url).not.toContain(id);
    return {
      link: new Request(data.url),
      run: async () => {
        for (const task of tasks) await task();
      },
    };
  };
  it("deduplicates concurrent deliveries, removes only the target hash and discards the queued ID", async () => {
    const db = await getTestDatabase();
    const other = hashSanctionIdentifier("oauth", `discord:${id}`);
    await db.insert(sanctionTombstone).values({
      userId: "user_prior",
      sourceId: "mod",
      sanction: "BAN",
      sanctionEndsAt: new Date(),
      accountHashes: [other, hashSanctionIdentifier("oauth", `facebook:${id}`)],
    });
    const lookup = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json([]));
    const a = await accept();
    const b = await accept();
    expect(b.link.url).toBe(a.link.url);
    const pending = await GET(a.link);
    expect(pending.headers.get("cache-control")).toContain("no-store");
    expect(await pending.text()).toContain("Received");
    const rows = await db.select().from(metaDeletion);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.encryptedId).toBeTruthy();
    expect(JSON.stringify(rows)).not.toContain(id);
    await Promise.all([a.run(), b.run()]);
    await (await accept()).run();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(await (await GET(a.link)).text()).toContain("Complete.");
    expect((await db.select().from(metaDeletion))[0]?.encryptedId).toBeNull();
    expect((await db.select().from(sanctionTombstone))[0]?.accountHashes).toEqual([
      other,
    ]);
    await db.update(metaDeletion).set({ completedAt: new Date(0) });
    await processMetaDeletions();
    expect((await GET(a.link)).status).toBe(404);
  });
  it("finishes a slow receipt and leaves the next one unclaimed", async () => {
    const db = await getTestDatabase();
    await accept();
    await accept(sign({ user_id: "54321" }));
    vi.spyOn(clerk, "removeFacebookLogin").mockImplementation(async () => {
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    });
    await processMetaDeletions();
    const rows = await db.select().from(metaDeletion);
    expect(rows.map((r) => r.attempts).sort()).toEqual([0, 1]);
    expect(rows.filter((r) => r.completedAt)).toHaveLength(1);
  });
  it("defers manual review for a day and alerts staff on each review", async () => {
    const db = await getTestDatabase();
    // Hold the application clock behind MySQL to exercise the immediate claim.
    setSystemTime(new Date(now * 1000));
    const remove = vi.spyOn(clerk, "removeFacebookLogin").mockResolvedValue("review");
    const a = await accept();
    await a.run();
    const [row] = await db.select().from(metaDeletion);
    expect(row?.nextAttemptAt.getTime()).toBe(Date.now() + DAY_S * 1000);
    expect(row?.leaseId).toBeNull();
    expect(row?.encryptedId).toBeTruthy();
    await (await accept()).run();
    await processMetaDeletions();
    expect(remove).toHaveBeenCalledTimes(1);
    await db.update(metaDeletion).set({ nextAttemptAt: new Date(0) });
    await processMetaDeletions();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(sentry.captureException).toHaveBeenCalledTimes(2);
  });
  const linkedEmail = "facebook@example.com";
  const linkedUser = {
    id: "user_test",
    created_at: 1000,
    updated_at: 2000,
    first_name: null,
    last_name: null,
    has_image: false,
    image_url: "",
    email_addresses: [
      {
        email_address: linkedEmail,
        linked_to: [],
        verification: { strategy: "from_oauth_facebook", status: "verified" },
      },
    ],
    external_accounts: [
      {
        id: "eac_fb",
        provider: "oauth_facebook",
        provider_user_id: id,
        created_at: now * 1000 - 1,
        email_address: linkedEmail,
      },
    ],
  };
  it("stops delivery before the owner can replace their email and disconnect during review", async () => {
    const db = await getTestDatabase();
    await resetTables(emailReminder, gameSetting);
    await db.insert(emailReminder).values({
      userId: linkedUser.id,
      email: linkedEmail.toUpperCase(),
      secret: "test",
    });
    const calls = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected Clerk request"))
      .mockResolvedValueOnce(Response.json([linkedUser]))
      .mockResolvedValueOnce(Response.json([]));
    const a = await accept();
    await a.run();
    expect(calls).toHaveBeenCalledTimes(1);
    const rows = await db.select().from(emailReminder);
    expect(rows).toMatchObject([
      { userId: linkedUser.id, email: "", validated: false, disabled: false },
    ]);
    expect(await (await GET(a.link)).text()).toContain("Received");

    setSystemTime(secondsFromNow(DAY_S + MINUTE_S));
    await processMetaDeletions();
    expect(calls).toHaveBeenCalledTimes(2);
    expect(await (await GET(a.link)).text()).toContain("Complete.");
    expect(await db.select().from(emailReminder)).toEqual(rows);
  });
  const raceFirstSync = async (
    snapshot: "complete" | "missing timestamp" | "unreadable receipt" | "failed read",
  ) => {
    const db = await getTestDatabase();
    await resetTables(emailReminder, gameSetting);
    stubCronAuth(() => null);
    const other = {
      userId: "user_other",
      email: linkedEmail,
      secret: "other",
      disabled: true,
    };
    await db.insert(emailReminder).values(other);
    const data = [
      {
        id: "user_independent",
        externalAccounts: [],
        primaryEmailAddress: { emailAddress: "independent@example.com" },
      },
      {
        id: linkedUser.id,
        createdAt: linkedUser.created_at,
        raw: snapshot === "missing timestamp" ? undefined : linkedUser,
        externalAccounts: [
          { id: "eac_fb", provider: "oauth_facebook", providerUserId: id },
        ],
        primaryEmailAddress: {
          emailAddress: linkedEmail,
          verification: { strategy: "from_oauth_facebook", status: "verified" },
        },
      },
    ];
    vi.spyOn(clerkSdk, "clerkClient").mockResolvedValue({
      users: { getUserList: vi.fn().mockResolvedValue({ data }) },
    } as unknown as Awaited<ReturnType<typeof clerkSdk.clerkClient>>);
    const calls = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected Clerk request"))
      .mockResolvedValueOnce(Response.json([linkedUser]))
      .mockResolvedValueOnce(Response.json([]));

    // The worker scrubs after the sync reads pending receipts but before its INSERT.
    const deleteDuringSync = async () => {
      const job = await accept();
      await job.run();
      if (snapshot === "unreadable receipt") {
        vi.spyOn(metaRequest, "decryptMetaIdentifier").mockImplementationOnce(() => {
          throw new Error("Receipt unreadable during sync");
        });
      } else if (snapshot === "failed read") {
        vi.spyOn(queries, "listPendingMetaIdentifiers").mockRejectedValueOnce(
          new Error("Receipt query failed"),
        );
      }
    };
    stubDatabase(
      beforeStatements(db, emailReminder, [deleteDuringSync], {
        operations: ["insert"],
      }),
    );
    const response = await syncEmails(
      new Request("https://example.com/api/daily-emails-sync"),
    );
    expect(response.status).toBe(snapshot === "failed read" ? 500 : 200);
    expect(calls).toHaveBeenCalledTimes(1);

    setSystemTime(secondsFromNow(11 * MINUTE_S));
    await processMetaDeletions();
    expect(calls).toHaveBeenCalledTimes(2);
    expect((await db.query.metaDeletion.findFirst())?.completedAt).toBeInstanceOf(Date);
    const rows = await db.select().from(emailReminder);
    expect(rows).toContainEqual(expect.objectContaining(other));
    expect(rows).toContainEqual(
      expect.objectContaining({
        userId: "user_independent",
        email: "independent@example.com",
      }),
    );
    return rows.filter(({ userId }) => userId === linkedUser.id);
  };
  it("scrubs a first sync racing deletion even if the owner disconnects before retry", async () => {
    expect(await raceFirstSync("complete")).toMatchObject([
      { userId: linkedUser.id, email: "", validated: false, disabled: false },
    ]);
  });
  it.each(["missing timestamp", "unreadable receipt", "failed read"] as const)(
    "undoes only the uncertain first sync insert before disconnect (%s)",
    async (snapshot) => {
      expect(await raceFirstSync(snapshot)).toEqual([]);
    },
  );
  it("scrubs a late daily sync insert before unlinking and completing the receipt", async () => {
    const db = await getTestDatabase();
    await resetTables(emailReminder, gameSetting);
    await db.insert(gameSetting).values({
      id: "sync",
      name: "daily-emails-sync",
      time: new Date(),
    });
    const email = "obsolete@example.com";
    const user = {
      id: "user_test",
      created_at: 1000,
      updated_at: 2000,
      first_name: null,
      last_name: null,
      has_image: false,
      image_url: "",
      email_addresses: [{ email_address: "current@example.com", linked_to: [] }],
      external_accounts: [
        {
          id: "eac_fb",
          provider: "oauth_facebook",
          provider_user_id: id,
          created_at: now * 1000 - 1,
          email_address: email,
        },
      ],
    };
    const calls = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected Clerk request"))
      .mockResolvedValueOnce(Response.json([user]))
      .mockResolvedValueOnce(Response.json([user]))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json([]));
    const a = await accept();
    await a.run();
    expect(calls).toHaveBeenCalledTimes(1);
    expect(await (await GET(a.link)).text()).toContain("Received");
    expect(sentry.captureException).not.toHaveBeenCalled();

    // The sync read this address before Clerk removed it, then wrote it after the scrub.
    await db.insert(emailReminder).values({ userId: user.id, email, secret: "test" });
    setSystemTime(secondsFromNow(11 * MINUTE_S));
    await processMetaDeletions();
    expect(calls.mock.calls[2]?.[0]).toEndWith("/external_accounts/eac_fb");
    expect(await (await GET(a.link)).text()).toContain("Complete.");
    const [row] = await db.select().from(emailReminder);
    expect(row).toMatchObject({ userId: user.id, email: "", validated: false });
  });
  it("retries a failed lookup through the cleaner without claiming success", async () => {
    const db = await getTestDatabase();
    const lookup = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected Clerk request"))
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json([]));
    const a = await accept();
    await a.run();
    await processMetaDeletions();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(await (await GET(a.link)).text()).toContain("Received");
    await db.update(metaDeletion).set({ nextAttemptAt: new Date(0) });
    await processMetaDeletions();
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(await (await GET(a.link)).text()).toContain("Complete.");
  });
});
