// @ts-check
import { z } from "zod";

/**
 * Specify your server-side environment variables schema here.
 * This way you can ensure the app isn't built with invalid env vars.
 */
export const serverSchema = z.object({
  // Server-side destination for the same-origin anonymous consent integration.
  CONSENT_RECEIPTS_URL: z.url({ protocol: /^https$/ }).optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  TOPRANKINGAMES_WEBHOOK_SECRET: z.string().optional(),
  SHINOBIRANK_WEBHOOK_SECRET: z.string().optional(),
  WEBGAMECHARTS_WEBHOOK_SECRET: z.string().optional(),
  VOTE_POSTBACK_KEY: z.string().optional(),
  STRIPE_PRICE_NORMAL: z.string().optional(),
  STRIPE_PRICE_SILVER: z.string().optional(),
  STRIPE_PRICE_GOLD: z.string().optional(),
  STRIPE_PRICE_DIAMOND: z.string().optional(),
  SHOPIFY_STORE_DOMAIN: z.string().regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/).or(z.literal("")).optional(),
  SHOPIFY_STOREFRONT_ACCESS_TOKEN: z.string().min(1).or(z.literal("")).optional(),
  MERCH_CHECKOUT_ENABLED: z.enum(["true", "false"]).optional(),
  OPENAI_API_KEY: z.string().optional(),
  PUSHER_APP_ID: z.string().optional(),
  PUSHER_APP_SECRET: z.string().optional(),
  DATABASE_URL: z.url().optional(),
  DEV_DATABASE_URL: z.url().optional(),
  NODE_ENV: z.enum(["development", "test", "production"]),
  /**
   * Pull zone in front of production; unset serves everything from the app itself. Its
   * value becomes a script-src host and the scheme the zone pulls over, so only a bare
   * https origin is accepted.
   */
  CDN_URL: z
    .url({ protocol: /^https$/ })
    .refine(
      (value) => URL.canParse(value) && value.replace(/\/+$/, "") === new URL(value).origin,
      { message: "CDN_URL must be a bare origin, without a path" },
    )
    .or(z.literal(""))
    .optional(),
  DISCORD_CONTENT_UPDATES: z.url().optional(),
  DISCORD_NEWS_UPDATES: z.url().optional(),
  DISCORD_EVENT_UPDATES: z.union([z.url(), z.literal("")]).optional(),
  DISCORD_RAIDS_ROLE_ID: z.union([z.string().regex(/^\d{1,20}$/), z.literal("")]).optional(),
  DISCORD_WARS_ROLE_ID: z.union([z.string().regex(/^\d{1,20}$/), z.literal("")]).optional(),
  DISCORD_TERRITORY_WARS_ROLE_ID: z.union([z.string().regex(/^\d{1,20}$/), z.literal("")]).optional(),
  /**
   * Discord account linking with Linked Roles (docs/DiscordLinking.md). Stays off unless
   * DISCORD_LINKING_ENABLED is "true" and the application, bot, guild and encryption key
   * below are all configured.
   */
  DISCORD_LINKING_ENABLED: z.enum(["true", "false"]).optional(),
  DISCORD_CLIENT_ID: z.string().optional(),
  DISCORD_CLIENT_SECRET: z.string().optional(),
  DISCORD_BOT_TOKEN: z.string().optional(),
  DISCORD_GUILD_ID: z.string().optional(),
  // Role the bot grants to every linked member; leave unset when Linked Roles grants it.
  DISCORD_VERIFIED_ROLE_ID: z.string().optional(),
  // JSON object of TNR village id to Discord role id, e.g. {"<villageId>":"<roleId>"}
  DISCORD_VILLAGE_ROLE_IDS: z.string().optional(),
  // JSON object of rank (STUDENT, GENIN, CHUNIN, JONIN, ELITE JONIN, or OUTLAW <rank>)
  // to Discord role id, e.g. {"GENIN":"<roleId>","OUTLAW CHUNIN":"<roleId>"}
  DISCORD_RANK_ROLE_IDS: z.string().optional(),
  // Key for the stored OAuth tokens: 32 bytes as base64 or 64 hex characters
  DISCORD_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  FACEBOOK_APP_SECRET: z.string().optional(),
  FACEBOOK_PAGE_ID: z.string().optional(),
  META_CAPI_ENABLED: z.enum(["true", "false"]).optional(),
  META_CAPI_ACCESS_TOKEN: z.string().optional(),
  FACEBOOK_PAGE_ACCESS_TOKEN: z.string().optional(),
  INSTAGRAM_BUSINESS_ACCOUNT_ID: z.string().optional(),
  REDDIT_CLIENT_ID: z.string().optional(),
  REDDIT_CLIENT_SECRET: z.string().optional(),
  REDDIT_REFRESH_TOKEN: z.string().optional(),
  REDDIT_SUBREDDIT: z.string().optional(),
  TWITTER_API_KEY: z.string().optional(),
  TWITTER_API_SECRET: z.string().optional(),
  TWITTER_ACCESS_TOKEN: z.string().optional(),
  TWITTER_ACCESS_SECRET: z.string().optional(),
  REPLICATE_API_TOKEN: z.string().optional(),
  // Spends gameasset.dev credits for the staff sprite studio; never reaches the client
  GAMEASSET_API_KEY: z.string().optional(),
  // Epidemic Sound Partner API key for sound suggestions in the content review desk
  EPIDEMIC_API_KEY: z.string().optional(),
  SENDGRID_API_KEY: z.string().optional(),
  CLERK_SECRET_KEY: z.string().optional(),
  // Optional instance PEM public key for networkless token verification.
  CLERK_JWT_KEY: z.string().optional(),
  NATIVE_CLERK_PROXY_ENABLED: z.enum(["true", "false"]).optional(),
  /**
   * Vercel BotID on tRPC mutations (src/server/utils/botid.ts). Unset blocks detected bots
   * on the production deployment only; "false" records detections without blocking;
   * "true" also blocks on preview deployments.
   */
  BOTID_ENFORCE: z.enum(["true", "false"]).optional(),
  // Optional same-origin bridge to the shared Block Struggle puzzle service.
  BLOCKSTRUGGLE_API_ORIGIN: z.url().optional(),
  BLOCKSTRUGGLE_RPG_ORIGIN: z.url().optional(),
  BLOCKSTRUGGLE_BRIDGE_COOKIE_KEY: z.string().optional(),
  BLOCKSTRUGGLE_CLERK_JWT_TEMPLATE: z.string().optional(),
  BLOCKSTRUGGLE_TRUSTED_VERCEL_SOURCE: z.enum(["true", "false"]).optional(),
  AI_TEST_USER_BROKER_TOKEN: z.string().optional(),
  // Tower Defense HMAC secret for signing run tokens
  TOWER_DEFENSE_HMAC_SECRET: z.string().optional(),
  // Tower Defense reward claims are refused unless this is "true"
  TOWER_DEFENSE_CLAIMS_ENABLED: z.enum(["true", "false"]).optional(),
  // Chakra Storm reward claims are refused unless this is "true"
  CHAKRA_STORM_CLAIMS_ENABLED: z.enum(["true", "false"]).optional(),
  // Silent Blade reward claims are refused unless this is "true"
  SILENT_BLADE_CLAIMS_ENABLED: z.enum(["true", "false"]).optional(),
  // Key for the IP hashes in visitor analytics; changing it breaks every stored join
  IP_HASH_SECRET: z.string().optional(),
  // Google Ads click conversions sent through the Data Manager API: the 10-digit
  // customer ID, the two "Import from clicks" conversion action IDs, and a service
  // account that is a user of the Ads account. The private key's newlines may be escaped.
  GOOGLE_ADS_CUSTOMER_ID: z.string().regex(/^\d{10}$/).optional(),
  GOOGLE_ADS_SIGNUP_CONVERSION_ACTION_ID: z.string().regex(/^\d+$/).optional(),
  GOOGLE_ADS_TUTORIAL_CONVERSION_ACTION_ID: z.string().regex(/^\d+$/).optional(),
  GOOGLE_DATA_MANAGER_CLIENT_EMAIL: z.email().optional(),
  GOOGLE_DATA_MANAGER_PRIVATE_KEY: z.string().optional(),
  // Apple Push Notification service. APNS_PRIVATE_KEY holds the contents of the .p8
  // key file; newlines may be escaped as \n because most secret stores are single-line.
  APNS_KEY_ID: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  APNS_PRIVATE_KEY: z.string().optional(),
  APNS_BUNDLE_ID: z.string().optional(),
  APNS_USE_SANDBOX: z.enum(["true", "false"]).optional(),
  // Firebase Cloud Messaging HTTP v1, authenticated with a service account.
  FCM_PROJECT_ID: z.string().optional(),
  FCM_CLIENT_EMAIL: z.email().optional(),
  FCM_PRIVATE_KEY: z.string().optional(),
  // Deep link association files served from /.well-known.
  ANDROID_PACKAGE_NAME: z.string().optional(),
  ANDROID_CERT_FINGERPRINTS: z.string().optional(),
  // Shared secret sent by RevenueCat in the Authorization header of every webhook.
  REVENUECAT_WEBHOOK_SECRET: z.string().optional(),
  // RevenueCat dashboard app ids. TRANSFER can omit store but still includes app_id.
  REVENUECAT_IOS_APP_ID: z.string().optional(),
  REVENUECAT_ANDROID_APP_ID: z.string().optional(),
  /**
   * Accounts whose sandbox purchases still grant, comma separated.
   *
   * TestFlight and App Review always transact in the sandbox, so the reviewer's demo
   * account belongs here for a submission; leaving it unset means no sandbox receipt ever
   * moves a balance.
   */
  STORE_SANDBOX_USER_IDS: z.string().optional(),
  // RevenueCat secret API key, used to delete a deleted account's subscriber record.
  REVENUECAT_SECRET_API_KEY: z.string().optional(),
  // Bearer secret every cron request must present (src/server/utils/cron.ts).
  CRON_SECRET: z.string().optional(),
  // Native account deletion is refused unless this is "true".
  NATIVE_ACCOUNT_DELETION_ENABLED: z.string().optional(),
  // Sign in with Apple credentials, used to revoke a deleted account's Apple tokens.
  APPLE_SIGN_IN_CLIENT_ID: z.string().optional(),
  APPLE_SIGN_IN_SERVICES_ID: z.string().optional(),
  APPLE_SIGN_IN_TEAM_ID: z.string().optional(),
  APPLE_SIGN_IN_KEY_ID: z.string().optional(),
  APPLE_SIGN_IN_PRIVATE_KEY: z.string().optional(),
  // GitHub webhook signing secret and the token support uses to open issues.
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_ISSUE_TOKEN: z.string().optional(),
  // PayPal REST API secret, paired with NEXT_PUBLIC_PAYPAL_CLIENT_ID.
  PAYPAL_CLIENT_SECRET: z.string().optional(),
});

