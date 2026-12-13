import { nanoid } from "nanoid";
import { z } from "zod";
import {
  LIVE_ACTIVITY_KINDS,
  LIVE_ACTIVITY_MAX_PER_KIND,
  PUSH_CATEGORIES,
  PUSH_MAX_DEVICES_PER_USER,
  PUSH_PLATFORMS,
  type PushCategory,
} from "@/drizzle/constants";
import { findUserIdentityById } from "@/queries/profile";
import {
  deleteUserDeviceForEvictExcessDevices,
  deleteUserDeviceForUnregisterDevice,
  deleteUserLiveActivityForEndActivity,
  deleteUserLiveActivityForEvictExcessActivities,
  findStoreUserIdAliasForIsLivePushUser,
  insertUserDeviceForRegisterDevice,
  insertUserLiveActivityForRegisterActivity,
  insertUserPushPreferenceForSetPreference,
  selectUserDeviceForGetPreferences,
  selectUserDeviceForRegisterDevice,
  selectUserLiveActivityForRegisterActivity,
  selectUserPushPreferenceForGetPreferences,
} from "@/queries/push";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { deliveryTest, isPushEnabled, sendPushToUsers } from "@/server/utils/push";
import { unregisterDeviceSchema } from "@/validators/push";

/**
 * APNs tokens are 64 hex characters; FCM registration tokens are longer and documented as
 * variable length, so the upper bound matches the column rather than either format.
 */
const registerDeviceSchema = z.object({
  token: z.string().min(32).max(512),
  platform: z.enum(PUSH_PLATFORMS),
  appVersion: z.string().max(32).optional(),
  locale: z.string().max(16).optional(),
});

const setPushPreferenceSchema = z.object({
  category: z.enum(PUSH_CATEGORIES),
  enabled: z.boolean(),
});

const registerActivitySchema = z.object({
  activityId: z.string().min(1).max(191),
  kind: z.enum(LIVE_ACTIVITY_KINDS),
  /** APNs token addressing this one activity, not the device. */
  pushToken: z.string().min(32).max(512),
  endsAt: z.date(),
});

const endActivitySchema = z.object({
  activityId: z.string().min(1).max(191),
});

