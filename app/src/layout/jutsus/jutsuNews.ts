import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";

/**
 * Puts what came of the last change of the loadout or the queue in one place: where the player
 * looks when the answer comes, as it can come late. Open details cover the window, so a
 * refusal stands in them; a success they show by themselves. Without them, what became of a
 * level in the queue stands under the queue while that is in view, and everything else at the
 * foot. A refusal names its jutsu, except in the details of that one. The window clears what
 * was told in a place once the player closes it.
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
  const tell = (jutsuId: string, message: string) => {
    if (jutsuId === openId) return message;
    // One without a name has left every list since.
    const name = nameOf(jutsuId) ?? (openId && "Another jutsu");
    return name ? `${name}: ${message}` : message;
  };
  const refused = refusal && tell(refusal.change.jutsuId, refusal.message);
  const told =
    outcome && !outcome.success
      ? { ...outcome, message: tell(outcome.jutsuId, outcome.message) }
      : outcome;
  const news = refused ?? (told && !told.success ? told.message : null);
  if (openId && news) return { ...NOTHING, details: news };
  // A start comes from a jutsu, which can stand far from the queue.
  return told && told.action !== "start" && isQueueShown
    ? { ...NOTHING, queue: told, foot: { refusal: refused, outcome: null } }
    : { ...NOTHING, foot: { refusal: refused, outcome: told } };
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
    /** Why the loadout was not changed. */
    refusal: string | null;
    /** What came of a training. */
    outcome: JutsuTraining["outcome"];
  };
};
