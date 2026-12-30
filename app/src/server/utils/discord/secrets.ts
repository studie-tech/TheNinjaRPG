import { createHmac, randomBytes } from "node:crypto";
import { constantTimeEquals } from "@/server/utils/constantTime";

/** OAuth `state` lifetime: long enough to approve on Discord, short enough to limit replay. */
export const LINK_STATE_TTL_MS = 10 * 60 * 1000;

/** Cookie holding the browser half of the OAuth state. */
export const LINK_STATE_COOKIE = "tnr-discord-oauth";

type StatePayload = { u: string; n: string; e: number };

const stateKey = (clientSecret: string) =>
  createHmac("sha256", clientSecret).update("tnr-discord-oauth-state-v1").digest();

const signState = (body: string, clientSecret: string) =>
  createHmac("sha256", stateKey(clientSecret)).update(body).digest("base64url");

/**
 * Create the OAuth `state`: the signed user id, a nonce and an expiry. The nonce is also set
 * as an HttpOnly cookie, so a callback only completes for the signed-in user, in the browser
 * that started the flow, before the state expires.
 */
export const createLinkState = (
  userId: string,
  clientSecret: string,
  now = Date.now(),
) => {
  const nonce = randomBytes(16).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      u: userId,
      n: nonce,
      e: now + LINK_STATE_TTL_MS,
    } satisfies StatePayload),
  ).toString("base64url");
  return { state: `${body}.${signState(body, clientSecret)}`, nonce };
};

/** Verify signature, expiry, the signed-in user and the browser nonce. */
export const verifyLinkState = (
  state: string | null | undefined,
  expected: { userId: string; nonce: string | null | undefined; clientSecret: string },
  now = Date.now(),
) => {
  if (!state || !expected.nonce) return false;
  const [body, signature] = state.split(".");
  if (!body || !signature) return false;
  if (!constantTimeEquals(signature, signState(body, expected.clientSecret)))
    return false;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as
      | Partial<StatePayload>
      | undefined;
    const nonceMatches =
      typeof payload?.n === "string" && constantTimeEquals(payload.n, expected.nonce);
    return (
      payload?.u === expected.userId &&
      nonceMatches &&
      typeof payload.e === "number" &&
      payload.e > now
    );
  } catch {
    return false;
  }
};
