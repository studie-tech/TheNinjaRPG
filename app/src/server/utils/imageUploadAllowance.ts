import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { AVATAR_UPLOAD_DAILY_LIMIT } from "@/drizzle/constants";
import { strictRateLimit } from "@/server/utils/rateLimit";

const imageUploadLimiter = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(AVATAR_UPLOAD_DAILY_LIMIT, "1 d"),
  prefix: "image-upload",
});

/**
 * Reserve one attempt from the daily allowance shared by every moderated player image
 * destination (avatars, content artwork, concept art, ANBU, clan and tournament images).
 * The limiter counts atomically, so parallel uploads cannot all pass one remaining slot.
 */
export const claimImageUploadAllowance = (userId: string) =>
  strictRateLimit("image upload", () => imageUploadLimiter.limit(userId));
