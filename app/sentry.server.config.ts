// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { stripQueryMetricUserAttributes } from "@/libs/queryTelemetry";
import { RATE_LIMIT_MESSAGES } from "@/libs/rateLimitMessages";
import { SENTRY_BASE_OPTIONS } from "@/libs/sentryOptions";
import { PRIVATE_COMMANDER_MESSAGE, PRIVATE_SPAR_MESSAGE } from "@/libs/battlePrivacy";

Sentry.init({
  ...SENTRY_BASE_OPTIONS,
  // NODE_ENV is "production" for every Vercel build, so VERCEL_ENV is what separates
  // production from preview deployments.
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  beforeSendMetric: stripQueryMetricUserAttributes,

  // Which server errors to ignore
  ignoreErrors: [
    "Unauthorized for tRPC endpoint",
    "You are acting too fast",
    // UX: the tRPC provider and manual combat actions show retry guidance. Combat
    // keeps the battle visible, clears pending state and lets its automatic driver retry.
    ...RATE_LIMIT_MESSAGES,
    // A non-fighter opening a private spar's log. UX: the battle log screen explains that
    // the spar is private; profile histories omit other players' private spars.
    PRIVATE_SPAR_MESSAGE,
    // Private Commander fights use the same lock notice and are omitted from public history.
    PRIVATE_COMMANDER_MESSAGE,
    // Stale client after a deployment: the router state tree's last element used
    // to be a boolean and is now a number, so a browser still running the
    // previous build fails Next's schema check on every RSC request. UX: the
    // failed RSC fetch makes Next fall back to a full page load, and the client
    // picks up the new build in the process, so it self-heals on that navigation.
    "The router state header was sent but could not be parsed.",
  ],
});
