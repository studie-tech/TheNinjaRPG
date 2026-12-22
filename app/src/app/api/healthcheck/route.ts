import { listDatabaseColumns } from "@/queries/healthcheck";
import { findUserDataForGET } from "@/queries/profile";
import { drizzleDB } from "@/server/db";
import { constantTimeEquals } from "@/server/utils/constantTime";
import { findMissingColumn } from "@/server/utils/healthcheck";

/**
 * The native shells boot into a page served from the WebView's own origin and check this
 * endpoint before navigating to the site, so the request is cross-origin and needs a CORS
 * header to be readable. The allowlist covers every scheme Capacitor can be configured
 * with. The body is a constant "OK", so nothing is exposed by allowing the read.
 */
const SHELL_ORIGINS = new Set([
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);

const corsHeaders = (request: Request): Record<string, string> => {
  const origin = request.headers.get("origin");
  if (!origin || !SHELL_ORIGINS.has(origin)) return { Vary: "Origin" };
  return { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
};

/**
 * Answered so a preflight can never be what stops the native shell from launching. The
 * request the shell makes is a simple one and should not trigger this at all, but a shell
 * is expensive to fix once shipped and this costs nothing.
 */
export async function OPTIONS(request: Request) {
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(request),
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Cache-Control, Pragma",
      "Access-Control-Max-Age": "86400",
    },
  });
}

/** Probe database reachability with a user lookup and preserve CORS headers on every response. */
export async function GET(request: Request) {
  // UptimeRobot uses HEAD, served by Next through this same handler.
  if (new URL(request.url).searchParams.has("readiness")) {
    return checkReadiness(request);
  }

  const cors = corsHeaders(request);

  try {
    const user = await findUserDataForGET(drizzleDB);
    if (!user) return Response.json("User not found", { status: 404, headers: cors });
    return Response.json("OK", { headers: cors });
  } catch (cause) {
    console.error(cause);
    return Response.json("Internal server error", { status: 500, headers: cors });
  }
}

/** Keep the schema scan off the public native launch path. */
const checkReadiness = async (request: Request) => {
  const headers = { "Cache-Control": "private, no-store" };
  const secret = process.env.UPTIME_ROBOT_SECRET;
  const authorization = request.headers.get("authorization") ?? "";
  if (!secret || !constantTimeEquals(authorization, `Bearer ${secret}`)) {
    return Response.json("Unauthorized", { status: 401, headers });
  }

  try {
    const [user, columns] = await Promise.all([
      findUserDataForGET(drizzleDB),
      listDatabaseColumns(drizzleDB),
    ]);
    const missing = findMissingColumn(columns);
    if (missing) {
      console.error("Database readiness failed. Missing column", missing);
    } else if (!user) {
      console.error("Database readiness failed. No user found");
    } else {
      return Response.json("OK", { headers });
    }
  } catch (cause) {
    console.error("Database readiness failed", cause);
  }
  return Response.json("Unavailable", { status: 503, headers });
};
