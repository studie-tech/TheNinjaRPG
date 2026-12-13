import { AsyncLocalStorage } from "node:async_hooks";
import { createClerkClient } from "@clerk/backend";
import {
  MachineTokenVerificationErrorCode,
  TokenVerificationErrorReason,
} from "@clerk/backend/errors";
import type { AuthInfo } from "@modelcontextprotocol/server";
import * as Sentry from "@sentry/nextjs";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { withMcpAuth } from "mcp-handler";
import { NextResponse } from "next/server";
import { env } from "@/env/server.mjs";
import { trpcToModelContextProtocolHandler } from "@/libs/mcp";
import { appRouter } from "@/server/api/root";
import { drizzleDB } from "@/server/db";
import { isFetchOriginError } from "@/utils/error";
import { fetchWithTimeout } from "@/utils/http";
import { getClientIp } from "@/utils/network";

// Timeout for OAuth userinfo endpoint (10s to prevent hanging requests while allowing for network latency)
const OAUTH_USERINFO_TIMEOUT_MS = 10000;

// Rate limiter for MCP endpoint - stricter than general tRPC (30 req/60s vs 60 req/60s)
// IP-based rate limiter (applied before auth to prevent auth endpoint abuse)
const ratelimit = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(30, "60 s"),
  prefix: "mcp-ratelimit",
});

// Per-user rate limiter (applied after auth to prevent authenticated abuse)
const userRatelimit = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(30, "60 s"),
  prefix: "mcp-user-ratelimit",
});

// Request-scoped storage for userId and request metadata to avoid race conditions
// Each request gets its own isolated context
type RequestContext = {
  userId: string | null;
  userIp: string;
  userAgent: string;
  scopes: string[];
  /** A Clerk session token (full website access) rather than a scoped OAuth access token */
  isSessionToken: boolean;
};
const requestContext = new AsyncLocalStorage<RequestContext>();

const createMcpContext = async () => {
  // Get userId and request metadata from request-scoped storage (safe for concurrent requests)
  const requestData = requestContext.getStore();
  return {
    drizzle: drizzleDB,
    userIp: requestData?.userIp ?? "unknown",
    userId: requestData?.userId ?? null,
    userAgent: requestData?.userAgent ?? "mcp-client",
    userCountry: undefined,
    wallpaperVariant: undefined,
  };
};

/**
 * Derive the Clerk Frontend API URL from the publishable key.
 *
 * Clerk publishable key format: pk_{environment}_{base64EncodedHostname}
 * Example: pk_test_c2VjcmV0LmNsZXJrLmFjY291bnRzLmRldiQ=
 *
 * Algorithm:
 * 1. Split the key by underscores to separate prefix, environment, and base64 hostname
 * 2. Extract the base64-encoded hostname (all parts after the environment)
 * 3. Decode from base64 to get the FAPI hostname (e.g., "secret.clerk.accounts.dev$")
 * 4. Remove trailing "$" character (Clerk's format marker)
 * 5. Prepend "https://" to create the full FAPI URL
 */
