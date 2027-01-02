import * as Sentry from "@sentry/nextjs";
import { nanoid } from "nanoid";
import { after } from "next/server";
import { type BattleType, SPARRING_BATTLE_TYPES } from "@/drizzle/constants";
import type { BattleUserState } from "@/libs/combat/types";
import { conversationChannel } from "@/libs/conversationEvents";
import { getServerPusher } from "@/libs/pusher";
import {
  insertConversationComment,
  listBattleAnnouncementConversations,
  updateConversationForCreateConversationComment,
} from "@/queries/comments";
import type { DrizzleClient } from "@/server/db";
import type { ChallengeMatch } from "@/validators/comments";

/**
 * Announces, once the response is sent, in the public conversation a challenge was sent
 * from, that its match started: a message posted as the challenger that links the match
 * for others to watch, so the announcement adds no round trip to the accept. Nothing when
 * the challenge came from elsewhere. The event names no sender, so both players' own
 * clients load it too.
 */
export const announceChallengeMatch = (
  client: DrizzleClient,
  { conversationId, challengerId, match }: ChallengeMatchAnnouncement,
) => {
  if (!conversationId) return;
  after(() => publishMatch(client, { conversationId, challengerId, match }));
};

/** Only public challenges and tournament spars should offer a spectate link. */
export const canAnnounceBattle = ({
  battleType,
  tournament,
  spar,
}: Pick<PvpBattleAnnouncement, "battleType" | "tournament" | "spar">) =>
  !SPARRING_BATTLE_TYPES.includes(battleType) || !!tournament || !!spar?.spectatable;

/** Publish a committed PvP start without adding a round trip to battle admission. */
export const announcePvpBattle = (
  client: DrizzleClient,
  { battleId, battleType, users, playerIds, spar, tournament }: PvpBattleAnnouncement,
) => {
  if (!canAnnounceBattle({ battleType, tournament, spar })) return;
  const humans = new Set(playerIds);
  const fighters = users.filter(
    (user) =>
      humans.has(user.controllerId) &&
      user.isOriginal &&
      !user.isSummon &&
      !user.hidden,
  );
  const challenger =
    fighters.find((user) => user.controllerId === spar?.challengerId) ?? fighters[0];
  if (!challenger) return;
  const opponents = fighters.filter((user) => user.direction !== challenger.direction);
  if (!opponents.length) return;
  const match: ChallengeMatch = {
    type: "BATTLE",
    matchId: battleId,
    battleType,
    challengerName: fighters
      .filter((user) => user.direction === challenger.direction)
      .map((user) => user.username)
      .join(", "),
    opponentName: opponents.map((user) => user.username).join(", "),
  };
  const publish = async () => {
    const conversations = await listBattleAnnouncementConversations(
      client,
      spar?.conversationId,
    );
    const destinations = new Set([
      conversations.find((row) => row.title === "Global")?.id,
      conversations.find((row) => row.id === spar?.conversationId)?.id,
    ]);
    await Promise.all(
      [...destinations]
        .filter((id): id is string => !!id)
        .map((conversationId) =>
          publishMatch(client, {
            conversationId,
            challengerId: challenger.controllerId,
            match,
          }).catch(reportBattleAnnouncementFailure),
        ),
    );
  };
  try {
    after(() => publish().catch(reportBattleAnnouncementFailure));
  } catch (error) {
    reportBattleAnnouncementFailure(error);
  }
};

/** The battle is playable even when deferred registration or chat publication fails. */
const reportBattleAnnouncementFailure = (error: unknown) => {
  Sentry.captureException(error, { tags: { source: "pvpBattleAnnouncement" } });
};

const publishMatch = async (
  client: DrizzleClient,
  {
    conversationId,
    challengerId,
    match,
  }: ChallengeMatchAnnouncement & { conversationId: string },
) => {
  const commentId = nanoid();
  const kind =
    match.type === "BATTLE"
      ? "a battle"
      : match.type === "SPAR"
        ? "a spar"
        : "a Kessen duel";
  await Promise.all([
    insertConversationComment(
      client,
      commentId,
      `<p>Started ${kind} with ${match.opponentName}.</p>`,
      challengerId,
      challengerId,
      conversationId,
      match,
    ),
    updateConversationForCreateConversationComment(client, { id: conversationId }),
  ]);
  await getServerPusher().trigger(conversationChannel(conversationId), "event", {
    message: "new",
    commentId,
  });
};

interface PvpBattleAnnouncement {
  battleId: string;
  battleType: BattleType;
  users: BattleUserState[];
  playerIds: string[];
  spar?: { spectatable: boolean; conversationId: string | null; challengerId: string };
  tournament?: boolean;
}

interface ChallengeMatchAnnouncement {
  conversationId: string | null;
  challengerId: string;
  match: ChallengeMatch;
}
