import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { createHmac } from "node:crypto";
import { POST } from "@/app/api/webhooks/shinobirank/route";
import { env } from "@/env/server.mjs";
import { periodStart } from "@/utils/time";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";

const key = "test-shinobirank-secret";
const recordVote = vi.fn();
let originalSecret: string | undefined;

beforeEach(() => {
  originalSecret = env.SHINOBIRANK_WEBHOOK_SECRET;
  env.SHINOBIRANK_WEBHOOK_SECRET = key;
  recordVote.mockReset().mockResolvedValue({ rowsAffected: 1 });
  stubProfile("updateUserVoteForShinobiRank", recordVote);
});

afterEach(() => {
  env.SHINOBIRANK_WEBHOOK_SECRET = originalSecret;
  resetServerModuleStubs();
});

const payload = (changes: Record<string, unknown> = {}) => ({
  event: "vote",
  listing: "theninja-rpg",
  site: "shinobirank.com",
  vote_id: "vote-123",
  incentive: "player-token",
  nonce: "nonce-123",
  voted_at: Math.floor(Date.now() / 1000),
  next_vote_at: Math.floor(Date.now() / 1000) + 43_200,
  test: false,
  ...changes,
});

const request = (
  body: unknown = payload(),
  timestamp = String(Math.floor(Date.now() / 1000)),
  signature?: string,
) => {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return new Request("https://example.test/api/webhooks/shinobirank", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-toplist-timestamp": timestamp,
      "x-toplist-signature":
        signature ??
        `sha256=${createHmac("sha256", key).update(`${timestamp}.${raw}`).digest("hex")}`,
    },
    body: raw,
  });
};

describe("Shinobi Rank callback", () => {
  it("records a signed vote with its opaque player token and receipt", async () => {
    const body = payload();
    expect((await POST(request(body))).status).toBe(200);
    expect(recordVote).toHaveBeenCalledWith(
      expect.anything(),
      "player-token",
      "vote-123",
      new Date(body.voted_at * 1000),
    );
  });

  it("asks for a retry when the callback secret is missing", async () => {
    env.SHINOBIRANK_WEBHOOK_SECRET = undefined;
    expect((await POST(request())).status).toBe(503);
    expect(recordVote).not.toHaveBeenCalled();
  });

  it.each(["", "sha256=bad", `sha256=${"0".repeat(64)}`, `sha256=${"é".repeat(64)}`])(
    "rejects an invalid signature %s before writing",
    async (signature) => {
      expect((await POST(request(payload(), undefined, signature))).status).toBe(401);
      expect(recordVote).not.toHaveBeenCalled();
    },
  );

  it("authenticates both the raw body and delivery timestamp", async () => {
    const original = request();
    const signature = original.headers.get("x-toplist-signature")!;
    const timestamp = original.headers.get("x-toplist-timestamp")!;
    expect(
      (
        await POST(
          request(payload({ incentive: "another-player" }), timestamp, signature),
        )
      ).status,
    ).toBe(401);
    expect(
      (await POST(request(payload(), String(Number(timestamp) + 1), signature))).status,
    ).toBe(401);
    expect(recordVote).not.toHaveBeenCalled();
  });

  it.each(["", "NaN", "Infinity", "1e9", "1.5"])(
    "rejects an invalid signed delivery timestamp %s",
    async (timestamp) => {
      expect((await POST(request(payload(), timestamp))).status).toBe(401);
      expect(recordVote).not.toHaveBeenCalled();
    },
  );

  // The timestamp is read when the delivery is sent: a table built at load time drifts
  // toward the window while other suites run first.
  it.each([-301, 301])(
    "rejects a signed delivery timestamp %i seconds from now",
    async (offset) => {
      const timestamp = String(Math.floor(Date.now() / 1000) + offset);
      expect((await POST(request(payload(), timestamp))).status).toBe(401);
      expect(recordVote).not.toHaveBeenCalled();
    },
  );

  it.each([
    "{",
    payload({ event: "other" }),
    payload({ listing: "another-game" }),
    payload({ site: "another-site.com" }),
    payload({ vote_id: "" }),
    payload({ vote_id: "x".repeat(129) }),
    payload({ incentive: "player@example.com" }),
    payload({ voted_at: "123" }),
    payload({ next_vote_at: null }),
    payload({ test: undefined }),
  ])("rejects malformed signed payloads", async (body) => {
    expect((await POST(request(body))).status).toBe(400);
    expect(recordVote).not.toHaveBeenCalled();
  });

  it.each([{ test: true, incentive: "test-player" }, { incentive: null }])(
    "acknowledges test deliveries and votes without a player without recording them",
    async (changes) => {
      expect((await POST(request(payload(changes)))).status).toBe(200);
      expect(recordVote).not.toHaveBeenCalled();
    },
  );

  it("requires a valid signature even for a test delivery", async () => {
    expect((await POST(request(payload({ test: true }), undefined, ""))).status).toBe(
      401,
    );
    expect(recordVote).not.toHaveBeenCalled();
  });

  it.each([
    periodStart("daily", new Date()).getTime() / 1000 - 1,
    Math.floor(Date.now() / 1000) + 600,
  ])("ignores votes outside the current UTC day or in the future", async (voted_at) => {
    const response = await POST(request(payload({ voted_at })));
    expect(response.status).toBe(200);
    expect(await response.json()).toBe("INVALID");
    expect(recordVote).not.toHaveBeenCalled();
  });
});
