import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { strictRateLimit } from "@/server/utils/rateLimit";

const shadowLimiter = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(5, "10 m"),
  prefix: "moderation-shadow",
});
/** Bound paid evaluations across workers and fail closed when the limiter cannot confirm admission. */
export const claimModerationShadowBudget = (userId: string) =>
  strictRateLimit("shadow evaluation", () => shadowLimiter.limit(userId));
