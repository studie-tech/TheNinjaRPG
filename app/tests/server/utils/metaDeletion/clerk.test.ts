import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { emailReminder, gameSetting } from "@/drizzle/schema";
import { env } from "@/env/server.mjs";
import { findUserEmailReminder } from "@/queries/emailReminder";
import { removeFacebookLogin } from "@/server/utils/metaDeletion/clerk";
import { getSecondPrecisionDate } from "@/utils/time";
import { resetServerModuleStubs, stubDatabase } from "../../../setup/serverModules";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const id = "12345678901234567";
const issued = getSecondPrecisionDate();
const account = {
  id: "eac_fb",
  identification_id: "idn_fb",
  provider: "oauth_facebook",
  provider_user_id: id,
  email_address: "fb@example.com",
  first_name: "First",
  last_name: "Last",
  image_url: "https://example.com/fb",
  created_at: 1000,
};
const user = {
  id: "user_test",
  first_name: "First",
  last_name: "Updated",
  has_image: true,
  image_url: account.image_url,
  created_at: 1000,
  updated_at: 2000,
  external_accounts: [account],
  email_addresses: [
    {
      email_address: account.email_address,
      linked_to: [{ id: account.identification_id, type: account.provider }],
      verification: { strategy: "email_code", status: "verified" },
    },
  ],
};
const original = env.CLERK_SECRET_KEY;
beforeEach(() => {
  env.CLERK_SECRET_KEY = "test-clerk";
});
afterEach(() => {
  env.CLERK_SECRET_KEY = original;
  resetServerModuleStubs();
  vi.restoreAllMocks();
});

const mockClerkFetch = (...responses: Response[]) => {
  const calls = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected Clerk request"));
  for (const response of responses) calls.mockResolvedValueOnce(response);
  return calls;
};