const getClerkFrontendApiUrl = (): string | null => {
  const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!publishableKey) {
    console.error("[MCP] No Clerk publishable key configured");
    return null;
  }

  // Step 1: Split by underscores (expected format: pk_environment_base64hostname)
  const publishableKeySegments = publishableKey.split("_");
  // Basic format validation - checks for minimum 3 segments (pk, environment, base64data)
  // Additional validation on the decoded domain is performed later to prevent malformed keys
  if (publishableKeySegments.length < 3) {
    console.error("[MCP] Invalid publishable key format");
    return null;
  }

  // Step 2: Extract base64-encoded hostname (everything after pk_environment_)
  const base64HostnameSegment = publishableKeySegments.slice(2).join("_");

  // Step 3: Decode base64 to get FAPI hostname
  const decodedHost = Buffer.from(base64HostnameSegment, "base64").toString("utf-8");

  // Validate decoded string length to prevent DoS attacks (255 is the RFC 1035 DNS hostname maximum)
  const MAX_HOSTNAME_LENGTH = 255;
  if (decodedHost.length > MAX_HOSTNAME_LENGTH) {
    console.error("[MCP] Decoded hostname exceeds maximum length");
    return null;
  }

  // Step 4: Remove Clerk's trailing "$" format marker
  const frontendApiHost = decodedHost.replace(/\$$/, "");

  // Step 5: Validate the host matches expected Clerk domain pattern
  // This prevents token leakage if the publishable key is manipulated
  // SECURITY: Properly anchor patterns and prevent consecutive dots
  const isValidClerkDomain =
    /^[a-z0-9-]+\.clerk\.accounts\.dev$/.test(frontendApiHost) || // Development: *.clerk.accounts.dev
    /^clerk\.[a-z0-9-]+\.lcl\.dev$/.test(frontendApiHost) || // Local development
    /^[a-z0-9]+(-[a-z0-9]+)*\.clerk\.com$/.test(frontendApiHost); // Production: *.clerk.com

  if (!isValidClerkDomain) {
    console.error("[MCP] Invalid Clerk FAPI domain:", frontendApiHost);
    return null;
  }

  // Step 6: Construct full FAPI URL
  return `https://${frontendApiHost}`;
};

// Cache the FAPI URL since it doesn't change
const clerkFrontendApiUrl = getClerkFrontendApiUrl();

/**
 * Parse and normalize OAuth scopes from token claims.
 * Handles both string and array scope formats. Returns only the scopes as issued
 * without synthesizing additional scopes; checkEndpointAuthorization decides which
 * tokens may call mutations.
 *
 * @param oauthScopeClaim - OAuth scope claim from token (string, array, or undefined)
 * @returns Normalized array of unique scopes
 */
const parseAndNormalizeScopes = (
  oauthScopeClaim: string | string[] | undefined,
): string[] => {
  const tokenScopes = Array.isArray(oauthScopeClaim)
    ? oauthScopeClaim
    : typeof oauthScopeClaim === "string"
      ? oauthScopeClaim.split(" ")
      : [];
  // SECURITY: Normalize all scopes to lowercase and trim whitespace to prevent authorization bypass
  return [...new Set(tokenScopes.map((s) => s.trim().toLowerCase()))];
};

/**
 * Update request context with verified user information.
 */
const updateRequestContext = (
  userId: string | null,
  scopes: string[],
  isSessionToken: boolean,
): void => {
  const requestData = requestContext.getStore();
  if (requestData) {
    requestData.userId = userId;
    requestData.scopes = scopes;
    requestData.isSessionToken = isSessionToken;
  }
};

/**
 * Verify opaque access token via OAuth userinfo endpoint.
 */
