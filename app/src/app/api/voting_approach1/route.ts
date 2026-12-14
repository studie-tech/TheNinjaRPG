import { env } from "@/env/server.mjs";
import { handleEndpointError } from "@/libs/gamesettings";
import { updateUserVoteForHandleVote } from "@/queries/profile";
import { drizzleDB } from "@/server/db";
import { constantTimeEquals } from "@/server/utils/constantTime";

/**
 * Vote postbacks from MMOHub, Arena Top 100 and Top Web Games. These sites do not sign
 * their callbacks, and the `secret-siteId` incentive is part of the vote link the player
 * opens, so the incentive alone cannot prove a vote. Each site's postback URL is configured
 * with `?key=<VOTE_POSTBACK_KEY>`, which only the sites and the server know.
 */
export async function POST(request: Request) {
  // https://topwebgames.com/game/theninja-rpg-core4/vote?incentive=testSecret-topwebgames&test=true&alwaysReward=true

  try {
    const { searchParams } = new URL(request.url);
    const rejected = rejectUnauthenticatedPostback(searchParams);
    if (rejected) return rejected;

    const data = await request.formData();
    const incentive =
      (data.get("incentive") as string) ||
      (data.get("uid") as string) ||
      queryIncentive(searchParams);
    const [secret, siteId] = incentive.split("-");

    if (!secret || !siteId) {
      return Response.json(`Invalid incentive: ${incentive}`, { status: 400 });
    }

    await handleVote(secret, siteId);
    return Response.json(`OK: ${secret} ${siteId}`);
  } catch (cause) {
    return await handleEndpointError(cause);
  }
}

export async function GET(request: Request) {
  // https://mmohub.com/site/1054/vote/testSecret-mmohub
  // https://www.arena-top100.com/index.php?a=in&u=Terriator&incentive=testSecret-arenaTop100

  try {
    // For getting search params
    const { searchParams } = new URL(request.url);
    const rejected = rejectUnauthenticatedPostback(searchParams);
    if (rejected) return rejected;

    const incentive = queryIncentive(searchParams);
    let [secret, siteId] = incentive.split("-");

    // Sometimes the secret and siteid are in the url
    if (!secret || !siteId) {
      secret = searchParams.get("secret") || "";
      siteId = searchParams.get("siteid") || "";
    }

    if (!secret || !siteId) {
      return Response.json(`Invalid incentive: ${incentive}`, { status: 400 });
    }

    await handleVote(secret, siteId);
    return Response.json(`OK: ${secret} ${siteId}`);
  } catch (cause) {
    return await handleEndpointError(cause);
  }
}

/**
 * Refuse a postback without the configured site key before anything is read or written;
 * without a configured key every postback is refused, asking the site to retry.
 */
const rejectUnauthenticatedPostback = (searchParams: URLSearchParams) => {
  const key = env.VOTE_POSTBACK_KEY;
  if (!key) {
    return Response.json("Vote callback is not configured", { status: 503 });
  }
  if (!constantTimeEquals(searchParams.get("key") ?? "", key)) {
    return Response.json("Invalid postback key", { status: 401 });
  }
  return null;
};

/** The `secret-siteId` incentive from the query-string aliases the vote sites use. */
const queryIncentive = (searchParams: URLSearchParams) =>
  searchParams.get("incentive") ||
  searchParams.get("param") ||
  searchParams.get("userid") ||
  "";

async function handleVote(secret: string, siteId: string) {
  const now = new Date();

  await updateUserVoteForHandleVote(drizzleDB, siteId, now, secret);
}
