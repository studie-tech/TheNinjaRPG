/**
 * Probe budget of the daily link cleaner. Players choose the links, so every bound is on
 * outbound requests: a link outside the budget is kept untouched and may be probed on a
 * later run, since the route shuffles its content first.
 */
export const LINK_CLEANER_LIMITS = {
  /** Distinct links probed from one nindo or forum post. */
  perItem: 10,
  /** Distinct links probed for one author across the run. */
  perUser: 25,
  /** Distinct links probed on one host across the run. */
  perHost: 20,
  /** Distinct links probed in one run. */
  perRun: 400,
} as const;

/** Probes in flight at once; queued probes would otherwise spend their timeout waiting. */
export const LINK_CLEANER_CONCURRENCY = 20;

/** The distinct http(s) links in player content, in order of appearance. */
export const extractContentUrls = (content: string): string[] => [
  ...new Set([...content.matchAll(/https?:\/\/[^\s"]+/g)].map((match) => match[0])),
];

/**
 * The links of `items` to probe this run, within `limits`. A link shared by several items
 * is probed once and charged to the first item that names it. A link that is not a valid
 * URL is included without charge: the probe rejects it before any request.
 */
export const planLinkProbes = (
  items: LinkCleanerItem[],
  limits: LinkCleanerLimits = LINK_CLEANER_LIMITS,
): Set<string> => {
  const planned = new Set<string>();
  const perUser = new Map<string, number>();
  const perHost = new Map<string, number>();
  let charged = 0;

  for (const item of items) {
    for (const url of extractContentUrls(item.content).slice(0, limits.perItem)) {
      if (planned.has(url)) continue;
      const host = hostOf(url);
      if (host === undefined) {
        planned.add(url);
        continue;
      }
      const userCount = perUser.get(item.userId) ?? 0;
      const hostCount = perHost.get(host) ?? 0;
      if (charged >= limits.perRun) return planned;
      if (userCount >= limits.perUser || hostCount >= limits.perHost) continue;
      planned.add(url);
      perUser.set(item.userId, userCount + 1);
      perHost.set(host, hostCount + 1);
      charged++;
    }
  }
  return planned;
};

/** Lowercased hostname of `url`, or undefined when it does not parse. */
const hostOf = (url: string): string | undefined => {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
};

export interface LinkCleanerItem {
  id: string;
  userId: string;
  content: string;
}

export interface LinkCleanerLimits {
  perItem: number;
  perUser: number;
  perHost: number;
  perRun: number;
}