const verifyOpaqueToken = async (
  bearerToken: string,
): Promise<AuthInfo | undefined> => {
  if (!clerkFrontendApiUrl) {
    return undefined;
  }

  // Call the OAuth userinfo endpoint with timeout to prevent hanging requests
  const userInfoResponse = await fetchWithTimeout(
    `${clerkFrontendApiUrl}/oauth/userinfo`,
    {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
    OAUTH_USERINFO_TIMEOUT_MS,
  );

  if (!userInfoResponse.ok) {
    const errorText = await userInfoResponse.text();
    console.error(
      "[MCP] Opaque token userinfo failed:",
      userInfoResponse.status,
      errorText,
    );
    return undefined;
  }

  const userInfo = (await userInfoResponse.json()) as {
    user_id?: string;
    sub?: string;
    scope?: string;
  };

  const userId = userInfo.user_id ?? userInfo.sub ?? null;
  const scopes = parseAndNormalizeScopes(userInfo.scope);

  updateRequestContext(userId, scopes, false);

  return {
    token: bearerToken,
    clientId: "mcp-client",
    scopes,
    extra: { userId },
  };
};

// Keys are passed per request; the client itself holds no configuration.
const clerkClient = createClerkClient({ telemetry: { disabled: true } });

/**
 * Signed-out reasons that point at our configuration or at Clerk (keys, JWKS), not at the
 * token the client sent. Every other reason (expired, bad signature, wrong token type, ...)
 * is the client's: withMcpAuth answers 401 with WWW-Authenticate and the client signs in again.
 */
const SERVER_SIGNED_OUT_REASONS = new Set<string>([
  MachineTokenVerificationErrorCode.UnexpectedError,
  TokenVerificationErrorReason.InvalidSecretKey,
  TokenVerificationErrorReason.LocalJWKMissing,
  TokenVerificationErrorReason.RemoteJWKFailedToLoad,
  TokenVerificationErrorReason.RemoteJWKInvalid,
  TokenVerificationErrorReason.RemoteJWKMissing,
  TokenVerificationErrorReason.JWKFailedToResolve,
]);

/**
 * Clerk's OAuth (machine token) path reports a failed JWKS load with the same
 * `token-verification-failed` code as a bad signature; only the message tells them apart.
 */
const isJwksLoadFailure = (reason: string | null, message: string | null) =>
  reason === MachineTokenVerificationErrorCode.TokenVerificationFailed &&
  /Failed to load JWKS|JWKS endpoint did not contain|Missing Clerk Secret Key/i.test(
    message ?? "",
  );

/**
 * Verify a JWT bearer token with Clerk: OAuth access tokens (`typ: at+jwt`) issued to MCP
 * clients, and Clerk session tokens.
 *
 * Since @clerk/backend 3.28, `verifyToken()` only accepts session tokens (JWTs whose `cat`
 * header marks a session token or JWT template), so OAuth access tokens have to go through
 * `authenticateRequest()` with `acceptsToken`, which verifies them as machine tokens.
 */
const verifyJwtToken = async (
  serverRequest: Request,
  bearerToken: string,
): Promise<AuthInfo | undefined> => {
  // mcp-handler accepts any casing of the Bearer scheme; Clerk only reads "Bearer <token>"
  const headers = new Headers(serverRequest.headers);
  headers.set("authorization", `Bearer ${bearerToken}`);
  const clerkRequest = new Request(serverRequest.url, {
    method: serverRequest.method,
    headers,
  });
  const requestState = await clerkClient.authenticateRequest(clerkRequest, {
    acceptsToken: ["oauth_token", "session_token"],
    secretKey: process.env.CLERK_SECRET_KEY,
    publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    jwtKey: env.CLERK_JWT_KEY,
  });

  if (!requestState.isAuthenticated) {
    const { reason, message } = requestState;
    if (
      (reason && SERVER_SIGNED_OUT_REASONS.has(reason)) ||
      isJwksLoadFailure(reason, message)
    ) {
      console.error("[MCP] Unexpected token verification failure:", reason, message);
      Sentry.captureMessage(`MCP token verification failed: ${reason}`, {
        level: "error",
        tags: { source: "mcp-token-verification", reason },
        extra: { message },
      });
    } else {
      console.error("[MCP] Token verification failed:", reason, message);
    }
    return undefined;
  }

  const auth = requestState.toAuth();
  const userId = auth.userId ?? null;
  let clientId = "mcp-client";
  let scopeClaim: string | string[] | undefined;
  if (auth.tokenType === "oauth_token") {
    clientId = auth.clientId || clientId;
    scopeClaim = auth.scopes;
  } else {
    // Session tokens carry no scopes; azp is the origin the session was minted for
    const claims = auth.sessionClaims as {
      azp?: string;
      scope?: string | string[];
    } | null;
    clientId = claims?.azp ?? clientId;
    scopeClaim = claims?.scope;
  }
  const scopes = parseAndNormalizeScopes(scopeClaim);

  updateRequestContext(userId, scopes, auth.tokenType === "session_token" && !!userId);

  return {
    token: requestState.token,
    clientId,
    scopes,
    extra: { userId },
  };
};

/**
 * Log aborted verification requests; report every other thrown failure (missing keys,
 * unknown errors) to Sentry. Token rejections don't throw: they come back signed out.
 */
const handleTokenVerificationError = (error: unknown): undefined => {
  const isFetchAbortError =
    error instanceof Error && error.name === "AbortError" && isFetchOriginError(error);
  if (isFetchAbortError) {
    console.error("[MCP] Token verification failed:", error);
    return undefined;
  }
  console.error("[MCP] Unexpected token verification error:", error);
  Sentry.captureException(error, {
    tags: { source: "mcp-token-verification" },
  });
  return undefined;
};

/**
 * Verify token and return auth info.
 * Also updates the request-scoped context with the userId.
 */
const verifyToken = async (
  serverRequest: Request,
  bearerToken?: string,
): Promise<AuthInfo | undefined> => {
  if (!bearerToken) return undefined;

  try {
    // Check if it's an opaque access token (oat_ prefix) vs JWT
    if (bearerToken.startsWith("oat_")) {
      return await verifyOpaqueToken(bearerToken);
    }

    // JWT: OAuth access token or Clerk session token
    return await verifyJwtToken(serverRequest, bearerToken);
  } catch (error) {
    return handleTokenVerificationError(error);
  }
};

const mcpHandler = trpcToModelContextProtocolHandler(appRouter, createMcpContext, {
  config: {
    verboseLogs: process.env.NODE_ENV === "development",
  },
  serverOptions: {
    serverInfo: {
      name: "TheNinja-RPG MCP Server",
      version: "1.0.0",
    },
    capabilities: {
      tools: {
        listChanged: true,
      },
    },
  },
  // Provide scopes from request-scoped context for authorization checks
  getScopes: () => requestContext.getStore()?.scopes ?? [],
  // Session tokens may mutate without scopes; OAuth access tokens need a write scope
  getIsSessionToken: () => requestContext.getStore()?.isSessionToken ?? false,
});

// Wrapper around mcpHandler to add per-user rate limiting after auth
const mcpHandlerWithUserRateLimit = async (request: Request) => {
  // At this point, verifyToken has already been called by withMcpAuth
  // and userId is populated in the request context
  const requestData = requestContext.getStore();

  // Apply per-user rate limiting for authenticated requests
  if (requestData?.userId) {
    const { success: userLimitSuccess } = await userRatelimit.limit(
      `mcp-user-${requestData.userId}`,
    );
    if (!userLimitSuccess) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }
  }

  // Proceed to the actual MCP handler
  return mcpHandler(request);
};

