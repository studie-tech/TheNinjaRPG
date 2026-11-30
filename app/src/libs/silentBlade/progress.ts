import {
  SB_CONTRACTS,
  SB_HEAT_LEVELS,
  SB_REGIONS,
  SB_REPEAT_SHARE,
  SB_STARS,
  SB_TRAINING,
  SB_TRAINING_INFO,
  type SbRegion,
  type SbStar,
  type SbTraining,
  type SbTrainingLevels,
  sbNoTraining,
  sbTrainingCost,
} from "@/libs/silentBlade/content";
import { periodStart } from "@/utils/time";

/**
 * Silent Blade progress: marks banked from cleared contracts, the Shadow Den techniques
 * bought with them, the best run of each contract and the elusive targets taken. Guests
 * keep it on their device; signed-in players' progress is the server's.
 */
export interface SbProgress {
  marks: number;
  training: SbTrainingLevels;
  /**
   * Best run of each contract, by key: `horizon-0`, `heat-horizon-2`, `daily-2026-11-29`
   * or `elusive-2026-11-23`.
   */
  contracts: Record<string, SbRecord>;
  /** Elusive targets taken down, one week at a time. */
  elusiveTally: number;
  /**
   * The week whose elusive contract was last taken. Only a guest's is kept here; a
   * signed-in player's attempt is on their profile.
   */
  elusiveWeek: string | null;
}

/** The best run of one contract. */
export interface SbRecord {
  stars: SbStar[];
  /** Seconds the best clear took. */
  seconds: number;
}

/** A finished contract: where, how it went, and the marks found in its pouches. */
export interface SbRunResult {
  key: string;
  /** What one of the contract's stars is worth the first time. */
  starMarks: number;
  won: boolean;
  stars: SbStar[];
  seconds: number;
  takedowns: number;
  alarms: number;
  pouchMarks: number;
}

/** A new player's progress: no marks, techniques or records. */
export const SB_EMPTY_PROGRESS: SbProgress = {
  marks: 0,
  training: sbNoTraining(),
  contracts: {},
  elusiveTally: 0,
  elusiveWeek: null,
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a record may be stored under a key: a known contract, heat level or date. */
const isRecordKey = (key: string) => {
  if (key.startsWith("daily-")) return DATE_PATTERN.test(key.slice(6));
  if (key.startsWith("elusive-")) return DATE_PATTERN.test(key.slice(8));
  return LEVEL_KEYS.has(key);
};

/** Read stored progress, keeping only valid numbers, known keys and known techniques. */
export const parseSbProgress = (raw: string | null): SbProgress => {
  if (!raw) return SB_EMPTY_PROGRESS;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return SB_EMPTY_PROGRESS;
    const { marks, training, contracts, elusiveTally, elusiveWeek } = value as Record<
      string,
      unknown
    >;
    const levels = sbNoTraining();
    if (training && typeof training === "object")
      for (const id of SB_TRAINING)
        levels[id] = Math.min(
          SB_TRAINING_INFO[id].max,
          whole((training as Record<string, unknown>)[id]),
        );
    const records: SbProgress["contracts"] = {};
    if (contracts && typeof contracts === "object")
      for (const [key, entry] of Object.entries(contracts as Record<string, unknown>)) {
        if (!isRecordKey(key) || !entry || typeof entry !== "object") continue;
        const record = entry as Record<string, unknown>;
        const stars = Array.isArray(record.stars)
          ? SB_STARS.filter((star) => (record.stars as unknown[]).includes(star))
          : [];
        if (stars.length === 0) continue;
        records[key] = { stars, seconds: whole(record.seconds) };
      }
    return {
      marks: whole(marks),
      training: levels,
      contracts: records,
      elusiveTally: whole(elusiveTally),
      elusiveWeek:
        typeof elusiveWeek === "string" && DATE_PATTERN.test(elusiveWeek)
          ? elusiveWeek
          : null,
    };
  } catch {
    return SB_EMPTY_PROGRESS;
  }
};

const PROGRESS_STORAGE_KEY = "silentBlade:progress";

