import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as clerk from "@clerk/nextjs/server";
import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { GET } from "@/app/api/daily-emails-sync/route";
import * as gamesettings from "@/libs/gamesettings";
import { prepareMetaDeletion } from "@/server/utils/metaDeletion/request";
import { timerClaimFixture } from "../../../setup/gameTimers";
import {
  resetServerModuleStubs,
  stubCronAuth,
  stubDatabase,
} from "../../../setup/serverModules";

const cronRequest = () => new Request("https://example.com/api/daily-emails-sync");

/** Answer the Clerk user listing with one page of users. */
const clerkUsers = (data: object[]) =>
  vi.spyOn(clerk, "clerkClient").mockResolvedValue({
    users: {
      getUserList: vi.fn().mockResolvedValue({ data, totalCount: data.length }),
    },
  } as unknown as Awaited<ReturnType<typeof clerk.clerkClient>>);

describe("daily-emails-sync cron", () => {
  const execute = vi.fn();
  const insert = vi.fn();
  const pending = vi.fn();
  const release = vi.fn();
  const handleError = vi.fn();

  beforeEach(() => {
    for (const mock of [execute, insert, release, handleError]) mock.mockReset();
    pending.mockReset().mockResolvedValue([]);
    stubCronAuth(() => null);
    stubDatabase({
      query: {
        metaDeletion: { findMany: pending },
        emailReminder: { findMany: vi.fn().mockResolvedValue([{ userId: "known" }]) },
      },
      insert,
      execute,
    });
    vi.spyOn(gamesettings, "lockWithDailyTimer").mockResolvedValue({
      ...timerClaimFixture(),
      release,
      isNewDay: true,
      prevTime: new Date(0),
      prevValue: 0,
      response: Response.json("Ready"),
    });
    vi.spyOn(gamesettings, "handleEndpointError").mockImplementation(async (cause) => {
      handleError(cause);
      return new Response("error", { status: 500 });
    });
    // Clerk has no users that are not already known, so nothing is inserted.
    clerkUsers([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetServerModuleStubs();
  });

  it("retries the lastActivity sync when it loses a deadlock", async () => {
    execute
      .mockRejectedValueOnce(
        new Error("Failed query", {
          cause: new Error("Deadlock found when trying to get lock (errno 1213)"),
        }),
      )
      .mockResolvedValueOnce({ rowsAffected: 1 });

    const response = await GET(cronRequest());

    expect(response.status).toBe(200);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(handleError).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("records unknown Clerk users that have a primary email", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    insert.mockReturnValue({ values });
    execute.mockResolvedValue({ rowsAffected: 0 });
    clerkUsers([
      {
        id: "known",
        username: "k",
        firstName: null,
        lastName: null,
        primaryEmailAddress: { emailAddress: "k@example.com" },
        lastActiveAt: 1000,
      },
      {
        id: "named",
        username: "ninja",
        firstName: "A",
        lastName: "B",
        externalAccounts: [{ provider: "facebook", firstName: "A", lastName: "B" }],
        primaryEmailAddress: { emailAddress: "ninja@example.com" },
        lastActiveAt: 2000,
      },
      {
        id: "unnamed",
        username: null,
        firstName: "Ada",
        lastName: "Lee",
        externalAccounts: [
          { provider: "google", firstName: "Ada", lastName: "Lee" },
          { provider: "facebook", firstName: "Grace", lastName: "Kim" },
        ],
        primaryEmailAddress: { emailAddress: "ada@example.com" },
        lastActiveAt: 3000,
      },
      {
        id: "facebook",
        username: null,
        firstName: "Grace",
        lastName: "Lee",
        externalAccounts: [
          { provider: "oauth_facebook", firstName: "Grace", lastName: "Kim" },
        ],
        primaryEmailAddress: { emailAddress: "grace@example.com" },
        lastActiveAt: 3500,
      },
      {
        id: "noEmail",
        username: "x",
        firstName: null,
        lastName: null,
        primaryEmailAddress: null,
        lastActiveAt: 4000,
      },
    ]);

    expect((await GET(cronRequest())).status).toBe(200);

    expect(pending).not.toHaveBeenCalled();
    expect(values).toHaveBeenCalledTimes(1);
    expect(values.mock.calls[0]?.[0]).toEqual([
      {
        userId: "named",
        callName: "ninja",
        email: "ninja@example.com",
        secret: expect.any(String),
        lastActivity: new Date(2000),
      },
      {
        userId: "unnamed",
        callName: "Ada Lee",
        email: "ada@example.com",
        secret: expect.any(String),
        lastActivity: new Date(3000),
      },
      {
        userId: "facebook",
        callName: null,
        email: "grace@example.com",
        secret: expect.any(String),
        lastActivity: new Date(3500),
      },
    ]);
  });

  it("preserves signup eligibility without copying a Facebook address under review", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    insert.mockReturnValue({ values });
    execute.mockResolvedValue({ rowsAffected: 0 });
    const signup = (id: string, strategy: string) => ({
      id,
      createdAt: 1000,
      raw: { external_accounts: [{ id: "idn_fb", created_at: 1000 }] },
      externalAccounts: [
        {
          id: "idn_fb",
          provider: "oauth_facebook",
          providerUserId: id,
          externalAccountId: "eac_fb",
        },
      ],
      primaryEmailAddress: {
        emailAddress: `${id}@example.com`,
        linkedTo: strategy === "from_oauth_facebook" ? [] : [{ id: "eac_fb" }],
        verification: { strategy, status: "verified" },
      },
    });
    clerkUsers([
      signup("123", "from_oauth_facebook"),
      signup("124", "from_oauth_facebook"),
      signup("125", "email_link"),
      signup("126", "unknown"),
    ]);
    pending.mockResolvedValue(
      ["123", "125", "126"].map((user_id) =>
        prepareMetaDeletion({ user_id, issued_at: 1000, algorithm: "HMAC-SHA256" }),
      ),
    );

    expect((await GET(cronRequest())).status).toBe(200);
    expect(pending).toHaveBeenCalledTimes(1);
    expect(values.mock.calls[0]?.[0]).toMatchObject([
      { userId: "123", email: "", validated: false },
      { userId: "124", email: "124@example.com" },
      { userId: "125", email: "125@example.com" },
      { userId: "126", email: "", validated: false },
    ]);
  });

  it("keeps a Facebook login created during or after the pending request second", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    insert.mockReturnValue({ values });
    execute.mockResolvedValue({ rowsAffected: 0 });
    const issued = 1_000_000;
    const signup = (id: string, createdAt: number, linkedAt?: number) => ({
      id,
      createdAt,
      raw: {
        external_accounts: [
          { id: "other", created_at: createdAt },
          { id: "fb", created_at: linkedAt },
        ],
      },
      externalAccounts: [{ id: "fb", provider: "facebook", providerUserId: id }],
      primaryEmailAddress: {
        emailAddress: `${id}@example.com`,
        verification: { strategy: "oauth_facebook" },
      },
    });
    const users = [
      signup("123", 1000, issued - 1),
      signup("124", 1000, issued),
      signup("125", 1000, issued + 500),
      signup("126", issued + 2000),
      signup("127", 1000),
    ];
    clerkUsers(users);
    pending.mockResolvedValue(
      users.map(({ id }) =>
        prepareMetaDeletion({
          user_id: id,
          issued_at: issued / 1000,
          algorithm: "HMAC-SHA256",
        }),
      ),
    );

    expect((await GET(cronRequest())).status).toBe(200);
    // An older user without a link timestamp must wait for a reliable snapshot.
    expect(values.mock.calls[0]?.[0]).toMatchObject([
      { userId: "123", email: "", validated: false },
      { userId: "124", email: "124@example.com" },
      { userId: "125", email: "125@example.com" },
      { userId: "126", email: "126@example.com" },
    ]);
    expect(pending.mock.calls[0]?.[0].columns).toMatchObject({ issuedAt: true });
  });

  it("defers only uncertain Facebook signups when a pending ID is unreadable", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    insert.mockReturnValue({ values });
    execute.mockResolvedValue({ rowsAffected: 0 });
    const accounts = [{ provider: "facebook", providerUserId: "123" }];
    const mail = { emailAddress: "new@example.com", linkedTo: [] };
    clerkUsers([
      {
        id: "uncertain",
        externalAccounts: accounts,
        primaryEmailAddress: { ...mail, verification: { strategy: "oauth_facebook" } },
      },
      { id: "unrelated", externalAccounts: [], primaryEmailAddress: mail },
    ]);
    pending.mockResolvedValue([{ code: "test", encryptedId: "corrupt" }]);

    expect((await GET(cronRequest())).status).toBe(200);
    expect(values.mock.calls[0]?.[0]).toMatchObject([
      { userId: "unrelated", email: mail.emailAddress },
    ]);
  });

  it("uses only names left after Facebook is unlinked before the first sync", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    insert.mockReturnValue({ values });
    execute.mockResolvedValue({ rowsAffected: 0 });
    const unlinked = {
      username: null,
      externalAccounts: [],
      firstName: null,
      lastName: null,
      primaryEmailAddress: { emailAddress: "player@example.com" },
    };
    clerkUsers([
      { ...unlinked, id: "cleared" },
      { ...unlinked, id: "first", firstName: "Ada" },
      { ...unlinked, id: "last", lastName: "Lee" },
    ]);

    expect((await GET(cronRequest())).status).toBe(200);
    expect(values.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ userId: "cleared", callName: null }),
      expect.objectContaining({ userId: "first", callName: "Ada" }),
      expect.objectContaining({ userId: "last", callName: "Lee" }),
    ]);
  });

  it("only rewrites reminders whose lastActivity changed", async () => {
    execute.mockResolvedValue({ rowsAffected: 0 });

    await GET(cronRequest());

    const query = new MySqlDialect().sqlToQuery(execute.mock.calls[0]?.[0] as SQL);
    expect(query.sql).toContain("NOT (er.lastActivity <=> ud.updatedAt)");
  });
});