export const pushRouter = createTRPCRouter({
  /**
   * Bind a device token to the signed-in account. The token is the unique key, so a phone
   * that signs into a second account moves rather than duplicating, and a re-register
   * from the same account is just a heartbeat.
   */
  registerDevice: protectedProcedure
    .input(registerDeviceSchema)
    .output(baseServerResponse.extend({ widgetToken: z.string().nullish() }))
    .mutation(async ({ ctx, input }) => {
      if (!(await isLivePushUser(ctx.drizzle, ctx.userId))) {
        return {
          success: false,
          message: "Character no longer exists",
          widgetToken: null,
        };
      }
      const now = new Date();
      // Rotated on every registration, so a device that changes hands cannot keep reading
      // the previous account's status.
      const widgetToken = nanoid(32);
      await insertUserDeviceForRegisterDevice(
        ctx.drizzle,
        ctx,
        input,
        widgetToken,
        now,
      );
      // The row this would evict is one the account owns, and a retirement purges the lot.
      const others = await selectUserDeviceForRegisterDevice(ctx.drizzle, ctx, input);
      await evictExcessDevices(ctx.drizzle, others);
      return {
        success: true,
        message: "Device registered for notifications",
        widgetToken,
      };
    }),

  /**
   * Called on sign-out so the next player on this phone does not inherit the alerts.
   *
   * Public on purpose: by the time the app knows it is signed out, Clerk has already
   * cleared the session, so a protected procedure would be rejected by both the client
   * guard and the server at exactly the moment it is needed, leaving the device bound to
   * the previous account. Authority comes from the device token plus the rotating widget
   * credential minted by the last successful bind. Requiring both also makes an old
   * account's late cleanup harmless after a new account has rebound the same OS token.
   * Listed in PUBLIC_MUTATIONS.
   */
  unregisterDevice: publicProcedure
    .input(unregisterDeviceSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      await deleteUserDeviceForUnregisterDevice(ctx.drizzle, input);
      return { success: true, message: "Device unregistered" };
    }),

  /**
   * Every category, with the player's choice applied. Only opt-outs are stored, so a
   * category with no row reads as enabled.
   */
  getPreferences: protectedProcedure
    .output(
      z.object({
        pushEnabled: z.boolean(),
        categories: z.array(
          z.object({ category: z.enum(PUSH_CATEGORIES), enabled: z.boolean() }),
        ),
        deviceCount: z.number(),
      }),
    )
    .query(async ({ ctx }) => {
      const [preferences, devices] = await Promise.all([
        selectUserPushPreferenceForGetPreferences(ctx.drizzle, ctx),
        selectUserDeviceForGetPreferences(ctx.drizzle, ctx),
      ]);
      const stored = new Map<PushCategory, boolean>(
        preferences.map((row) => [row.category, row.enabled]),
      );
      return {
        pushEnabled: isPushEnabled(),
        categories: PUSH_CATEGORIES.map((category) => ({
          category,
          enabled: stored.get(category) ?? true,
        })),
        deviceCount: devices.length,
      };
    }),

  setPreference: protectedProcedure
    .input(setPushPreferenceSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      if (!(await isLivePushUser(ctx.drizzle, ctx.userId))) {
        return errorResponse("Character no longer exists");
      }
      const updatedAt = new Date();
      await insertUserPushPreferenceForSetPreference(
        ctx.drizzle,
        ctx,
        input,
        updatedAt,
      );
      return {
        success: true,
        message: `${input.category} notifications ${input.enabled ? "enabled" : "disabled"}`,
      };
    }),

  /**
   * Record a Live Activity the device just started, so the server can push updates to it.
   * Re-registering the same activity refreshes its token, while another device gets a row
   * of its own. Older activities of the kind beyond `LIVE_ACTIVITY_MAX_PER_KIND` are
   * evicted, so the account cannot grow the fan-out of a single update.
   */
  registerActivity: protectedProcedure
    .input(registerActivitySchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      if (!(await isLivePushUser(ctx.drizzle, ctx.userId))) {
        return errorResponse("Character no longer exists");
      }
      const createdAt = new Date();
      await insertUserLiveActivityForRegisterActivity(
        ctx.drizzle,
        ctx,
        input,
        createdAt,
      );
      // Concurrent registrations can each read before the other's insert and leave the
      // account briefly over the cap; the next registration evicts the surplus, and the
      // fan-out applies the same cap, so the excess costs only rows.
      const others = await selectUserLiveActivityForRegisterActivity(
        ctx.drizzle,
        ctx,
        input,
      );
      await evictExcessActivities(ctx.drizzle, ctx, others);
      return { success: true, message: "Activity registered" };
    }),

  /** Called when this device ends an activity locally, without touching another device. */
  endActivity: protectedProcedure
    .input(endActivitySchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      if (!(await isLivePushUser(ctx.drizzle, ctx.userId))) {
        return errorResponse("Character no longer exists");
      }
      // A rename moves this row to the new id before the old one stops resolving, so an
      // end arriving under the old id matches nothing and the countdown keeps its row.
      await deleteUserLiveActivityForEndActivity(ctx.drizzle, ctx, input);
      return { success: true, message: "Activity ended" };
    }),

  /** Send a test alert to the player's own devices, so they can confirm delivery. */
  sendTest: protectedProcedure.output(baseServerResponse).mutation(async ({ ctx }) => {
    if (!isPushEnabled()) return errorResponse("Push is not configured on this server");
    const summary = await sendPushToUsers(ctx.drizzle, [ctx.userId], deliveryTest());
    if (summary.sent === 0) {
      return errorResponse(
        "No device received the test. Check that Announcements are on in App settings and notifications are allowed for TheNinja-RPG on your device.",
      );
    }
    return {
      success: true,
      message: `Test sent to ${summary.sent} device${summary.sent === 1 ? "" : "s"}`,
    };
  }),
});

/**
 * Whether the account a push write names is still there. Deletion lays its tombstone down
 * before it removes the row, so this refuses for the whole of a deletion. A write that
 * overlaps one can leave a row the purge has already passed; the fan-out never reads it,
 * since it addresses live recipients, and the next registration of the token replaces it.
 * That is cheap enough to keep this a plain read ahead of a plain write.
 */
const isLivePushUser = async (
  client: DrizzleClient,
  userId: string,
): Promise<boolean> => {
  const [liveUser, retiredIdentity] = await Promise.all([
    findUserIdentityById(client, userId),
    findStoreUserIdAliasForIsLivePushUser(client, userId),
  ]);
  return !!liveUser && !retiredIdentity;
};

/**
 * Keep the newest devices and drop the rest. Without this a player who reinstalls
 * repeatedly accumulates dead tokens that every fan-out then has to try.
 */
const evictExcessDevices = async (client: DrizzleClient, others: { id: string }[]) => {
  // `others` excludes the device that just registered, so the cap it is measured against
  // is one lower: that device holds the first slot and is never a candidate here.
  const excess = others.slice(PUSH_MAX_DEVICES_PER_USER - 1).map((device) => device.id);
  if (excess.length === 0) return;
  await deleteUserDeviceForEvictExcessDevices(client, excess);
};

/**
 * Keep the newest activities of a kind and drop the rest. A device shows one activity per
 * kind, so anything past the cap is an abandoned or fabricated registration.
 */
const evictExcessActivities = async (
  client: DrizzleClient,
  ctx: { userId: string },
  others: { id: string }[],
) => {
  // `others` excludes the activity that just registered, which holds the first slot.
  const excess = others.slice(LIVE_ACTIVITY_MAX_PER_KIND - 1).map((row) => row.id);
  if (excess.length === 0) return;
  await deleteUserLiveActivityForEvictExcessActivities(client, ctx, excess);
};
