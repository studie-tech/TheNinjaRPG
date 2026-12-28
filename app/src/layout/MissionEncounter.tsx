import { useAtom } from "jotai";
import { ChevronRight, MapPin, X } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { useNavigationRouter } from "@/hooks/navigation";
import { useRandomMission } from "@/hooks/useRandomMission";
import { useCheckRewards } from "@/layout/Logbook";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { isWanderTile } from "@/libs/overworldWander";
import { missionEncounterAtom } from "@/libs/quest/missionEncounter";
import {
  hasShrineScene,
  SHRINE_GATE,
  SHRINE_STEPS,
  SHRINE_WELL,
  SWEEP_MS,
} from "@/libs/quest/shrineSteps";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { getNeighborCoordinates, getSectorTile } from "@/libs/sector-map/validation";
import type { SectorPoint, SectorUser } from "@/libs/sector-map/world-types";
import { storyActorKey, storyActorUser, storyPlacementId } from "@/libs/storyActors";
import { useActiveLayout } from "@/utils/LayoutContext";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import { defaultSpriteAccessories } from "@/validators/spriteWardrobe";

/** The retained sector and the management viewport share this cast and dialogue.
 * Only this overlay observes destination changes. Animation never ticks React. */
export function MissionEncounter({
  sector,
  map,
  hall,
  frame,
  refresh,
  covered,
  walk,
  moving,
  check,
}: Props) {
  const [stage, setStage] = useAtom(missionEncounterAtom);
  const world = useActiveLayout() === "sector";
  const router = useNavigationRouter();
  const {
    data: user,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    level: u.level,
    villageId: u.villageId,
    sector: u.sector,
    x: u.longitude,
    y: u.latitude,
    errand: u.userQuests.find((q) => q.quest.questType === "errand" && !q.endAt)?.quest,
    progress: u.questData?.find((t) => t.id === SHRINE_STEPS),
  }));
  const [question, ask] = useState(false);
  const [error, setError] = useState("");
  const [timer, setTimer] = useState<string>();
  const draw = useRandomMission();
  const { checkRewards, isCheckingRewards } = useCheckRewards();
  const sweep = api.quests.sweepShrine.useMutation({
    onMutate: () => prepareUserUpdate(),
    onSuccess: async (result, input, revision) => {
      if (!result.success) {
        setError(result.message);
        setTimer(undefined);
        return;
      }
      await updateUser(
        { questData: result.questData, updatedAt: result.updatedAt },
        { revision },
      );
      setTimer(result.start);
      if (input.action === "finish") setStage("well");
    },
    onError: () => {
      setTimer(undefined);
      setError("Could not confirm the sweep. Please try again.");
    },
  });
  const { mutate } = sweep;
  useEffect(() => {
    if (!timer) return;
    const id = setTimeout(() => mutate({ action: "finish", start: timer }), SWEEP_MS);
    return () => clearTimeout(id);
  }, [timer, mutate]);

  const shrine = user?.errand && hasShrineScene(user.errand);
  const gate = user?.progress?.goals.find((g) => g.id === SHRINE_GATE);
  const well = user?.progress?.goals.find((g) => g.id === SHRINE_WELL);
  const goal = gate?.done ? well : gate;
  const destination =
    goal?.sector === sector &&
    goal?.longitude !== undefined &&
    goal.latitude !== undefined
      ? { x: goal.longitude, y: goal.latitude }
      : null;
  const arrived =
    !!destination && user?.x === destination.x && user.y === destination.y;
  const talking = !!stage && stage !== "walking";
  const attendant =
    stage === "gate" ||
    stage === "well" ||
    stage === "reward" ||
    (!talking && !!shrine);
  const origin = attendant ? (stage === "well" ? gate : goal) : hall;
  const x = origin?.longitude,
    y = origin?.latitude;
  const role = attendant
    ? origin === well
      ? "well-attendant"
      : "gate-attendant"
    : "officer";
  const [ready, setReady] = useState(false);
  // A movement commit can precede the end of the visible walk.
  useEffect(() => {
    if (stage !== "walking" || !arrived || !shrine || (gate?.done && !well?.done))
      return;
    const id = setInterval(() => {
      if (moving()) return;
      clearInterval(id);
      if (!gate?.done) setStage("gate");
      else if (well?.done) setStage("reward");
    }, 100);
    return () => clearInterval(id);
  }, [stage, arrived, shrine, gate?.done, well?.done, setStage, check, moving]);

  useEffect(() => {
    if (!stage || draw.isPending || isCheckingRewards) return;
    if (stage === "offer" && shrine) setStage("briefing");
    else if (stage === "briefing" && arrived && !gate?.done) setStage("gate");
    else if (stage === "briefing" && well?.done) setStage("reward");
    else if (stage === "briefing" && gate?.done) setStage("well");
    else if (stage !== "offer" && !shrine) setStage(null);
  }, [
    stage,
    arrived,
    shrine,
    gate?.done,
    well?.done,
    draw.isPending,
    isCheckingRewards,
    setStage,
  ]);
  useEffect(() => {
    ask(false);
    setError("");
  }, [stage]);

  const hasDestination = !!destination;
  const cast = useMemo(() => {
    if (!map || x == null || y == null || (attendant && !hasDestination)) return;
    const neighbors = getNeighborCoordinates({ x, y });
    const at = [neighbors[1], ...neighbors].find(
      (p) => p && isWanderTile(getSectorTile(map, p), false) && !covered(p),
    ) ?? { x, y };
    const actor = storyActorUser({
      id: role,
      name: attendant ? "Miyo" : "Captain Ren",
      sector,
      at,
      interaction: talking ? "AMBIENT" : "FRIENDLY",
      walk: { tiles: [at], startAt: 0, stepMs: 1 },
      appearance: resolveSpriteAppearance(
        attendant
          ? {
              gender: "Female",
              spriteWardrobe: {
                clothing: { top: "white", trousers: "black", footwear: "brown" },
                accessories: defaultSpriteAccessories,
              },
              attributes: [
                "Ponytail",
                "Black hair",
                "Light skin",
                "Amber eyes",
                "Soft features",
              ],
            }
          : {
              gender: "Male",
              spriteWardrobe: {
                clothing: { top: "green", trousers: "gray", footwear: "black" },
                accessories: defaultSpriteAccessories,
              },
              attributes: [
                "Topknot",
                "Gray hair",
                "Olive skin",
                "Brown eyes",
                "Hard features",
                "Short Goatee",
              ],
            },
      ),
    });
    if (attendant) actor.storyProp = origin === well ? "well" : "gate";
    // Presence events can replace individual users in place without replacing the array.
    let lastRevision = -1;
    let last: SectorUser[] | undefined;
    let merged: SectorUser[] = [];
    return {
      withCast: (users: SectorUser[], revision: number) => {
        if (last !== users || lastRevision !== revision) {
          lastRevision = revision;
          last = users;
          merged = [...users, actor];
        }
        return merged;
      },
    };
  }, [map, x, y, sector, role, attendant, talking, hasDestination, covered]);
  useLayoutEffect(() => {
    if (!cast) return;
    frame.current = {
      ...cast,
      speaker: talking
        ? { key: storyActorKey(role), since: performance.now(), silent: !!timer }
        : undefined,
      tap: (id) => {
        if (id !== storyPlacementId(role)) return false;
        if (well?.done) setStage("reward");
        else go();
        return true;
      },
    };
    refresh();
    return () => {
      frame.current = null;
      refresh();
    };
  }, [
    cast,
    role,
    arrived,
    gate?.done,
    well?.done,
    destination?.x,
    destination?.y,
    stage,
    question,
    timer,
  ]);
  useEffect(() => {
    setReady(false);
    const id = setTimeout(() => setReady(true), 430);
    return () => clearTimeout(id);
  }, [role, talking]);

  if (!user) return null;
  const leave = () => {
    setStage(null);
    if (world && stage === "offer") void router.push("/missionhall");
  };
  function go() {
    if (!destination) {
      setError("Return to your home village to continue.");
      return;
    }
    setStage("walking");
    if (!arrived) walk(destination);
    else if (gate?.done && !well?.done)
      void check().catch(() => setError("Could not confirm arrival."));
  }
  if (!talking) {
    if (
      !shrine ||
      !destination ||
      (stage === "walking" && arrived && (!gate?.done || well?.done))
    )
      return null;
    return (
      <button
        type="button"
        data-map-hud=""
        className="absolute left-1/2 z-20 flex max-w-[90%] -translate-x-1/2 items-center gap-2 rounded-full border border-amber-200/50 bg-slate-950/90 px-4 py-2 font-semibold text-amber-100 shadow-lg hover:bg-slate-800"
        style={{ bottom: "calc(var(--sector-bottom-nav-space,0px) + 1rem)" }}
        onClick={well?.done ? () => setStage("reward") : go}
      >
        <MapPin size={15} />
        {error ||
          (well?.done
            ? "Collect reward"
            : arrived
              ? "Talk to Miyo"
              : gate?.done
                ? "Shrine Steps · Well"
                : "Shrine Steps · Gate")}
      </button>
    );
  }
  const offer = stage === "offer";
  const reward = stage === "reward";
  const atGate = stage === "gate";
  const other = offer && user.errand && !shrine;
  const dialogue = lines[stage];
  const prompt = "prompt" in dialogue ? dialogue.prompt : null;
  const line = other
    ? user.errand?.name
    : question && "answer" in dialogue
      ? dialogue.answer
      : dialogue.line;
  const busy = draw.isPending || sweep.isPending || isCheckingRewards;
  const primary = () => {
    setError("");
    if (timer) {
      setTimer(undefined);
      mutate({ action: "cancel", start: timer });
    } else if (other) leave();
    else if (offer)
      draw.mutate(
        {
          type: "errand",
          rank: "D",
          userLevel: user.level,
          userVillageId: user.villageId,
          userSector: user.sector,
          supportsAnnouncements: true,
        },
        {
          onSuccess: (r) => {
            if (!r.success) setError(r.message ?? "Please try again.");
          },
        },
      );
    else if (reward) checkRewards({ questId: SHRINE_STEPS });
    else if (atGate) mutate({ action: "start" });
    else go();
  };
  return (
    <section
      data-map-hud=""
      data-mission-scene=""
      aria-label="Village conversation"
      className="absolute inset-0 z-30 flex flex-col justify-end bg-linear-to-t from-[#030811]/95 via-[#040812]/10 to-transparent text-amber-50"
    >
      <div className="mx-auto grid max-h-[60%] w-full max-w-[840px] items-end gap-3 overflow-y-auto px-5 pb-7 sm:grid-cols-[1.4fr_1fr] sm:gap-10 sm:px-10 sm:pb-12">
        <div aria-live="polite" className="text-shadow-black text-shadow-lg">
          <p className="text-[11px] font-bold tracking-[.2em] text-amber-200 uppercase">
            {offer ? "Mission Hall" : "Shrine Steps"} ·{" "}
            {attendant ? "Shrine attendant" : "Duty officer"}
          </p>
          <h2 className="my-1 font-serif text-3xl font-bold text-white">
            {attendant ? "Miyo" : "Captain Ren"}
          </h2>
          <p className="text-[clamp(14px,1.3vw,18px)] leading-snug font-medium">
            {timer ? "Sweeping the shrine steps…" : line}
          </p>
          {timer && (
            <div
              role="progressbar"
              aria-label="Sweeping"
              className="mt-3 h-1 overflow-hidden rounded bg-white/25"
            >
              <div
                className="h-full origin-left bg-amber-200"
                style={{ animation: `mission-sweep ${SWEEP_MS}ms linear both` }}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-rose-200">
              {error}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1 text-[14px] font-semibold">
          <button
            type="button"
            className="mission-choice"
            onClick={primary}
            disabled={busy || !ready}
          >
            <ChevronRight size={16} />
            {busy
              ? "Please wait…"
              : timer
                ? "Stop sweeping"
                : other
                  ? "Review assignment"
                  : dialogue.action}
          </button>
          {!timer && !other && !question && prompt && (
            <button
              type="button"
              className="mission-choice"
              disabled={busy}
              onClick={() => ask(true)}
            >
              <ChevronRight size={16} />
              {prompt}
            </button>
          )}
          {!timer && !other && (
            <button
              type="button"
              className="mission-choice"
              disabled={busy}
              onClick={leave}
            >
              <X size={15} />
              {offer ? "Maybe later" : "Leave conversation"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** Presentation only. The tracker determines which beats are available and pays all rewards. */
const lines = {
  offer: {
    line: "I have a stack of requests from the village. Can you take the next one?",
    action: "Draw a random errand",
    prompt: "How does it work?",
    answer: "One errand at a time. Take the next slip and see it through.",
  },
  briefing: {
    line: "Miyo needs a hand before prayers. Meet her at the shrine gate. She’ll have a broom ready for you.",
    action: "Meet Miyo at the gate",
    prompt: "How will I know her?",
    answer:
      "Look for the white tunic by the red gate. She’s been tending those steps since before I could hold a kunai.",
  },
  gate: {
    line: "The whole path, please, from the gate to the steps. The spirits notice corners.",
    action: "Start sweeping · 5s",
    prompt: "Why the corners?",
    answer: "A leaf caught in a corner can stay there all winter. So can a bad habit.",
  },
  well: {
    line: "Now fresh water for the offering bowls. From the well, not the trough. The spirits notice that too.",
    action: "Fetch water at the well",
  },
  reward: {
    line: "Clean steps and fresh water. Even the corners! The spirits will be pleased. You have my thanks.",
    action: "Collect reward",
  },
} as const;

export type MissionFrame = {
  speaker?: { key: string; since: number; silent: boolean };
  withCast: (users: SectorUser[], revision: number) => SectorUser[];
  tap: (id: string) => boolean;
};
type Props = {
  sector: number;
  map: NormalizedSectorMap | null | undefined;
  hall?: { longitude: number; latitude: number };
  frame: RefObject<MissionFrame | null>;
  refresh: () => void;
  covered: (point: SectorPoint) => boolean;
  walk: (point: SectorPoint) => void;
  moving: () => boolean;
  check: () => Promise<unknown>;
};
