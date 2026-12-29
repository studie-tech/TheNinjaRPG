import { after } from "next/server";
import { SITE_URL } from "@/drizzle/constants";
import { env } from "@/env/server.mjs";
import { enqueueMetaDeletion, lookupMetaReceipt } from "@/queries/metaDeletion";
import { drizzleDB } from "@/server/db";
import { processMetaDeletions } from "@/server/utils/metaDeletion/process";
import {
  prepareMetaDeletion,
  verifyMetaDeletion,
} from "@/server/utils/metaDeletion/request";
import { readBoundedBody } from "@/server/utils/readBoundedBody";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

const message = (text: string, status = 200) =>
  new Response(text, {
    status,
    headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
  });

/** Acknowledge only durable, authenticated Meta deletion requests. */
export async function POST(request: Request) {
  const secret = env.FACEBOOK_APP_SECRET;
  if (!secret || !env.CLERK_SECRET_KEY) return message("Callback unavailable.", 503);
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded" && type !== "multipart/form-data")
    return message("Expected form data.", 415);
  let form: FormData;
  try {
    const bytes = await readBoundedBody(request, 16 * 1024);
    form = await new Response(new Uint8Array(bytes), {
      headers: request.headers,
    }).formData();
  } catch (error) {
    return error instanceof RangeError
      ? message("Request too large.", 413)
      : message("Invalid form.", 400);
  }
  const entries = form.getAll("signed_request");
  const signed = entries.length === 1 ? entries[0] : null;
  if (typeof signed !== "string" || signed.length > 8192)
    return message("Invalid form.", 400);
  const data = verifyMetaDeletion(signed, secret);
  if (!data) return message("Invalid signed request.", 401);
  try {
    const job = prepareMetaDeletion(data);
    await enqueueMetaDeletion(drizzleDB, job);
    after(() => processMetaDeletions(job.code));
    return Response.json(
      {
        url: `${SITE_URL}/api/webhooks/meta/data-deletion?code=${job.code}`,
        confirmation_code: job.code,
      },
      { headers },
    );
  } catch {
    return message("Could not save request. Please retry.", 503);
  }
}

/** Meta's receipt is public by possession of its opaque code, including after sign-out. */
export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code");
  const missing =
    "TheNinja-RPG could not find this Facebook data deletion request. Check the link or contact support.";
  if (!code || !/^[a-f0-9]{64}$/.test(code)) return message(missing, 404);
  try {
    const receipt = await lookupMetaReceipt(drizzleDB, code);
    if (!receipt) return message(missing, 404);
    const status = receipt.completedAt
      ? "Complete. Any matching Facebook login data has been removed. This request does not delete your game character or progress."
      : receipt.attempts >= 3
        ? "Delayed. We are retrying your request. Please contact TheNinja-RPG support with your confirmation code if you need help."
        : "Received. We are processing your request. Check this link again for updates.";
    return message(
      `TheNinja-RPG Facebook data deletion\n\n${status}\n\nConfirmation code: ${code}`,
    );
  } catch {
    return message("Status temporarily unavailable. Please try again.", 503);
  }
}
