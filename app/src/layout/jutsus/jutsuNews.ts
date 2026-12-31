import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";

/**
 * The one place that tells what came of the last change of the loadout or the queue: the one
 * the player looks at when the answer comes, as it can come late. Open details cover the
 * window, so a refusal stands in them, with its jutsu's name once the player went on to
 * another one; a success they show by themselves. Without them, what became of a level in the
 * queue stands under the queue while that is in view, and everything else at the foot. Places
 * the player closes are cleared by the window, so nothing read there is told again.
 */
export const placeJutsuNews = ({
  refusal,
  outcome,
  openId,
  isQueueShown,
  nameOf,
}: {
  refusal: JutsuLoadoutControl["refusal"];
  outcome: JutsuTraining["outcome"];
  /** The jutsu whose details are open. */
  openId: string | null;
  /** The training queue is in view, in the list or unfolded from its chip. */
  isQueueShown: boolean;
  nameOf: (jutsuId: string) => string | undefined;
}): JutsuNewsPlaces => {
  const refused = refusal
    ? { jutsuId: refusal.change.jutsuId, message: refusal.message }
    : outcome && !outcome.success
      ? outcome
      : null;
  if (openId && refused) {
    const { jutsuId, message } = refused;
    const about = jutsuId !== openId && (nameOf(jutsuId) ?? "Another jutsu");
    return { ...NOTHING, details: about ? `${about}: ${message}` : message };
  }
  // A start comes from a jutsu, which can stand far from the queue.
  return outcome && outcome.action !== "start" && isQueueShown
    ? { ...NOTHING, queue: outcome, foot: { refusal, outcome: null } }
    : { ...NOTHING, foot: { refusal, outcome } };
};

const NOTHING: JutsuNewsPlaces = {
  details: null,
  queue: null,
  foot: { refusal: null, outcome: null },
};

type JutsuNewsPlaces = {
  /** Why something was refused, in the open details. */
  details: string | null;
  /** What became of a level, under the queue. */
  queue: JutsuTraining["outcome"];
  /** At the loadout, or at the window's foot where that is out of view. */
  foot: {
    refusal: JutsuLoadoutControl["refusal"];
    outcome: JutsuTraining["outcome"];
  };
};
