import path from "node:path";
import { sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import type TextToSVG from "text-to-svg";
import { z } from "zod";
import {
  getAwardReputationUserUpdate,
  getSetEventGameSettingUserUpdate,
} from "@/deltas/misc";
import {
  AdClickConsents,
  AdClickIdTypes,
  Sentiment,
  TRAINING_CAPTCHA_REFRESHES_PER_MINUTE,
} from "@/drizzle/constants";
import {
  captchaAnswerMatches,
  randomCaptchaValue,
  showTrainingCapcha,
} from "@/libs/captcha";
import { getExperimentAssignments } from "@/libs/experimentAnalytics";
import {
  fetchDmgConfig,
  updateDmgConfig,
  updateGameSetting,
} from "@/libs/gamesettings";
import { parseWallpaperVariant } from "@/libs/wallpaperExperiment";
import {
  deleteLinkedAdClicksForWithdrawnConsent,
  deleteUnlinkedAdClickForWithdrawnConsent,
  insertAdClickForTrackVisitor,
} from "@/queries/adConversions";
import {
  deleteEmailReminderForDeleteEmailReminder,
  fetchEmailReminder,
  findUserEmailReminder,
  updateEmailReminderForToggleEmailReminder,
} from "@/queries/emailReminder";
import { findGameSettingByName } from "@/queries/gamesettings";
import {
  deleteJutsuEquipLimit,
  fetchJutsuEquipLimits,
  saveJutsuEquipLimit,
} from "@/queries/jutsuEquipLimit";
import {
  countCaptchaForRefreshCaptcha,
  countSupportReviewForReviewSupportWithAI,
  fetchGameAssets,
  findCaptchaForGenerateCaptcha,
  findCaptchaForSolvedCaptchaRecently,
  findConversationForGetGlobalTavernEnabled,
  insertAbEventForTrackVisitor,
  insertCaptchaForGenerateCaptcha,
  insertNotificationForSubmitNotification,
  insertSupportReviewForReviewSupportWithAI,
  insertUserRewardsForAwardReputation,
  insertVisitorLogForTrackVisitor,
  listNotificationForGetPreviousNotifications,
  listUserDataForAwardReputation,
  listUserIdsMatchingUsername,
  listUserRewardsForGetAllAwards,
  updateCaptchaForRefreshCaptcha,
  updateCaptchaForValidateCaptcha,
  updateConversationForToggleGlobalTavern,
  updateUserDataForAwardReputation,
  updateUserDataForSubmitNotification,
} from "@/queries/misc";
import { fetchAllGameSettings, fetchUser } from "@/queries/profile";
import {
  deleteSharedCooldown,
  fetchSharedCooldowns,
  upsertSharedCooldown,
} from "@/queries/sharedCooldown";
import { findMembershipUserCache } from "@/queries/socialUserCache";
import {
  completeCurrencyAwardAudits,
  insertCurrencyAwardAuditIntents,
} from "@/queries/staffAudit";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
  ratelimitMiddleware,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { AD_CLICK_ID_PATTERN, adClickConsentFor } from "@/server/utils/adConversions";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { offsetPage } from "@/server/utils/pagination";
import {
  isStaffAuditConflict,
  requireStaffAuditWrite,
} from "@/server/utils/staffAudit";
import {
  canAwardReputation,
  canEnableGlobalTavern,
  canModifyCombatSettings,
  canModifyEventGains,
  canSubmitNotification,
} from "@/utils/permissions";
import { secondsFromNow } from "@/utils/time";
import { confSchema } from "@/validators/combat";
import {
  equipLimitCategorySchema,
  jutsuEquipLimitSchema,
} from "@/validators/jutsuEquipLimit";
import { changeSettingSchema } from "@/validators/misc";
import { awardSchema } from "@/validators/reputation";
import {
  sharedCooldownSchema,
  sharedCooldownTagSchema,
} from "@/validators/sharedCooldown";
import { userDeltaResponseSchema } from "@/validators/userCache";

// Filtering schema for listing awards
const awardsFilteringSchema = z.object({
  rewardType: z.enum(["all", "reputation", "money", "both"]).prefault("all"),
  awardedTo: z.string().optional(), // receiver username contains
  awardedBy: z.string().optional(), // awardedBy username contains
  date: z.string().optional(),
});

const trackVisitorSchema = z.object({
  ref: z.string().max(191).optional(),
  utmSource: z.string().max(191).optional(),
  // Long-lived tabs can report artwork from a completed experiment. Keep the visit
  // while discarding assignments that cannot belong to the current experiment.
  wallpaperVariant: z.string().max(191).nullish().transform(parseWallpaperVariant),
  // Validated in the procedure, so a malformed click ID never drops the visit itself.
  adClick: z
    .object({
      clickId: z.string().max(512),
      clickIdType: z.enum(AdClickIdTypes),
      marketingConsent: z.enum(AdClickConsents),
    })
    .optional(),
});

export const miscRouter = createTRPCRouter({
  trackVisitor: publicProcedure
    .meta({ mcp: { description: "Track visitor for analytics" } })
    .input(trackVisitorSchema)
    // Whether the ad click was kept, so the device may remember it until registration.
    .output(baseServerResponse.extend({ isAdClickKept: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      // Only track if not logged in
      if (ctx.userId) return { success: true, message: "Already logged in" };
      const ip = ctx.userIp ?? "unknown";
      if (ip === "unknown") return { success: false, message: "No IP detected" };

      const experiments = getExperimentAssignments({
        wallpaperVariant:
          input.wallpaperVariant === ctx.wallpaperVariant
            ? ctx.wallpaperVariant
            : undefined,
      });

      const adClick =
        input.adClick && AD_CLICK_ID_PATTERN.test(input.adClick.clickId)
          ? input.adClick
          : null;
      const adClickConsent = adClick
        ? adClickConsentFor(adClick.marketingConsent, ctx.userCountry)
        : null;

      // Insert new visitor and log AB test loaded events (if applicable) in parallel
      await Promise.all([
        insertVisitorLogForTrackVisitor(ctx.drizzle, ip, input, ctx),
        ...(adClick && adClickConsent
          ? [
              insertAdClickForTrackVisitor(ctx.drizzle, {
                clickId: adClick.clickId,
                clickIdType: adClick.clickIdType,
                ip,
                consent: adClickConsent,
              }),
            ]
          : []),
        ...experiments.map((experiment) =>
          insertAbEventForTrackVisitor(ctx.drizzle, experiment, input, ip, ctx),
        ),
      ]);
      return {
        success: true,
        message: "Visitor tracked",
        isAdClickKept: Boolean(adClick && adClickConsent),
      };
    }),
  // Public: a visitor can decline marketing cookies before or after signing in.
  withdrawAdClickConsent: publicProcedure
    .meta({ mcp: { description: "Forget the visitor's Google Ads click" } })
    .input(z.object({ clickId: z.string().max(512).optional() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      if (!input.clickId && !ctx.userId) {
        return { success: true, message: "No ad click to forget" };
      }
      await Promise.all([
        ...(input.clickId
          ? [deleteUnlinkedAdClickForWithdrawnConsent(ctx.drizzle, input.clickId)]
          : []),
        ...(ctx.userId
          ? [deleteLinkedAdClicksForWithdrawnConsent(ctx.drizzle, ctx.userId)]
          : []),
      ]);
      return { success: true, message: "Ad click forgotten" };
    }),
  getAllGameAssetNames: publicProcedure
    .meta({ mcp: { description: "Get all game asset names" } })
    .input(z.object({ ids: z.array(z.string()) }).nullish())
    .query(async ({ ctx, input }) => {
      return await fetchGameAssets(ctx.drizzle, input?.ids);
    }),
  getCaptcha: protectedProcedure
    .meta({ mcp: { description: "Get captcha for verification" } })
    .use(ratelimitMiddleware)
    .query(async ({ ctx }) => {
      return await generateCaptcha(ctx.drizzle, ctx.userId);
    }),
  refreshCaptcha: protectedProcedure
    .meta({ mcp: { description: "Replace the pending captcha with a new one" } })
    .use(ratelimitMiddleware)
    .output(baseServerResponse)
    .mutation(async ({ ctx }) => {
      return await refreshCaptcha(ctx.drizzle, ctx.userId);
    }),
  verifyCaptcha: protectedProcedure
    .meta({ mcp: { description: "Answer the pending training captcha" } })
    .use(ratelimitMiddleware)
    .input(z.object({ guess: z.string().trim().min(1).max(20) }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // A correct answer starts the grace window that every training action checks
      if (await validateCaptcha(ctx.drizzle, ctx.userId, input.guess)) {
        return { success: true, message: "Verified" };
      }
      return errorResponse("That wasn't right, try this new one");
    }),
  submitNotification: protectedProcedure
    .input(z.object({ content: z.string().min(2).max(10000), senderId: z.string() }))
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query data
      const [user, otherSender] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        input.senderId !== ctx.userId
          ? fetchUser(ctx.drizzle, input.senderId)
          : undefined,
      ]);
      const sender = otherSender ?? user;
      // Guards
      if (!canSubmitNotification(user.role)) return errorResponse("Not allowed");
      if (user.userId !== sender.userId && !sender.isAi) {
        return errorResponse("You or an AI must be marked as sender");
      }
      // Update database
      const announcement = await insertNotificationForSubmitNotification(
        ctx.drizzle,
        sender,
        input,
      );
      await updateUserDataForSubmitNotification(
        ctx.drizzle,
        Number(announcement.insertId),
      );
      return { success: true, message: "Notification sent" };
    }),
  getPreviousNotifications: protectedProcedure
    .meta({
      mcp: { description: "Get paginated notifications history" },
    })
    .input(
      z.object({
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(500),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { skip, cursorAfter } = offsetPage(input);
      const results = await listNotificationForGetPreviousNotifications(
        ctx.drizzle,
        skip,
        input,
      );
      const nextCursor = cursorAfter(results);
      return {
        data: results,
        nextCursor: nextCursor,
      };
    }),
  getSetting: publicProcedure
    .meta({ mcp: { description: "Get a game setting by name" } })
    .input(z.object({ name: z.string() }))
    .query(async ({ ctx, input }) => {
      const setting = await findGameSettingByName(ctx.drizzle, input.name);
      return setting ?? null;
    }),
  getGlobalTavernEnabled: publicProcedure
    .meta({ mcp: { description: "Check if global tavern is enabled" } })
    .query(async ({ ctx }) => {
      const convo = await findConversationForGetGlobalTavernEnabled(ctx.drizzle);
      // Default to enabled if conversation not found
      return convo?.isEnabled ?? true;
    }),
  toggleGlobalTavern: protectedProcedure
    .input(z.object({ enabled: z.boolean() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, convo] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findConversationForGetGlobalTavernEnabled(ctx.drizzle),
      ]);
      // Guards
      if (!canEnableGlobalTavern(user.role)) return errorResponse("Not allowed");
      if (!convo) return errorResponse("Global conversation not found");
      // Update the Global conversation's isEnabled field
      await updateConversationForToggleGlobalTavern(ctx.drizzle, input, convo);
      return {
        success: true,
        message: `Global tavern ${input.enabled ? "enabled" : "disabled"}`,
      };
    }),
  setEventGameSetting: protectedProcedure
    .input(changeSettingSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, settings] = await Promise.all([
        input.setting === "regenGainMultiplier"
          ? findMembershipUserCache(ctx.drizzle, ctx.userId)
          : fetchUser(ctx.drizzle, ctx.userId),
        input.setting === "regenGainMultiplier"
          ? fetchAllGameSettings(ctx.drizzle)
          : undefined,
      ]);
      if (!user) return errorResponse("User not found");
      // Guards
      if (!canModifyEventGains(user.role)) return errorResponse("Not allowed");
      // Update
      const setting = {
        name: input.setting,
        value: parseInt(input.multiplier, 10),
        time: secondsFromNow(input.days * 24 * 3600),
      };
      await updateGameSetting(ctx.drizzle, setting.name, setting.value, setting.time);
      const changedSettings = [
        ...(settings ?? []).filter((entry) => entry.name !== setting.name),
        { ...setting, id: "" },
      ];
      return {
        success: true,
        message: `Setting set to: ${input.multiplier}X`,
        ...getSetEventGameSettingUserUpdate({
          inputSetting: input.setting,
          user,
          changedSettings,
          setting,
        }),
      };
    }),
  getJutsuEquipLimits: publicProcedure.query(({ ctx }) =>
    fetchJutsuEquipLimits(ctx.drizzle),
  ),
  setJutsuEquipLimit: protectedProcedure
    .input(jutsuEquipLimitSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canModifyCombatSettings(user.role)) return errorResponse("Not allowed");
      await saveJutsuEquipLimit(ctx.drizzle, input);
      return { success: true, message: "Jutsu equip limits saved" };
    }),
  removeJutsuEquipLimit: protectedProcedure
    .input(z.object({ category: equipLimitCategorySchema }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canModifyCombatSettings(user.role)) return errorResponse("Not allowed");
      await deleteJutsuEquipLimit(ctx.drizzle, input.category);
      return { success: true, message: "Jutsu equip limits removed" };
    }),
  getSharedCooldowns: protectedProcedure.query(async ({ ctx }) => {
    const [user, cooldowns] = await Promise.all([
      fetchUser(ctx.drizzle, ctx.userId),
      fetchSharedCooldowns(ctx.drizzle),
    ]);
    if (!canModifyCombatSettings(user.role))
      throw serverError("FORBIDDEN", "Not allowed");
    return cooldowns;
  }),
  setSharedCooldown: protectedProcedure
    .input(sharedCooldownSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canModifyCombatSettings(user.role)) return errorResponse("Not allowed");
      await upsertSharedCooldown(ctx.drizzle, input);
      return { success: true, message: "Shared cooldown saved" };
    }),
  removeSharedCooldown: protectedProcedure
    .input(z.object({ tag: sharedCooldownTagSchema }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canModifyCombatSettings(user.role)) return errorResponse("Not allowed");
      await deleteSharedCooldown(ctx.drizzle, input.tag);
      return { success: true, message: "Shared cooldown removed" };
    }),
  getDmgConfig: publicProcedure
    .meta({
      mcp: { description: "Get the current damage formula config" },
    })
    .query(async ({ ctx }) => {
      return await fetchDmgConfig(ctx.drizzle);
    }),
  setDmgConfig: protectedProcedure
    .input(confSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Guards
      if (!canModifyCombatSettings(user.role)) return errorResponse("Not allowed");
      await updateDmgConfig(ctx.drizzle, input);
      return { success: true, message: "Damage config updated" };
    }),
  awardReputation: protectedProcedure
    .input(awardSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      // Fetch admin user
      const admin = await fetchUser(ctx.drizzle, ctx.userId);

      // Guard checks section
      if (admin.isBanned || !canAwardReputation(admin.role)) {
        return errorResponse("Not authorized to award points");
      }

      // Fetch all target users in a single query
      const users = await listUserDataForAwardReputation(ctx.drizzle, input);

      // Check if any users are missing
      if (users.length !== input.userIds.length) {
        return errorResponse("One or more users not found");
      }

      // Currency columns store whole points; receipts and delivery use the same explicit rounding.
      const reputationAmount = Math.round(input.reputationAmount ?? 0);
      const moneyAmount = Math.round(input.moneyAmount ?? 0);
      if (!(reputationAmount || moneyAmount))
        return errorResponse("Choose a reward of at least one whole point or ryo");
      // Create rewards records for all users
      const rewardsToInsert = users.map((user) => ({
        id: nanoid(),
        awardedById: admin.userId,
        receiverId: user.userId,
        reputationAmount,
        moneyAmount,
        reason: input.reason,
      }));

      if (!(input.reputationAmount || input.moneyAmount))
        return errorResponse("Choose a non-zero reward");
      // Variable receipt/reward inserts cannot be coupled to every recipient with a single UPDATE.
      let credited: { rowsAffected: number };
      try {
        credited = await retryOnDeadlock(() =>
          ctx.drizzle.transaction(async (tx) => {
            const correlationId = nanoid();
            const receipts = rewardsToInsert.map((reward) => ({
              id: nanoid(),
              sourceId: reward.id,
              targetId: reward.receiverId,
            }));
            requireStaffAuditWrite(
              (
                await insertCurrencyAwardAuditIntents(tx, {
                  actorId: admin.userId,
                  actorRole: admin.role,
                  correlationId,
                  receipts,
                  reputationAmount,
                  moneyAmount,
                  reason: input.reason,
                })
              ).rowsAffected,
              users.length,
            );
            await insertUserRewardsForAwardReputation(tx, rewardsToInsert);
            const result = await updateUserDataForAwardReputation(tx, {
              ...input,
              reputationAmount,
              moneyAmount,
            });
            requireStaffAuditWrite(result.rowsAffected, users.length);
            requireStaffAuditWrite(
              (await completeCurrencyAwardAudits(tx, correlationId, admin.userId))
                .rowsAffected,
              users.length,
            );
            return result;
          }),
        );
      } catch (error) {
        if (isStaffAuditConflict(error))
          return errorResponse("A reward participant changed. Refresh and retry.");
        throw error;
      }

      return {
        success: true,
        // Reputation changes advance quest and achievement objectives on the next profile fetch.
        ...getAwardReputationUserUpdate({
          inputReputationAmount: input.reputationAmount,
          inputUserIds: input.userIds,
          ctxUserId: ctx.userId,
          admin,
          creditedRowsAffected: credited.rowsAffected,
          usersLength: users.length,
          inputMoneyAmount: input.moneyAmount,
        }),
        message: `Rewards awarded successfully to ${users.length} user(s)`,
      };
    }),

  getAllAwards: publicProcedure
    .meta({ mcp: { description: "Get all reputation awards" } })
    .input(
      awardsFilteringSchema.extend({
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(500),
      }),
    )
    .query(async ({ ctx, input }) => {
      const limit = input.limit;
      const { skip, cursorAfter } = offsetPage(input);

      // Resolve username filters to userId arrays (done upfront to keep main query simple)
      const [receiverIds, awardedByIds] = await Promise.all([
        input.awardedTo
          ? listUserIdsMatchingUsername(ctx.drizzle, input.awardedTo).then((rows) =>
              rows.map((r) => r.userId),
            )
          : Promise.resolve<string[]>([]),
        input.awardedBy
          ? listUserIdsMatchingUsername(ctx.drizzle, input.awardedBy).then((rows) =>
              rows.map((r) => r.userId),
            )
          : Promise.resolve<string[]>([]),
      ]);

      // Compute date range for a given day if provided (UTC day)
      const dayStart = input.date ? new Date(input.date) : undefined;
      const dayEnd = dayStart ? new Date(dayStart) : undefined;
      if (dayEnd) dayEnd.setDate(dayEnd.getDate() + 1);

      const results = await listUserRewardsForGetAllAwards(
        ctx.drizzle,
        skip,
        limit,
        input,
        dayStart,
        dayEnd,
        receiverIds,
        awardedByIds,
      );

      const nextCursor = cursorAfter(results);
      return { data: results, nextCursor: nextCursor };
    }),

  getPersonalEmailReminder: protectedProcedure
    .meta({ mcp: { description: "Get user's email reminder settings" } })
    .query(async ({ ctx }) => {
      const reminder = await findUserEmailReminder(ctx.drizzle, ctx);
      return reminder ?? null;
    }),

  getEmailReminder: publicProcedure
    .meta({ mcp: { description: "Get email reminder by secret" } })
    .input(z.object({ email: z.email(), secret: z.string() }))
    .query(async ({ ctx, input }) => {
      const result = await fetchEmailReminder(ctx.drizzle, input.email, input.secret);
      return result ?? null;
    }),

  toggleEmailReminder: publicProcedure
    .meta({ mcp: { description: "Toggle email reminder on/off" } })
    .input(
      z.object({
        email: z.email(),
        secret: z.string(),
        disabled: z.boolean(),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Find the email reminder
      const reminder = await fetchEmailReminder(ctx.drizzle, input.email, input.secret);

      if (!reminder) {
        return errorResponse("Email reminder not found");
      }

      // Update the disabled status
      const result = await updateEmailReminderForToggleEmailReminder(
        ctx.drizzle,
        input,
      );

      if (result.rowsAffected === 0) {
        return { success: false, message: "Failed to update email reminder" };
      }

      return {
        success: true,
        message: `Email reminders ${input.disabled ? "disabled" : "enabled"} successfully`,
      };
    }),

  deleteEmailReminder: publicProcedure
    .meta({ mcp: { description: "Delete email reminder" } })
    .input(
      z.object({
        email: z.email(),
        secret: z.string(),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Find the email reminder
      const reminder = await fetchEmailReminder(ctx.drizzle, input.email, input.secret);

      if (!reminder) {
        return errorResponse("Email reminder not found");
      }

      // Delete the email reminder
      const result = await deleteEmailReminderForDeleteEmailReminder(
        ctx.drizzle,
        input,
      );

      if (result.rowsAffected === 0) {
        return errorResponse("Failed to delete email reminder");
      }

      return {
        success: true,
        message: "Email reminder deleted successfully",
      };
    }),

  reviewSupportWithAI: protectedProcedure
    .meta({ mcp: { description: "Submit AI support chat review" } })
    .input(
      z.object({
        apiRoute: z.string(),
        chatHistory: z.array(z.any()),
        sentiment: z.enum(Sentiment),
      }),
    )
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const reviewsToday = await countSupportReviewForReviewSupportWithAI(
        ctx.drizzle,
        ctx.userId,
      );
      // Guard
      if (reviewsToday >= 5) {
        return errorResponse(
          "You have reached the maximum number of reviews for today",
        );
      }
      // Insert
      await insertSupportReviewForReviewSupportWithAI(ctx.drizzle, ctx, input);
      return { success: true, message: "Review submitted" };
    }),
});

