import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { Pusher } from "@/libs/pusher";
import { initiateBattle } from "@/server/api/routers/combat";
import * as announcements from "@/server/utils/challengeMatch";
import {
  fakeInitiationClient,
  makeInitiationUser,
} from "../../../../libs/combat/helpers/preload";

beforeEach(() => {
  vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  vi.spyOn(announcements, "announcePvpBattle").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const users = () => [
  makeInitiationUser({ userId: "hero", villageId: "a" }),
  makeInitiationUser({ userId: "rival", villageId: "b" }),
];

it("announces the successfully claimed battle with preloaded public fighter identities", async () => {
  const { client, saved } = fakeInitiationClient(users(), {
    otherRows: [{ count: 0 }],
  });
  const result = await initiateBattle(
    { client, userIds: ["hero"], targetIds: ["rival"], biome: "default" },
    "COMBAT",
  );
  expect(result.success).toBe(true);
  expect(announcements.announcePvpBattle).toHaveBeenCalledTimes(1);
  expect(announcements.announcePvpBattle).toHaveBeenCalledWith(client, {
    battleId: result.battleId,
    battleType: "COMBAT",
    users: saved()?.usersState,
    playerIds: ["hero", "rival"],
    spar: undefined,
    tournament: false,
  });
});

it("never announces a failed participant claim", async () => {
  const { client } = fakeInitiationClient(users(), { otherRows: [{ count: 0 }] });
  const failedClient = {
    ...client,
    delete: () => ({ where: async () => ({ rowsAffected: 1 }) }),
    update: () => ({ set: () => ({ where: async () => ({ rowsAffected: 0 }) }) }),
  } as unknown as typeof client;
  const result = await initiateBattle(
    { client: failedClient, userIds: ["hero"], targetIds: ["rival"], biome: "default" },
    "COMBAT",
  );
  expect(result.success).toBe(false);
  expect(announcements.announcePvpBattle).not.toHaveBeenCalled();
});