/** The progress a guest keeps on this device. */
export const readSbProgress = (): SbProgress => {
  try {
    return parseSbProgress(window.localStorage.getItem(PROGRESS_STORAGE_KEY));
  } catch {
    return SB_EMPTY_PROGRESS;
  }
};

/** Keep a guest's progress on this device. */
export const writeSbProgress = (progress: SbProgress) => {
  try {
    window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Storage can be full or blocked; progress still holds until the page closes.
  }
};

/**
 * A guest's progress as last saved by any tab, read just before a change is written so
 * the change builds on it; `fallback` when this device keeps none (empty or blocked).
 * Storage offers no cross-tab lock, so two tabs saving at the same instant can still
 * overwrite one another; that window is a single synchronous step and is accepted.
 */
export const latestSbProgress = (fallback: SbProgress): SbProgress => {
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    return raw ? parseSbProgress(raw) : fallback;
  } catch {
    return fallback;
  }
};

/**
 * Hand `onChange` a guest's progress whenever another tab saves it, so this tab builds on
 * it instead of overwriting it. Returns the unsubscribe.
 */
export const watchSbProgress = (onChange: (progress: SbProgress) => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === PROGRESS_STORAGE_KEY)
      onChange(readSbProgress());
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
};

/** The key of a region's contract, counting from 0. */
export const sbContractKey = (region: SbRegion, index: number) => `${region}-${index}`;

/** Whether a contract is cleared. */
const sbCleared = (progress: SbProgress, region: SbRegion, index: number) =>
  !!progress.contracts[sbContractKey(region, index)]?.stars.includes("cleared");

/**
 * Whether a contract is open: the first of Horizon always is, each other one opens when
 * the one before it is cleared, and a region's first opens once the region before it
 * has fallen to its captain.
 */
export const sbContractOpen = (
  progress: SbProgress,
  region: SbRegion,
  index: number,
) => {
  if (index > 0) return sbCleared(progress, region, index - 1);
  const previous = SB_REGIONS[SB_REGIONS.indexOf(region) - 1];
  return !previous || sbCleared(progress, previous, SB_CONTRACTS - 1);
};

/** Whether a signed-in player who last took an elusive contract `at` has this week's spent. */
export const sbElusiveTaken = (at: Date | null | undefined, now: Date) =>
  !!at && at >= periodStart("weekly", now);

/** The key of a region's heat level, counting from 1. */
export const sbHeatKey = (region: SbRegion, heat: number) => `heat-${region}-${heat}`;

/** Every contract and heat level key a record may be stored under. */
const LEVEL_KEYS = new Set(
  SB_REGIONS.flatMap((region) => [
    ...Array.from({ length: SB_CONTRACTS }, (_, index) => sbContractKey(region, index)),
    ...Array.from({ length: SB_HEAT_LEVELS }, (_, heat) => sbHeatKey(region, heat + 1)),
  ]),
);

/**
 * Whether a region's heat level is open: the first once the region's captain has fallen,
 * each other one once the level before it is cleared.
 */
export const sbHeatOpen = (progress: SbProgress, region: SbRegion, heat: number) => {
  if (heat < 1 || heat > SB_HEAT_LEVELS) return false;
  if (heat === 1) return sbCleared(progress, region, SB_CONTRACTS - 1);
  return !!progress.contracts[sbHeatKey(region, heat - 1)]?.stars.includes("cleared");
};

/** The highest heat level of a region cleared, 0 for none. */
export const sbHeatCleared = (progress: SbProgress, region: SbRegion) => {
  let cleared = 0;
  for (let heat = 1; heat <= SB_HEAT_LEVELS; heat++)
    if (progress.contracts[sbHeatKey(region, heat)]?.stars.includes("cleared"))
      cleared = heat;
  return cleared;
};

/** Stars held across every heat level, out of three per level. */
export const sbTotalHeatStars = (progress: SbProgress) => {
  let stars = 0;
  for (const region of SB_REGIONS)
    for (let heat = 1; heat <= SB_HEAT_LEVELS; heat++)
      stars += progress.contracts[sbHeatKey(region, heat)]?.stars.length ?? 0;
  return stars;
};

