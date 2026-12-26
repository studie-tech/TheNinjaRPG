/**
 * Production Clerk instances on a custom domain serve their Frontend API from
 * `clerk.<app domain>`, so the publishable key decodes to that host rather than a
 * `*.clerk.com` one. Only our own domain is listed: the MCP route sends bearer tokens
 * to this host, so it must never accept an arbitrary hostname.
 */
export const CLERK_CUSTOM_FAPI_HOSTS: ReadonlySet<string> = new Set([
  "clerk.theninja-rpg.com",
]);

// 255 is the RFC 1035 DNS hostname maximum; longer decoded strings are rejected early
const MAX_HOSTNAME_LENGTH = 255;

/**
 * Whether a host is a Clerk Frontend API we are willing to send bearer tokens to.
 * SECURITY: patterns are anchored and allow no consecutive dots or other characters.
 */
export const isAllowedClerkFapiHost = (host: string): boolean =>
  /^[a-z0-9-]+\.clerk\.accounts\.dev$/.test(host) || // Development: *.clerk.accounts.dev
  /^clerk\.[a-z0-9-]+\.lcl\.dev$/.test(host) || // Local development
  /^[a-z0-9]+(-[a-z0-9]+)*\.clerk\.com$/.test(host) || // Production on Clerk's domain
  CLERK_CUSTOM_FAPI_HOSTS.has(host); // Production on our own custom domain

/**
 * Derive the Clerk Frontend API URL from the publishable key.
 *
 * Clerk publishable key format: pk_{environment}_{base64EncodedHostname}
 * Example: pk_test_c2VjcmV0LmNsZXJrLmFjY291bnRzLmRldiQ=
 *
 * 1. Split the key by underscores to separate prefix, environment, and base64 hostname
 * 2. Decode the base64 hostname (e.g., "secret.clerk.accounts.dev$")
 * 3. Remove Clerk's trailing "$" marker
 * 4. Check the host against the allow-list, so a manipulated key cannot leak tokens
 * 5. Prepend "https://" to create the full FAPI URL
 */
export const getClerkFrontendApiUrl = (
  publishableKey: string | undefined,
): string | null => {
  if (!publishableKey) {
    console.error("[MCP] No Clerk publishable key configured");
    return null;
  }

  const publishableKeySegments = publishableKey.split("_");
  if (publishableKeySegments.length < 3) {
    console.error("[MCP] Invalid publishable key format");
    return null;
  }

  const base64HostnameSegment = publishableKeySegments.slice(2).join("_");
  const decodedHost = Buffer.from(base64HostnameSegment, "base64").toString("utf-8");
  if (decodedHost.length > MAX_HOSTNAME_LENGTH) {
    console.error("[MCP] Decoded hostname exceeds maximum length");
    return null;
  }

  const frontendApiHost = decodedHost.replace(/\$$/, "");
  if (!isAllowedClerkFapiHost(frontendApiHost)) {
    console.error("[MCP] Invalid Clerk FAPI domain:", frontendApiHost);
    return null;
  }

  return `https://${frontendApiHost}`;
};