/**
 * `Captcha.createdAt` stores its event time one day ahead (the column default), which the
 * cleaner's 30-day expiry is measured against; comparisons and refreshes keep that offset.
 */
const captchaNow = sql`CURRENT_TIMESTAMP(3) + INTERVAL 1 DAY`;

/**
 * Whether the user solved a captcha within `TRAINING_CAPTCHA_SOLVED_GRACE_MINUTES`.
 */
export const solvedCaptchaRecently = async (client: DrizzleClient, userId: string) => {
  const solved = await findCaptchaForSolvedCaptchaRecently(client, userId, captchaNow);
  return Boolean(solved);
};

/**
 * Generate the user's pending captcha image, reusing an unanswered one. Returns no image
 * while a recent solve still covers training, so the page hides the challenge.
 */
export const generateCaptcha = async (client: DrizzleClient, userId: string) => {
  // Fetch
  const [current, recentlySolved] = await Promise.all([
    findCaptchaForGenerateCaptcha(client, userId),
    solvedCaptchaRecently(client, userId),
  ]);
  if (recentlySolved) return { svg: null };
  // Value to guess
  const value = current?.value ?? randomCaptchaValue();
  const svg = await renderCaptchaSvg(value);
  // Insert into database
  if (!current) {
    // Create a new captcha
    await insertCaptchaForGenerateCaptcha(client, userId, value);
  }
  // Return svg & hash
  return { svg };
};