/** Whether any contract of a region is open. */
export const sbRegionOpen = (progress: SbProgress, region: SbRegion) =>
  sbContractOpen(progress, region, 0);

/** The furthest open contract, where a returning player picks up. */
export const sbNextContract = (progress: SbProgress) => {
  let next: { region: SbRegion; index: number } = { region: "horizon", index: 0 };
  for (const region of SB_REGIONS)
    for (let index = 0; index < SB_CONTRACTS; index++)
      if (sbContractOpen(progress, region, index)) {
        next = { region, index };
        if (!sbCleared(progress, region, index)) return next;
      }
  return next;
};

/** Stars held across every contract, out of three per contract. */
export const sbTotalStars = (progress: SbProgress) => {
  let stars = 0;
  for (const region of SB_REGIONS)
    for (let index = 0; index < SB_CONTRACTS; index++)
      stars += progress.contracts[sbContractKey(region, index)]?.stars.length ?? 0;
  return stars;
};

/**
 * The marks a finished run earns: each star's worth the first time the contract gives
 * it, a quarter on replays, and the pouches it picked up. A failed run earns nothing.
 */
const sbMarksFor = (run: SbRunResult, previous: SbRecord | undefined) => {
  if (!run.won) return 0;
  const repeat = (marks: number) => Math.floor(marks * SB_REPEAT_SHARE);
  const star = run.starMarks;
  let marks = 0;
  for (const earned of run.stars)
    marks += previous?.stars.includes(earned) ? repeat(star) : star;
  return marks + (previous ? repeat(run.pouchMarks) : run.pouchMarks);
};

/**
 * Bank a finished run: its marks join the total and its stars join the contract's
 * record, which keeps the quickest clear. Also names the region a captain's fall opened.
 */
export const settleSbRun = (progress: SbProgress, run: SbRunResult) => {
  const previous = progress.contracts[run.key];
  const marks = sbMarksFor(run, previous);
  const stars = SB_STARS.filter(
    (star) => run.stars.includes(star) || !!previous?.stars.includes(star),
  );
  const faster = !previous || (run.won && run.seconds < previous.seconds);
  const isBest =
    run.won && (!previous || stars.length > previous.stars.length || faster);
  const kept = keepLatestDated(progress.contracts, run.key);
  const contracts = run.won
    ? {
        ...kept,
        [run.key]: { stars, seconds: faster ? run.seconds : (previous?.seconds ?? 0) },
      }
    : progress.contracts;
  const next: SbProgress = {
    ...progress,
    marks: progress.marks + marks,
    contracts,
    elusiveTally:
      progress.elusiveTally + (run.won && run.key.startsWith("elusive-") ? 1 : 0),
  };
  const unlocked = SB_REGIONS.find(
    (region) => !sbRegionOpen(progress, region) && sbRegionOpen(next, region),
  );
  return { progress: next, marks, isBest, unlocked };
};

/** Buy the next level of a Shadow Den technique with banked marks. */
export const buySbTraining = (
  progress: SbProgress,
  id: SbTraining,
): SbProgress | null => {
  const cost = sbTrainingCost(id, progress.training);
  if (cost === null || cost > progress.marks) return null;
  return {
    ...progress,
    marks: progress.marks - cost,
    training: { ...progress.training, [id]: progress.training[id] + 1 },
  };
};

/**
 * Contract records with only the latest daily and elusive records kept: a new dated
 * record under `key` replaces the one of its kind from an earlier day or week.
 */
export const keepLatestDated = (
  contracts: SbProgress["contracts"],
  key: string,
): SbProgress["contracts"] => {
  const prefix = key.startsWith("daily-")
    ? "daily-"
    : key.startsWith("elusive-")
      ? "elusive-"
      : null;
  if (!prefix) return contracts;
  return Object.fromEntries(
    Object.entries(contracts).filter(
      ([entry]) => !entry.startsWith(prefix) || entry === key,
    ),
  );
};

const whole = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