/**
 * You can't destruct `process.env` as a regular object in the Next.js
 * middleware, so you have to do it manually here.
 * @type {{ [k in keyof z.infer<typeof serverSchema>]: z.infer<typeof serverSchema>[k] | undefined }}
 */
export const serverEnv = {
  CONSENT_RECEIPTS_URL: process.env.CONSENT_RECEIPTS_URL,
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
  TOPRANKINGAMES_WEBHOOK_SECRET: process.env.TOPRANKINGAMES_WEBHOOK_SECRET,
  SHINOBIRANK_WEBHOOK_SECRET: process.env.SHINOBIRANK_WEBHOOK_SECRET,
  WEBGAMECHARTS_WEBHOOK_SECRET: process.env.WEBGAMECHARTS_WEBHOOK_SECRET,
  VOTE_POSTBACK_KEY: process.env.VOTE_POSTBACK_KEY,
  STRIPE_PRICE_NORMAL: process.env.STRIPE_PRICE_NORMAL,
  STRIPE_PRICE_SILVER: process.env.STRIPE_PRICE_SILVER,
  STRIPE_PRICE_GOLD: process.env.STRIPE_PRICE_GOLD,
  STRIPE_PRICE_DIAMOND: process.env.STRIPE_PRICE_DIAMOND,
  SHOPIFY_STORE_DOMAIN: process.env.SHOPIFY_STORE_DOMAIN,
  SHOPIFY_STOREFRONT_ACCESS_TOKEN: process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN,
  MERCH_CHECKOUT_ENABLED: /** @type {"true" | "false" | undefined} */ (process.env.MERCH_CHECKOUT_ENABLED),
  CDN_URL: process.env.CDN_URL,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  PUSHER_APP_ID: process.env.PUSHER_APP_ID,
  PUSHER_APP_SECRET: process.env.PUSHER_APP_SECRET,
  DATABASE_URL: process.env.DATABASE_URL,
  DEV_DATABASE_URL: process.env.DEV_DATABASE_URL,
  NODE_ENV: process.env.NODE_ENV,
  DISCORD_CONTENT_UPDATES: process.env.DISCORD_CONTENT_UPDATES,
  DISCORD_NEWS_UPDATES: process.env.DISCORD_NEWS_UPDATES,
  DISCORD_EVENT_UPDATES: process.env.DISCORD_EVENT_UPDATES,
  DISCORD_RAIDS_ROLE_ID: process.env.DISCORD_RAIDS_ROLE_ID,
  DISCORD_WARS_ROLE_ID: process.env.DISCORD_WARS_ROLE_ID,
  DISCORD_TERRITORY_WARS_ROLE_ID: process.env.DISCORD_TERRITORY_WARS_ROLE_ID,
  DISCORD_LINKING_ENABLED: /** @type {"true" | "false" | undefined} */ (
    process.env.DISCORD_LINKING_ENABLED
  ),
  DISCORD_CLIENT_ID: process.env.DISCORD_CLIENT_ID,
  DISCORD_CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET,
  DISCORD_BOT_TOKEN: process.env.DISCORD_BOT_TOKEN,
  DISCORD_GUILD_ID: process.env.DISCORD_GUILD_ID,
  DISCORD_VERIFIED_ROLE_ID: process.env.DISCORD_VERIFIED_ROLE_ID,
  DISCORD_VILLAGE_ROLE_IDS: process.env.DISCORD_VILLAGE_ROLE_IDS,
  DISCORD_RANK_ROLE_IDS: process.env.DISCORD_RANK_ROLE_IDS,
  DISCORD_TOKEN_ENCRYPTION_KEY: process.env.DISCORD_TOKEN_ENCRYPTION_KEY,
  FACEBOOK_APP_SECRET: process.env.FACEBOOK_APP_SECRET,
  FACEBOOK_PAGE_ID: process.env.FACEBOOK_PAGE_ID,
  META_CAPI_ENABLED: /** @type {"true" | "false" | undefined} */ (process.env.META_CAPI_ENABLED),
  META_CAPI_ACCESS_TOKEN: process.env.META_CAPI_ACCESS_TOKEN,
  FACEBOOK_PAGE_ACCESS_TOKEN: process.env.FACEBOOK_PAGE_ACCESS_TOKEN,
  INSTAGRAM_BUSINESS_ACCOUNT_ID: process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID,
  REDDIT_CLIENT_ID: process.env.REDDIT_CLIENT_ID,
  REDDIT_CLIENT_SECRET: process.env.REDDIT_CLIENT_SECRET,
  REDDIT_REFRESH_TOKEN: process.env.REDDIT_REFRESH_TOKEN,
  REDDIT_SUBREDDIT: process.env.REDDIT_SUBREDDIT,
  TWITTER_API_KEY: process.env.TWITTER_API_KEY,
  TWITTER_API_SECRET: process.env.TWITTER_API_SECRET,
  TWITTER_ACCESS_TOKEN: process.env.TWITTER_ACCESS_TOKEN,
  TWITTER_ACCESS_SECRET: process.env.TWITTER_ACCESS_SECRET,
  REPLICATE_API_TOKEN: process.env.REPLICATE_API_TOKEN,
  GAMEASSET_API_KEY: process.env.GAMEASSET_API_KEY,
  EPIDEMIC_API_KEY: process.env.EPIDEMIC_API_KEY,
  SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
  CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
  CLERK_JWT_KEY: process.env.CLERK_JWT_KEY,
  NATIVE_CLERK_PROXY_ENABLED: /** @type {"true" | "false" | undefined} */ (
    process.env.NATIVE_CLERK_PROXY_ENABLED
  ),
  BOTID_ENFORCE: /** @type {"true" | "false" | undefined} */ (process.env.BOTID_ENFORCE),
  BLOCKSTRUGGLE_API_ORIGIN: process.env.BLOCKSTRUGGLE_API_ORIGIN,
  BLOCKSTRUGGLE_RPG_ORIGIN: process.env.BLOCKSTRUGGLE_RPG_ORIGIN,
  BLOCKSTRUGGLE_BRIDGE_COOKIE_KEY: process.env.BLOCKSTRUGGLE_BRIDGE_COOKIE_KEY,
  BLOCKSTRUGGLE_CLERK_JWT_TEMPLATE: process.env.BLOCKSTRUGGLE_CLERK_JWT_TEMPLATE,
  BLOCKSTRUGGLE_TRUSTED_VERCEL_SOURCE: /** @type {"true" | "false" | undefined} */ (
    process.env.BLOCKSTRUGGLE_TRUSTED_VERCEL_SOURCE
  ),
  AI_TEST_USER_BROKER_TOKEN: process.env.AI_TEST_USER_BROKER_TOKEN,
  IP_HASH_SECRET: process.env.IP_HASH_SECRET,
  GOOGLE_ADS_CUSTOMER_ID: process.env.GOOGLE_ADS_CUSTOMER_ID,
  GOOGLE_ADS_SIGNUP_CONVERSION_ACTION_ID: process.env.GOOGLE_ADS_SIGNUP_CONVERSION_ACTION_ID,
  GOOGLE_ADS_TUTORIAL_CONVERSION_ACTION_ID:
    process.env.GOOGLE_ADS_TUTORIAL_CONVERSION_ACTION_ID,
  GOOGLE_DATA_MANAGER_CLIENT_EMAIL: process.env.GOOGLE_DATA_MANAGER_CLIENT_EMAIL,
  GOOGLE_DATA_MANAGER_PRIVATE_KEY: process.env.GOOGLE_DATA_MANAGER_PRIVATE_KEY,
  // Tower Defense HMAC secret for signing run tokens
  TOWER_DEFENSE_HMAC_SECRET: process.env.TOWER_DEFENSE_HMAC_SECRET,
  TOWER_DEFENSE_CLAIMS_ENABLED: /** @type {"true" | "false" | undefined} */ (
    process.env.TOWER_DEFENSE_CLAIMS_ENABLED
  ),
  CHAKRA_STORM_CLAIMS_ENABLED: /** @type {"true" | "false" | undefined} */ (
    process.env.CHAKRA_STORM_CLAIMS_ENABLED
  ),
  SILENT_BLADE_CLAIMS_ENABLED: /** @type {"true" | "false" | undefined} */ (
    process.env.SILENT_BLADE_CLAIMS_ENABLED
  ),
  // Apple Push Notification service
  APNS_KEY_ID: process.env.APNS_KEY_ID,
  APNS_TEAM_ID: process.env.APNS_TEAM_ID,
  APNS_PRIVATE_KEY: process.env.APNS_PRIVATE_KEY,
  APNS_BUNDLE_ID: process.env.APNS_BUNDLE_ID,
  APNS_USE_SANDBOX: /** @type {"true" | "false" | undefined} */ (
    process.env.APNS_USE_SANDBOX
  ),
  // Firebase Cloud Messaging
  FCM_PROJECT_ID: process.env.FCM_PROJECT_ID,
  FCM_CLIENT_EMAIL: process.env.FCM_CLIENT_EMAIL,
  FCM_PRIVATE_KEY: process.env.FCM_PRIVATE_KEY,
  // Deep link association files
  ANDROID_PACKAGE_NAME: process.env.ANDROID_PACKAGE_NAME,
  ANDROID_CERT_FINGERPRINTS: process.env.ANDROID_CERT_FINGERPRINTS,
  // RevenueCat
  REVENUECAT_WEBHOOK_SECRET: process.env.REVENUECAT_WEBHOOK_SECRET,
  REVENUECAT_IOS_APP_ID: process.env.REVENUECAT_IOS_APP_ID,
  REVENUECAT_ANDROID_APP_ID: process.env.REVENUECAT_ANDROID_APP_ID,
  STORE_SANDBOX_USER_IDS: process.env.STORE_SANDBOX_USER_IDS,
  REVENUECAT_SECRET_API_KEY: process.env.REVENUECAT_SECRET_API_KEY,
  CRON_SECRET: process.env.CRON_SECRET,
  NATIVE_ACCOUNT_DELETION_ENABLED: process.env.NATIVE_ACCOUNT_DELETION_ENABLED,
  // Sign in with Apple
  APPLE_SIGN_IN_CLIENT_ID: process.env.APPLE_SIGN_IN_CLIENT_ID,
  APPLE_SIGN_IN_SERVICES_ID: process.env.APPLE_SIGN_IN_SERVICES_ID,
  APPLE_SIGN_IN_TEAM_ID: process.env.APPLE_SIGN_IN_TEAM_ID,
  APPLE_SIGN_IN_KEY_ID: process.env.APPLE_SIGN_IN_KEY_ID,
  APPLE_SIGN_IN_PRIVATE_KEY: process.env.APPLE_SIGN_IN_PRIVATE_KEY,
  // GitHub
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET,
  GITHUB_ISSUE_TOKEN: process.env.GITHUB_ISSUE_TOKEN,
  PAYPAL_CLIENT_SECRET: process.env.PAYPAL_CLIENT_SECRET,
};
