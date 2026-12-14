import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { POST as callEndpoint } from "@/app/api/ai-test-user/call-endpoint/route";
import { POST as provisionUsers } from "@/app/api/ai-test-user/route";
import { env } from "@/env/server.mjs";
import { isAiTestUserExternalId } from "@/libs/testing/ai-test-users";
import { restoreEnvAfterEach } from "../../../setup/env";

restoreEnvAfterEach("VERCEL_ENV", "NODE_ENV", "AI_TEST_USER_BROKER_TOKEN");
const brokerToken = "test-broker-token";

beforeEach(() => {
  Object.assign(process.env, {
    VERCEL_ENV: "preview",
    NODE_ENV: "production",
    AI_TEST_USER_BROKER_TOKEN: brokerToken,
  });
});

afterEach(() => {
  mock.restore();
});

describe.each([
  ["provision users", provisionUsers, "AI test-user broker"],
  ["call endpoint", callEndpoint, "Call-endpoint broker"],
] as const)("%s authorization", (_name, handler, brokerName) => {
  it.each(["production", "development", undefined])(
    "rejects a non-preview deployment (%s) before parsing the body",
    async (vercelEnv) => {
      if (vercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = vercelEnv;
      const request = brokerRequest(brokerToken);
      const parseBody = spyOn(request, "json");

      const response = await handler(request);

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        success: false,
        message: `${brokerName} is only available in preview`,
      });
      expect(parseBody).not.toHaveBeenCalled();
    },
  );

  it("checks the environment before server-token configuration", async () => {
    process.env.VERCEL_ENV = "production";
    delete process.env.AI_TEST_USER_BROKER_TOKEN;

    expect((await handler(brokerRequest())).status).toBe(403);
  });

  it.each([undefined, ""])(
    "fails closed when the server token is unconfigured (%s)",
    async (token) => {
      if (token === undefined) delete process.env.AI_TEST_USER_BROKER_TOKEN;
      else process.env.AI_TEST_USER_BROKER_TOKEN = token;
      const request = brokerRequest(brokerToken);
      const parseBody = spyOn(request, "json");

      const response = await handler(request);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        success: false,
        message: "AI test-user broker token is not configured",
      });
      expect(parseBody).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "", "wrong-token", `Bearer ${brokerToken}`])(
    "rejects a missing or incorrect reviewer token (%s) before parsing the body",
    async (token) => {
      const request = brokerRequest(token);
      const parseBody = spyOn(request, "json");

      const response = await handler(request);

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        success: false,
        message: "Unauthorized",
      });
      expect(parseBody).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["preview", "production"],
    [undefined, "development"],
    ["production", "development"],
  ] as const)(
    "reaches body parsing with the correct token in VERCEL_ENV=%s, NODE_ENV=%s",
    async (vercelEnv, nodeEnv) => {
      if (vercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = vercelEnv;
      Object.assign(process.env, { NODE_ENV: nodeEnv });
      const request = brokerRequest(brokerToken);
      const parseBody = spyOn(request, "json");

      const response = await handler(request);

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        success: false,
        message: "Invalid JSON body",
      });
      expect(parseBody).toHaveBeenCalledTimes(1);
    },
  );
});

describe("call endpoint account scope", () => {
  const savedClerkKey = env.CLERK_SECRET_KEY;
  beforeEach(() => {
    env.CLERK_SECRET_KEY = "sk_test_broker";
  });
  afterEach(() => {
    env.CLERK_SECRET_KEY = savedClerkKey;
  });

  it.each([
    ["an unknown Clerk user", new Response("not found", { status: 404 })],
    ["a player without an external id", Response.json({ external_id: null })],
    ["a player with another external id", Response.json({ external_id: "crm-42" })],
  ])("refuses to act as %s before touching the database", async (_name, reply) => {
    const clerk = spyOn(globalThis, "fetch").mockResolvedValue(reply);

    const response = await callEndpoint(callRequest("user_real/../player"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      success: false,
      message:
        'User "user_real/../player" was not provisioned by the AI test-user broker',
    });
    expect(clerk).toHaveBeenCalledTimes(1);
    expect(String(clerk.mock.calls[0]?.[0])).toBe(
      "https://api.clerk.com/v1/users/user_real%2F..%2Fplayer",
    );
  });

  it("fails closed when Clerk cannot confirm the account", async () => {
    spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("unavailable", { status: 503 }),
    );

    const response = await callEndpoint(callRequest("user_123"));

    expect(response.status).toBe(500);
    expect((await response.json()).success).toBe(false);
  });

  it.each([
    ["tnr-test-run-hero", true],
    ["tnr-test-", true],
    ["tnr-tests-run-hero", false],
    ["x-tnr-test-run-hero", false],
    ["", false],
    [null, false],
    [undefined, false],
  ])("recognises broker external id %p as %p", (externalId, expected) => {
    expect(isAiTestUserExternalId(externalId)).toBe(expected);
  });
});

const callRequest = (userId: string) =>
  new Request("https://example.com/api/ai-test-user/call-endpoint", {
    method: "POST",
    headers: { "x-tnr-reviewer-token": brokerToken },
    body: JSON.stringify({ userId, endpointName: "profile.getUser" }),
  });

const brokerRequest = (token?: string) => {
  // An Authorization header alone must never substitute for the broker's own header.
  const headers = new Headers({ authorization: `Bearer ${brokerToken}` });
  if (token !== undefined) headers.set("x-tnr-reviewer-token", token);
  // Authorized requests stop at parsing, before provisioning or any database access.
  return new Request("https://example.com/api/ai-test-user", {
    method: "POST",
    headers,
    body: "invalid JSON",
  });
};