/**
 * Render a captcha value as dark glyphs on a light card, spaced one per slot, so it stays
 * high-contrast on the dark game UI.
 */
const renderCaptchaSvg = async (value: string) => {
  const textToSVG = await loadCaptchaFont();
  const [fontSize, slot, padding, height] = [48, 44, 16, 72];
  const width = 2 * padding + slot * value.length;
  const glyphs = [...value].map((char, i) =>
    textToSVG.getPath(char, {
      x: padding + slot * i + slot / 2,
      y: height / 2,
      fontSize,
      anchor: "center middle",
      attributes: { fill: "#111111" },
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" rx="8" fill="#ffffff"/>${glyphs.join("")}</svg>`;
};

/**
 * Load and parse the captcha font once per server process. The library is imported on
 * first use so routes that never render a captcha do not pay for it; a failed load is
 * dropped so the next render retries.
 */
let captchaFont: Promise<TextToSVG> | undefined;
const loadCaptchaFont = () =>
  (captchaFont ??= import("text-to-svg")
    .then(({ default: TextToSVG }) =>
      TextToSVG.loadSync(path.resolve("./fonts/OpenSans.ttf")),
    )
    .catch((error: unknown) => {
      captchaFont = undefined;
      throw error;
    }));

/**
 * Replace the user's pending captcha with a new one, consuming the old one as failed.
 * At most `TRAINING_CAPTCHA_REFRESHES_PER_MINUTE` captchas are created per minute.
 */
export const refreshCaptcha = async (client: DrizzleClient, userId: string) => {
  // Query
  const recent = await countCaptchaForRefreshCaptcha(client, userId, captchaNow);
  // Guard
  if (recent >= TRAINING_CAPTCHA_REFRESHES_PER_MINUTE) {
    return errorResponse("Too many new captchas, wait a minute and try again");
  }
  // Mutate
  await updateCaptchaForRefreshCaptcha(client, userId);
  await generateCaptcha(client, userId);
  return { success: true, message: "New captcha generated" };
};

/**
 * Validate a guess against the user's pending captcha and consume it. A correct answer
 * restamps the row with the solve time, which starts the training grace window.
 */
export const validateCaptcha = async (
  client: DrizzleClient,
  userId: string,
  guess: string,
) => {
  // Fetch
  const current = await findCaptchaForGenerateCaptcha(client, userId);
  // Check
  if (current) {
    const success = captchaAnswerMatches(current.value, guess);
    await updateCaptchaForValidateCaptcha(client, success, captchaNow, current);
    return success;
  }
  return false;
};

/**
 * Why a stat, Energy queue or mastery training action is blocked by the captcha, or null.
 * The count rule in `showTrainingCapcha` decides when to ask; a solve then covers every
 * training action for the grace window, since Energy actions do not advance the count.
 */
export const trainingCaptchaMessage = async (
  client: DrizzleClient,
  user: Parameters<typeof showTrainingCapcha>[0] & { userId: string },
  guess: string | undefined,
) => {
  if (!showTrainingCapcha(user)) return null;
  if (await solvedCaptchaRecently(client, user.userId)) return null;
  if (!guess) return "Captcha required";
  if (!(await validateCaptcha(client, user.userId, guess))) return "Invalid captcha";
  return null;
};