const authenticatedHandler = withMcpAuth(mcpHandlerWithUserRateLimit, verifyToken, {
  required: true,
  resourceMetadataPath: "/.well-known/oauth-protected-resource",
  // Explicitly set resourceUrl in development to avoid localhost vs 127.0.0.1 mismatch
  resourceUrl:
    process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined,
});

// Main handler that wraps requests with request-scoped context
const mcpRequestHandlerWithContext = async (req: Request) => {
  // Guard against empty body on POST requests — the mcp-handler library calls
  // req.json() without checking for empty bodies, which throws SyntaxError.
  if (req.method === "POST") {
    const contentLength = req.headers.get("content-length");
    if (contentLength === "0" || !req.body) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          error: { code: -32700, message: "Parse error: empty body" },
          id: null,
        },
        { status: 400 },
      );
    }
  }

  // Extract request metadata for context
  const userIp = getClientIp(req.headers);
  const userAgent = req.headers.get("user-agent") ?? "mcp-client";

  // Rate limit by IP before auth (prevents auth endpoint abuse)
  const { success } = await ratelimit.limit(`mcp-${userIp}`);
  if (!success) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  // Run the handler within request-scoped context
  // The verifyToken callback will populate requestData.userId and requestData.scopes when called
  return requestContext.run(
    { userId: null, userIp, userAgent, scopes: [], isSessionToken: false },
    async () => {
      return authenticatedHandler(req);
    },
  );
};

export const GET = mcpRequestHandlerWithContext;
export const POST = mcpRequestHandlerWithContext;
export const DELETE = mcpRequestHandlerWithContext;
