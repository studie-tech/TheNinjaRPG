import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { isPrivateIp, publicAddressLookup } from "@/server/utils/ssrf";

/** Time a link's server has to answer a reachability probe. */
const PROBE_TIMEOUT_MS = 5000;

/**
 * Check whether a player-supplied link's server answers a HEAD request. The connection
 * goes only to public addresses, checked at connect time (`publicAddressLookup`), and a
 * redirect is never followed: its target was never checked, and the answer already shows
 * the server is reachable.
 *
 * @param url - URL to check
 * @returns true if the server answered (any HTTP status), false for a non-http(s) or
 *   private target, a network error or a timeout
 */
export async function isUrlAccessible(url: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  // Sockets connect to IP literals without a lookup; hostnames such as 0.gravatar.com are
  // checked by `publicAddressLookup` instead, since their text says nothing of their address.
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isPrivateIp(host)) return false;

  const client = parsed.protocol === "https:" ? https : http;
  // Malformed credentials can make request construction throw before error listeners exist.
  return new Promise<boolean>((resolve) => {
    const request = client.request(
      parsed,
      {
        method: "HEAD",
        agent: false,
        lookup: publicAddressLookup,
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      },
      (response) => {
        resolve(true);
        response.destroy();
        request.destroy();
      },
    );
    request.on("error", (error) => {
      console.log(`URL check failed: ${url} - ${error.message}`);
      resolve(false);
    });
    request.end();
  }).catch(() => false);
}

/**
 * Check if a URL appears within an <img> tag in content.
 * Used for determining how to handle broken links (img vs text link).
 *
 * @param content - HTML/text content to search
 * @param url - URL to find
 * @returns Object with isImg flag and optional fullTag if found in img
 */
export function isWithinImgTag(
  content: string,
  url: string,
): { isImg: boolean; fullTag?: string } {
  // Look for <img tags containing this URL
  const imgRegex = new RegExp(
    `<img[^>]*${url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^>]*>`,
    "i",
  );
  const match = content.match(imgRegex);
  return match ? { isImg: true, fullTag: match[0] } : { isImg: false };
}
