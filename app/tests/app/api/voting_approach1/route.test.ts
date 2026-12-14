import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { GET, POST } from "@/app/api/voting_approach1/route";
import { env } from "@/env/server.mjs";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";

const key = "test-postback-key";
const recordVote = vi.fn();
let originalKey: string | undefined;

beforeEach(() => {
  originalKey = env.VOTE_POSTBACK_KEY;
  env.VOTE_POSTBACK_KEY = key;
  recordVote.mockReset().mockResolvedValue({ rowsAffected: 1 });
  stubProfile("updateUserVoteForHandleVote", recordVote);
});

afterEach(() => {
  env.VOTE_POSTBACK_KEY = originalKey;
  resetServerModuleStubs();
});

const url = (query: string) => `https://example.test/api/voting_approach1?${query}`;

const post = (query: string, fields: Record<string, string>) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  return POST(new Request(url(query), { method: "POST", body }));
};

describe("Vote postbacks", () => {
  it("records a GET postback carrying the site key", async () => {
    const response = await GET(new Request(url(`key=${key}&incentive=token-mmohub`)));
    expect(response.status).toBe(200);
    expect(recordVote).toHaveBeenCalledWith(
      expect.anything(),
      "mmohub",
      expect.any(Date),
      "token",
    );
  });

  it("records a POST postback carrying the site key", async () => {
    const response = await post(`key=${key}`, { uid: "token-topWebGames" });
    expect(response.status).toBe(200);
    expect(recordVote).toHaveBeenCalledWith(
      expect.anything(),
      "topWebGames",
      expect.any(Date),
      "token",
    );
  });

  it.each(["", "key=", "key=wrong", `key=${key}x`])(
    "refuses a player-forged postback with %p before writing",
    async (query) => {
      const incentive = "incentive=token-arenaTop100";
      const forged = await GET(new Request(url(`${query}&${incentive}`)));
      expect(forged.status).toBe(401);
      expect((await post(query, { incentive: "token-mmohub" })).status).toBe(401);
      expect(recordVote).not.toHaveBeenCalled();
    },
  );

  it("asks for a retry when no postback key is configured", async () => {
    env.VOTE_POSTBACK_KEY = undefined;
    const response = await GET(new Request(url("key=&incentive=token-mmohub")));
    expect(response.status).toBe(503);
    expect(recordVote).not.toHaveBeenCalled();
  });
});