describe("Facebook login removal", () => {
  const execute = vi.fn();
  beforeEach(() => {
    execute.mockReset();
    stubDatabase({ execute, query: { gameSetting: { findFirst: vi.fn() } } });
  });
  it("matches the exact provider ID, clears only imported fields and unlinks by external account ID last", async () => {
    const facebook = {
      ...account,
      id: account.identification_id,
      external_account_id: "eac_external",
    };
    const calls = mockClerkFetch(
      Response.json([{ ...user, external_accounts: [facebook] }]),
      Response.json({}),
      Response.json({}),
      Response.json({}),
      Response.json([]),
    );
    await removeFacebookLogin(id, issued);
    const base = "https://api.clerk.com/v1/users";
    expect(
      calls.mock.calls.map(([url, options]) => [url, options?.method, options?.body]),
    ).toEqual([
      [
        `${base}?provider=oauth_facebook&provider_user_id=${id}&limit=2`,
        "GET",
        undefined,
      ],
      [`${base}/user_test/profile_image`, "DELETE", undefined],
      [`${base}/user_test`, "PATCH", JSON.stringify({ first_name: null })],
      [`${base}/user_test/external_accounts/eac_external`, "DELETE", undefined],
      [
        `${base}?provider=oauth_facebook&provider_user_id=${id}&limit=2`,
        "GET",
        undefined,
      ],
    ]);
  });
  it("requires a retry when Clerk still returns the original connection after unlinking", async () => {
    const linked = { ...user, has_image: false, first_name: null };
    const calls = mockClerkFetch(
      Response.json([linked]),
      Response.json({}),
      Response.json([linked]),
    );
    await expect(removeFacebookLogin(id, issued)).rejects.toThrow(
      "Facebook connection still present",
    );
    expect(calls.mock.calls[1]?.[0]).toEndWith("/external_accounts/eac_fb");
    expect(calls.mock.calls[1]?.[1]?.method).toBe("DELETE");
  });
  it("preserves edited fields, a custom photo and other providers", async () => {
    const calls = mockClerkFetch(
      Response.json([
        {
          ...user,
          image_url: "custom",
          first_name: "Edited",
          external_accounts: [
            account,
            { id: "eac_google", provider: "google", provider_user_id: id },
          ],
        },
      ]),
      Response.json({}),
      Response.json([]),
    );
    await removeFacebookLogin(id, issued);
    expect(calls).toHaveBeenCalledTimes(3);
    expect(calls.mock.calls[1]?.[0]).toEndWith("/external_accounts/eac_fb");
  });
  it.each([0, 500, 2000])(
    "preserves a Facebook authorization created %i ms into or after the request second",
    async (offset) => {
      const calls = mockClerkFetch(
        Response.json([
          {
            ...user,
            external_accounts: [{ ...account, created_at: issued.getTime() + offset }],
          },
        ]),
      );
      expect(await removeFacebookLogin(id, issued)).toBeUndefined();
      expect(calls).toHaveBeenCalledTimes(1);
      expect(execute).not.toHaveBeenCalled();
    },
  );
  it("clears a rehosted signup photo and matching names before email review", async () => {
    const signup = {
      ...user,
      updated_at: user.created_at,
      image_url: "https://example.com/rehosted",
      email_addresses: [
        {
          email_address: account.email_address,
          linked_to: [],
          verification: { strategy: "from_oauth_facebook", status: "verified" },
        },
      ],
    };
    const calls = mockClerkFetch(
      Response.json([signup]),
      Response.json({}),
      Response.json({}),
    );
    expect(await removeFacebookLogin(id, issued)).toBe("review");
    expect(calls).toHaveBeenCalledTimes(3);
    expect(calls.mock.calls[1]?.[0]).toEndWith("/user_test/profile_image");
    expect(calls.mock.calls[1]?.[1]?.method).toBe("DELETE");
    expect(calls.mock.calls[2]?.[0]).toEndWith("/user_test");
    expect(calls.mock.calls[2]?.[1]).toMatchObject({
      method: "PATCH",
      body: JSON.stringify({ first_name: null }),
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("requires independent verification before unlinking a Facebook email", async () => {
    const calls = mockClerkFetch();
    for (const [link, strategy, status] of [
      [account.identification_id, "email_code", "failed"],
      [account.identification_id, "email_link", "expired"],
      [account.id, "email_code", "unverified"],
      [account.id, "email_link", undefined],
      [undefined, "from_oauth_facebook", "verified"],
    ]) {
      const linked_to = link ? [{ id: link, type: account.provider }] : [];
      calls.mockResolvedValueOnce(
        Response.json([
          {
            ...user,
            image_url: "custom",
            external_accounts: [{ ...account, first_name: null, last_name: null }],
            email_addresses: [
              {
                email_address: account.email_address,
                linked_to,
                verification: { strategy, status },
              },
            ],
          },
        ]),
      );
      expect(await removeFacebookLogin(id, issued)).toBe("review");
    }
    expect(calls.mock.calls.every(([, options]) => options?.method === "GET")).toBe(
      true,
    );
    expect(execute).toHaveBeenCalledTimes(5);
  });
  it("stops on ambiguous results, a mismatched identity or an invalid Facebook link timestamp", async () => {
    const calls = mockClerkFetch();
    for (const result of [
      [user, user],
      [{ ...user, external_accounts: [{ ...account, provider: "discord" }] }],
      [{ ...user, external_accounts: [{ ...account, provider_user_id: "999" }] }],
      [{ ...user, external_accounts: [{ ...account, created_at: undefined }] }],
      [{ ...user, external_accounts: [{ ...account, created_at: 0 }] }],
    ]) {
      calls.mockResolvedValueOnce(Response.json(result));
      await expect(removeFacebookLogin(id, issued)).rejects.toThrow();
    }
    expect(calls.mock.calls.every(([, options]) => options?.method === "GET")).toBe(
      true,
    );
    expect(execute).not.toHaveBeenCalled();
  });
  it("keeps the Facebook link available if reminder cleanup fails", async () => {
    const calls = mockClerkFetch(Response.json([user]), Response.json({}));
    execute.mockRejectedValueOnce(new Error("Reminder write failed"));
    await expect(removeFacebookLogin(id, issued)).rejects.toThrow(
      "Reminder write failed",
    );
    expect(calls).toHaveBeenCalledTimes(2);
    expect(calls.mock.calls[1]?.[0]).toEndWith("/user_test/profile_image");
  });
  it("keeps the identity available for retry when profile cleanup fails", async () => {
    const calls = mockClerkFetch(
      Response.json([user]),
      new Response("", { status: 429 }),
    );
    await expect(removeFacebookLogin(id, issued)).rejects.toThrow();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(calls).toHaveBeenCalledTimes(2);
  });
});

describeWithDatabase("Facebook reminder cleanup", () => {
  const reminder = {
    userId: user.id,
    callName: "First Last",
    email: account.email_address,
    secret: "settings",
  };
  beforeEach(async () => {
    await resetTables(emailReminder, gameSetting);
  });

  it("scrubs the signup copy before unlinking, retaining opt-outs and unrelated data across retries", async () => {
    const db = await getTestDatabase();
    const other = { ...reminder, userId: "user_Test" };
    const custom = { ...reminder, callName: "Ninja", email: "other@example.com" };
    await db
      .insert(emailReminder)
      .values([{ ...reminder, disabled: true }, custom, other]);
    const edited = {
      ...user,
      first_name: "Edited",
      has_image: false,
      email_addresses: [{ email_address: "new@example.com", linked_to: [] }],
    };
    mockClerkFetch(
      Response.json([edited]),
      new Response("", { status: 503 }),
      Response.json([edited]),
      Response.json({}),
      Response.json([]),
    );
    await expect(removeFacebookLogin(id, issued)).rejects.toThrow(
      "Clerk request failed",
    );
    const rows = () => db.select().from(emailReminder).orderBy(emailReminder.id);
    const beforeRetry = await rows();
    expect(beforeRetry).toHaveLength(3);
    expect(beforeRetry[0]).toMatchObject({
      userId: user.id,
      callName: null,
      email: "",
      validated: false,
      disabled: true,
    });
    expect(beforeRetry[1]).toMatchObject({ ...custom, validated: true });
    expect(beforeRetry[2]).toMatchObject({ ...other, validated: true });
    await removeFacebookLogin(id, issued);
    expect(await rows()).toEqual(beforeRetry);
    expect(await findUserEmailReminder(db, reminder, "settings")).toMatchObject(custom);
    expect(await findUserEmailReminder(db, other, "settings")).toMatchObject(other);
  });

  it("counts a scrubbed reminder for signup but hides it in settings", async () => {
    const db = await getTestDatabase();
    const scrubbed = { ...reminder, email: "", validated: false };
    await db.insert(emailReminder).values(scrubbed);
    expect(await findUserEmailReminder(db, reminder, "settings")).toBeUndefined();
    expect(await findUserEmailReminder(db, reminder, "signup")).toMatchObject(scrubbed);
  });

  it.each(["email_code", "email_link"])(
    "clears a matching partial profile copy and keeps the address verified by %s",
    async (strategy) => {
      const db = await getTestDatabase();
      await db.insert(emailReminder).values({ ...reminder, callName: "First Updated" });
      const email_addresses = user.email_addresses.map((address) => ({
        ...address,
        verification: { strategy, status: "verified" },
      }));
      mockClerkFetch(
        Response.json([{ ...user, email_addresses }]),
        Response.json({}),
        Response.json({}),
        Response.json({}),
        Response.json([]),
      );
      expect(await removeFacebookLogin(id, issued)).toBeUndefined();
      const [row] = await db.select().from(emailReminder);
      expect(row).toMatchObject({
        ...reminder,
        callName: null,
        validated: true,
        disabled: false,
      });
    },
  );
});
