/** Identify URL patterns that cannot serve as direct, publicly reviewable promotions.
 * A passing URL still needs a signed-out content review; privacy is not encoded in URLs.
 */
export const getPromotionUrlIssue = (value: string): string | undefined => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Enter a complete http:// or https:// link to your public post.";
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    return "Use an http:// or https:// link to your public post.";
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const isHost = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  if (url.username || url.password) {
    return "Submit a public link that does not contain login credentials.";
  }
  if (
    !host.includes(".") ||
    host.includes(":") ||
    /^[\d.]+$/.test(host) ||
    ["localhost", "local", "internal", "test", "invalid"].some(isHost)
  ) {
    return "Submit a post on a public website, not a local or IP address.";
  }
  if (isHost("theninja-rpg.com")) return "Cannot submit link to TNR";

  let path = url.pathname.toLowerCase();
  try {
    path = decodeURIComponent(path).toLowerCase();
  } catch {
    return "The link contains an invalid encoded path. Copy the direct post link again.";
  }
  if (
    isHost("discord.gg") ||
    ((isHost("discord.com") || isHost("discordapp.com")) &&
      /^\/(?:channels|invite)(?:\/|$)/.test(path)) ||
    ((isHost("t.me") || isHost("telegram.me")) &&
      /^\/(?:\+|joinchat(?:\/|$)|c(?:\/|$))/.test(path))
  ) {
    return "Messages, channel links and invites require membership. Submit a publicly readable post instead.";
  }
  if (
    /^\/(?:login|log-in|signin|sign-in|search)(?:\/|$)/.test(path) ||
    /^\/(?:vote|voting)(?:\/|$)/.test(path) ||
    /\/(?:vote|voting)\/?$/.test(path) ||
    (isHost("mmohub.com") && /^\/site\/\d+\/vote(?:\/|$)/.test(path)) ||
    (isHost("arena-top100.com") && url.searchParams.get("a") === "in")
  ) {
    return "Submit the direct promotion, not a login, search or voting page.";
  }
  const isQueryPost = /^\d+$/.test(url.searchParams.get("p") ?? "");
  if ((path === "/" || /^\/index\.(?:php|html?)$/.test(path)) && !isQueryPost) {
    return "Submit the specific post or comment, not a website homepage.";
  }
  if (
    ((isHost("reddit.com") || isHost("redd.it")) &&
      /^\/(?:r|u|user)\/[^/]+\/?$/.test(path)) ||
    (isHost("youtube.com") &&
      /^\/(?:@[^/]+|(?:channel|c|user)\/[^/]+)(?:\/[^/]+)?\/?$/.test(path)) ||
    (isHost("instagram.com") && !/^\/(?:p|reel|reels|tv)\/[^/]+/.test(path)) ||
    ((isHost("x.com") || isHost("twitter.com")) &&
      !/^\/[^/]+\/status\/\d+/.test(path)) ||
    (isHost("facebook.com") &&
      (/^\/groups\/[^/]+\/?$/.test(path) ||
        path === "/profile.php" ||
        (/^\/[^/]+\/?$/.test(path) &&
          !/^\/(?:story\.php|permalink\.php|photo(?:\.php)?|watch)\/?$/.test(path)))) ||
    (isHost("tiktok.com") && /^\/@[^/]+\/?$/.test(path))
  ) {
    return "Submit the specific public post, not a profile, channel or group page.";
  }
};

/** Provide a safe external review link with its post identity visible in the label. */
export const getPromotionLink = (value: string) => {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
      return undefined;
    return { href: url.href, label: url.href.replace(/^https?:\/\/(?:www\.)?/, "") };
  } catch {
    return undefined;
  }
};
