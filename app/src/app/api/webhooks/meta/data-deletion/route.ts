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
    after(() => processMetaDeletions(job));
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
  if (!code || !/^[a-f0-9]{64}$/.test(code)) return receiptPage("Request not found");
  try {
    const receipt = await lookupMetaReceipt(drizzleDB, code);
    if (!receipt) return receiptPage("Request not found");
    if (receipt.completedAt) return receiptPage("Complete", code);
    return receiptPage(receipt.attempts >= 3 ? "Delayed" : "Received", code);
  } catch {
    return receiptPage("Status unavailable");
  }
}

const receiptMessages = {
  Received: "We are processing your request. Check back here for updates.",
  Delayed: "We are retrying your request. Check back here for updates.",
  Complete: "Any matching Facebook login data has been removed.",
  "Request not found": "Check the link from Facebook. Older receipts may have expired.",
  "Status unavailable": "We could not load your request. Please try again later.",
};

// Keep this page independent of sign-in and analytics. Only a validated hex code
// may enter the markup, and support needs just the prefix to locate a request.
function receiptPage(state: keyof typeof receiptMessages, code?: string) {
  let status = 200;
  if (state === "Request not found") status = 404;
  else if (state === "Status unavailable") status = 503;
  const refresh = state !== "Complete" && status !== 404;
  const prefix = code ? `%20${code.slice(0, 12)}` : "";
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Facebook data deletion | TheNinja-RPG</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center;
      background: #fefce8; color: #431407; font: 1rem/1.5 system-ui, sans-serif; }
    main { box-sizing: border-box; width: min(30rem, 100% - 2rem); margin: 1rem 0;
      padding: 1.25rem; border: 2px solid #7c2d12; border-radius: .5rem;
      background: #fffbeb; box-shadow: 0 .4rem 1rem #43140720; overflow-wrap: anywhere; }
    small { color: #9a3412; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; }
    h1 { margin: .25rem 0 0; font-size: 1.5rem; line-height: 1.2; }
    p { margin: .875rem 0 0; }
    code { display: block; font-size: .9375rem; user-select: text; }
    a { display: inline-block; color: #9a3412; font-weight: 600; text-underline-offset: .15em; }
  </style>
</head>
<body>
  <main>
    <small>TheNinja-RPG</small>
    <h1>Facebook data deletion</h1>
    <p><strong>${state}.</strong> ${receiptMessages[state]}${refresh ? ' <a href="">Refresh status</a>' : ""}</p>
    <p>This request leaves your game character and progress intact.</p>
    ${code ? `<p><strong>Confirmation code</strong><code>${code}</code></p>` : ""}
    <p>Need help? Email <a href="mailto:contact@theninja-rpg.com?subject=Facebook%20data%20deletion${prefix}">contact@theninja-rpg.com</a>.
      If you have a code, share only the first 12 characters. Keep the full link private.</p>
  </main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}
