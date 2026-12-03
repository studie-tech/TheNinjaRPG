import { createHmac } from "node:crypto";
import { z } from "zod";
import { env } from "@/env/server.mjs";
import { handleEndpointError } from "@/libs/gamesettings";
import { updateUserVoteForWebGameCharts } from "@/queries/profile";
import { drizzleDB } from "@/server/db";
import { constantTimeEquals } from "@/server/utils/constantTime";
import { periodStart } from "@/utils/time";

const voteSchema = z.object({
  event: z.literal("vote"),
  listing: z.literal("theninja-rpg"),
  site: z.literal("webgamecharts.com"),
  vote_id: z.string().min(1).max(128),
  incentive: z
    .string()
    .regex(/^[A-Za-z0-9_.:-]{1,128}$/)
    .nullable(),
  voted_at: z.number().int().nonnegative(),
  next_vote_at: z.number().int().nonnegative(),
  test: z.boolean(),
});

/** Receive signed vote confirmations; reputation is credited only by the daily claim. */
export async function POST(request: Request) {
  const secret = env.WEBGAMECHARTS_WEBHOOK_SECRET;
  if (!secret) {
    return Response.json("Vote callback is not configured", { status: 503 });
  }

  try {
    const body = await request.text();
    const timestamp = request.headers.get("x-toplist-timestamp") ?? "";
    const signature = request.headers.get("x-toplist-signature") ?? "";
    const expected = `sha256=${createHmac("sha256", secret)
      .update(`${timestamp}.${body}`)
      .digest("hex")}`;
    if (!constantTimeEquals(signature, expected)) {
      return Response.json("Invalid signature", { status: 401 });
    }

    const now = new Date();
    const nowSeconds = now.getTime() / 1000;
    if (!/^\d+$/.test(timestamp) || Math.abs(nowSeconds - Number(timestamp)) > 300) {
      return Response.json("Expired callback", { status: 401 });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return Response.json("Invalid vote payload", { status: 400 });
    }
    const vote = voteSchema.safeParse(payload);
    if (!vote.success) {
      return Response.json("Invalid vote payload", { status: 400 });
    }
    if (vote.data.test || vote.data.incentive === null) return Response.json("OK");

    // Delivery retries can cross midnight; only the current UTC day's vote counts.
    if (
      vote.data.voted_at < periodStart("daily", now).getTime() / 1000 ||
      vote.data.voted_at > nowSeconds + 300
    ) {
      return Response.json("INVALID");
    }

    await updateUserVoteForWebGameCharts(
      drizzleDB,
      vote.data.incentive,
      vote.data.vote_id,
      new Date(vote.data.voted_at * 1000),
    );
    return Response.json("OK");
  } catch (cause) {
    return await handleEndpointError(cause, {
      endpoint: "/api/webhooks/webgamecharts",
    });
  }
}
