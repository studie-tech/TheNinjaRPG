import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { env } from "@/env/server.mjs";
import { removeFacebookLogin } from "@/server/utils/metaDeletion/clerk";

const id = "12345678901234567";
const issued = new Date();
const account = {
  id: "idn_fb",
  external_account_id: "eac_fb",
  provider: "oauth_facebook",
  provider_user_id: id,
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
  email_addresses: [{ linked_to: [], verification: { strategy: "email_code" } }],
};
const original = env.CLERK_SECRET_KEY;
beforeEach(() => {
  env.CLERK_SECRET_KEY = "test-clerk";
});
afterEach(() => {
  env.CLERK_SECRET_KEY = original;
  vi.restoreAllMocks();
});

describe("Facebook login removal", () => {
  it("matches the exact provider ID, clears only imported fields and unlinks by external account ID last", async () => {
    const calls = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json([user]))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json([]));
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
      [`${base}/user_test/external_accounts/eac_fb`, "DELETE", undefined],
      [
        `${base}?provider=oauth_facebook&provider_user_id=${id}&limit=2`,
        "GET",
        undefined,
      ],
    ]);
  });
  it("preserves edited fields, a custom photo and other providers", async () => {
    const calls = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json([
          {
            ...user,
            image_url: "custom",
            first_name: "Edited",
            external_accounts: [account, { ...account, provider: "google" }],
          },
        ]),
      )
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json([]));
    await removeFacebookLogin(id, issued);
    expect(calls).toHaveBeenCalledTimes(3);
    expect(calls.mock.calls[1]?.[0]).toEndWith("/external_accounts/eac_fb");
  });
  it("leaves a later authorization intact", async () => {
    const calls = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json([
        {
          ...user,
          external_accounts: [{ ...account, created_at: issued.getTime() + 2000 }],
        },
      ]),
    );
    await removeFacebookLogin(id, issued);
    expect(calls).toHaveBeenCalledTimes(1);
  });
  it("flags an address that depends on Facebook without deleting the account", async () => {
    const calls = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json([
        {
          ...user,
          email_addresses: [
            {
              linked_to: [{ id: account.id }],
              verification: { strategy: "from_oauth_facebook" },
            },
          ],
        },
      ]),
    );
    expect(await removeFacebookLogin(id, issued)).toBe("review");
    expect(calls).toHaveBeenCalledTimes(1);
  });
  it("stops on ambiguous results or a mismatched identity", async () => {
    const calls = vi.spyOn(globalThis, "fetch");
    for (const result of [
      [user, user],
      [{ ...user, external_accounts: [{ ...account, provider: "discord" }] }],
      [{ ...user, external_accounts: [{ ...account, provider_user_id: "999" }] }],
    ]) {
      calls.mockResolvedValueOnce(Response.json(result));
      await expect(removeFacebookLogin(id, issued)).rejects.toThrow();
    }
    expect(calls.mock.calls.every(([, options]) => options?.method === "GET")).toBe(
      true,
    );
  });
  it("keeps the identity available for retry when profile cleanup fails", async () => {
    const calls = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json([user]))
      .mockResolvedValueOnce(new Response("", { status: 429 }));
    await expect(removeFacebookLogin(id, issued)).rejects.toThrow();
    expect(calls).toHaveBeenCalledTimes(2);
  });
});
