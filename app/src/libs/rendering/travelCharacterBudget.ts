import { MAX_FRAME_RATE } from "@/libs/rendering/frameLoop";
import { WORLD_DETAIL } from "@/libs/rendering/worldDetail";

/** Nominal interval of a full-rate frame, which the slow and healthy thresholds are scaled to. */
const FULL_RATE_MS = 1000 / MAX_FRAME_RATE;
/** A window whose frames average this much over their requested interval sheds bodies. */
const SLOW_RATIO = 1.5;
/** Full-rate windows averaging under this ratio count towards recovering bodies. */
const HEALTHY_RATIO = 1.11;

/**
 * Adapt the character body budget over two seconds of measured frame time; recover after four
 * healthy windows. Each interval is measured against the interval its scene requested, so an
 * idle map paced at the ambient rate is not mistaken for a slow one; only full-rate windows
 * show the headroom that earns more bodies.
 */
export const createTravelCharacterBudget = (
  initialLimit = WORLD_DETAIL.travelCharacters,
) => {
  // Native depth poses have a cold composition cost; earn a larger crowd through sustained frame headroom.
  let limit = Math.max(
    WORLD_DETAIL.travelCharactersMin,
    Math.min(initialLimit, WORLD_DETAIL.travelCharactersMax),
  );
  let previous: number | undefined;
  let elapsed = 0,
    expectedElapsed = 0,
    longestExpected = 0,
    isFullRate = true,
    frames = 0,
    healthyWindows = 0,
    longestGap = 0;
  return {
    get limit() {
      return limit;
    },
    /**
     * Sample monotonic frame time with the interval the scene requested for it; available
     * candidate demand bounds slow-window backoff.
     */
    sample(now: number, continuous = true, demand = limit, expected = FULL_RATE_MS) {
      const restart = () => {
        elapsed = expectedElapsed = longestGap = longestExpected = frames = 0;
        isFullRate = true;
      };
      // Intentional on-demand intervals measure invalidation cadence, not rendering capacity.
      if (!continuous) {
        previous = undefined;
        restart();
        healthyWindows = 0;
        return false;
      }
      const interval = previous === undefined ? 0 : now - previous;
      previous = now;
      if (interval <= 0) {
        restart();
        healthyWindows = 0;
        return false;
      }
      // Exclude the largest long gap per window: suspension or an isolated stall is not
      // sustained load, but repeated slow frames must still reduce the body count.
      if (interval > 250) {
        if (!longestGap) {
          restart();
          healthyWindows = 0;
        }
        if (interval > longestGap) {
          longestGap = interval;
          longestExpected = expected;
        }
      }
      elapsed += interval;
      expectedElapsed += expected;
      isFullRate &&= expected <= FULL_RATE_MS;
      frames++;
      // The excluded gap contributes neither time nor a sample to the pacing average.
      const measured = elapsed - longestGap;
      if (measured < 2000) return false;
      const ratio = measured / (expectedElapsed - longestExpected);
      const wasFullRate = isFullRate;
      restart();
      const before = limit;
      if (ratio > SLOW_RATIO) {
        // At or below the floor, lowering capacity cannot remove any actual bodies.
        if (demand > WORLD_DETAIL.travelCharactersMin)
          limit = Math.max(
            WORLD_DETAIL.travelCharactersMin,
            Math.min(limit, demand) - 4,
          );
        healthyWindows = 0;
      } else if (wasFullRate && ratio < HEALTHY_RATIO) {
        if (++healthyWindows >= 4) {
          limit = Math.min(WORLD_DETAIL.travelCharactersMax, limit + 4);
          healthyWindows = 0;
        }
      } else healthyWindows = 0;
      return before !== limit;
    },
  };
};
