import { useSetAtom } from "jotai";
import { ChevronRight, Swords } from "lucide-react";
import type { ComponentProps } from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { IMG_URL_ASSISTANT, TUTORIAL_STARTER_QUEST_ID } from "@/drizzle/constants";
import { useQuestFight } from "@/hooks/useQuestFight";
import { type StoryOffer, useStoryOffer } from "@/hooks/useStoryOffer";
import type { NpcDialogModal } from "@/layout/NpcDialogModal";
import { StoryAnswers } from "@/layout/StoryAnswers";
import { activityDockRequestAtom } from "@/libs/activityDock";
import type { MapAnchor } from "@/libs/mapAnchors";
import type { MapSpeechLine } from "@/libs/mapSpeech";
import { isWanderTile } from "@/libs/overworldWander";
import { examOfficer } from "@/libs/quest/villageCast";
import type { createWorldTravelScene } from "@/libs/rendering/world3d/travel";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { getSectorTile, postCells } from "@/libs/sector-map/validation";
import { tutorialGate } from "@/libs/sector-map/village-walls";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { companionWalk, storyPlacementId } from "@/libs/storyActors";
import {
  CAST_AI_IDS,
  CAST_NAMES,
  planStoryMeeting,
  planStoryScene,
  STORY_LINES,
  type StoryLine,
  type StoryLineId,
  type StoryRole,
  type StoryScene,
  type StorySceneKind,
  storyFigure,
  storyRoleKey,
  storySceneActors,
} from "@/libs/storyScene";
import {
  OPENING_KINDS,
  spokenStepAtom,
  storyScenePlayingAtom,
  villageChoiceHiddenAtom,
} from "@/libs/storySceneState";
import {
  type getTrialsMapScene,
  STARTER_QUEST_OBJECTIVES,
  TUTORIAL_AMBUSH_STEP_ID,
  TUTORIAL_VILLAGE_CHOICE_STEP_ID,
  toObjectiveIds,
} from "@/libs/tutorial";
import {
  TUTORIAL_STEPS,
  type TutorialMapScene,
  type TutorialStepConfig,
} from "@/libs/tutorialSteps";
import { parseHtml } from "@/utils/parse";

/** Whose words a scene's speaker says. */
const spokenWordsOf = (says: TutorialMapScene["says"] | undefined) =>
  typeof says === "string" ? "own" : (says?.from ?? "lesson");

/** What a scene's speaker says. */
const spokenTextOf = (
  says: TutorialMapScene["says"],
  step: TutorialStepConfig,
  offer: StoryOffer | undefined,
) =>
  typeof says === "string"
    ? says
    : says.from === "objective"
      ? offer?.dialog?.description
      : step.description;

/**
 * The tutorial's scenes on the sector map, drawn only for the player: the opening of the
 * Academy Trials, and the meetings of steps with a `mapScene`. The figures are added to what
 * the renderer reads, so no map logic meets them; `onStoryTap` runs what the control of a
 * tapped one does. `lines` hold the answers the speaker waits for, and `conversation` the
 * dialog talking to them opens. `target` is what the lesson points at. Reduced motion
 * starts at the end of the chase, ready for the player's response.
 */
export const useStoryScene = (info: {
  userId?: string;
  step: TutorialStepConfig | undefined;
  /** Published entrance of the school Lemu is leading the player to. */
  academy?: { longitude: number; latitude: number };
  /** A live World Centric scene can hold the speaker for the player's reply. */
  isWorldCentric?: boolean;
  /** A Trials scene follows the attempt even when lessons are off. */
  trials?: ReturnType<typeof getTrialsMapScene>;
  /** The selected hall marker has been reached and the visible walk has stopped. */
  atReport?: boolean;
  /** The viewer's sector and where they stand in it, once the map shows it. */
  sector: number;
  map: NormalizedSectorMap | undefined;
  getPosition: () => { x: number; y: number } | undefined;
  /** The rendered map, once it shows; scenery may still be arriving. */
  scenery: StoryScenery | null | undefined;
  /** The server-corrected clock the renderer walks NPCs by. */
  getNow: () => number;
  /** Has the renderer reconcile its actors. */
  onCastChange: () => void;
}) => {
  // Reuse the dialogue and controls without starting or advancing a lesson.
  const { trials } = info;
  const step =
    info.step ?? (trials && TUTORIAL_STEPS.find((entry) => entry.id === trials.id));
  const guided = !!info.step;
  const stepId = step?.id;
  const opening = stepId ? OPENING_KINDS[stepId] : undefined;
  const offer = useStoryOffer(step?.mapScene && step);
  const { map, sector, userId } = info;
  const academy = info.isWorldCentric && opening ? info.academy : undefined;
  const schoolX = academy?.longitude;
  const schoolY = academy?.latitude;
  const report = trials?.report;
  const officer = useMemo(
    () =>
      report && map?.sector === sector ? examOfficer(map, report, guided) : undefined,
    [map, report, sector, guided],
  );
  const captain = stepId === "exam-claim" && info.atReport ? officer : undefined;
  const mapScene =
    (step?.chapter === "exam" && !trials && stepId !== "exam-claim") ||
    (stepId === "exam-claim" && (!offer?.claim || (!guided && !captain)))
      ? undefined
      : step?.mapScene;
  const kind: StorySceneKind | undefined = trials?.ridge
    ? "ridge"
    : (opening ?? (mapScene && "meeting"));
  // One scene lasts through the lessons that share its figures and place.
  const sceneKey = trials
    ? [
        trials.key,
        trials.examMarker ? trials.id : (mapScene?.cast.join() ?? trials.id),
        trials.ridge?.x,
        trials.ridge?.y,
        trials.examMarker?.x,
        trials.examMarker?.y,
        captain?.key,
      ].join(":")
    : mapScene
      ? mapScene.cast.join()
      : kind;
  const seenAmbush = useRef<string>(undefined);
  const companions =
    info.isWorldCentric && guided
      ? (step?.companions ??
        (step?.chapter === "academy" || step?.chapter === "tools"
          ? INSTRUCTOR
          : undefined))
      : undefined;
  const { data: art, isPending } = api.travel.getStoryCast.useQuery(undefined, {
    enabled: !!kind || !!companions?.includes("pup"),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [staged, setScene] = useState<{
    key: string;
    map: NormalizedSectorMap;
    plan: StoryScene;
    startAt: number;
    missedChase: boolean;
  }>();
  const scene = staged?.key === sceneKey && staged?.map === map ? staged : undefined;
  const [spoken, setSpoken] = useState<StoryLineId[]>([]);
  const lemuRef = useRef<{ x: number; y: number } | undefined>(undefined);
  const infoRef = useRef({ ...info, mapScene });
  useLayoutEffect(() => {
    infoRef.current = { ...info, mapScene };
  });
  const setPlaying = useSetAtom(storyScenePlayingAtom);

  // Stage each scene once, where the player stands as its lesson opens on a loaded map.
  // Artwork that fails to load leaves its figures out rather than holding the lesson.
  const { scenery } = info;
  const [settled, setSettled] = useState<StoryScenery>();
  useEffect(() => {
    if (!kind || !scenery) return;
    let isCurrent = true;
    const settle = () => {
      if (isCurrent) setSettled(scenery);
    };
    const timer = setTimeout(settle, SCENERY_WAIT_MS);
    void scenery.sceneryReady().then(settle, settle);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [kind, scenery]);
  const proctorArt = art?.[CAST_AI_IDS.proctor];
  const isStageable =
    !!kind &&
    !!scenery &&
    settled === scenery &&
    !!map &&
    !isPending &&
    (mapScene?.cast[0] !== "proctor" ||
      !!proctorArt?.avatar ||
      (!!proctorArt &&
        "spriteAppearance" in proctorArt &&
        !!proctorArt.spriteAppearance));
  useEffect(() => {
    if (!isStageable || !kind || !scenery || !sceneKey) {
      setScene(undefined);
      return;
    }
    const { getPosition, getNow } = infoRef.current;
    const player = getPosition();
    const { trials, mapScene } = infoRef.current;
    if (!map || !player) return;
    const isReduced = prefersReducedMotion();
    const now = getNow();
    const startAt = isReduced ? now - REDUCED_HEAD_START_MS : now;
    const posts = map.anchors.filter((anchor) => anchor.post).flatMap(postCells);
    const ground = {
      player,
      isOpen: (tile: { x: number; y: number }) =>
        isWanderTile(getSectorTile(map, tile), false) &&
        (!trials?.report ||
          !posts.some((post) => post.x === tile.x && post.y === tile.y)),
      isCovered: (tile: { x: number; y: number }) =>
        posts.some((post) => post.x === tile.x && post.y === tile.y) ||
        scenery.isTileCovered(sector, tile),
      startAt,
    };
    const repeat =
      kind === "ambush" && !infoRef.current.step && seenAmbush.current === sceneKey;
    let plan =
      kind === "meeting"
        ? mapScene &&
          planStoryMeeting({
            ...ground,
            cast: mapScene.cast,
            clearApproach:
              mapScene.cast.length > 1 && infoRef.current.isWorldCentric
                ? (at) =>
                    scenery.clearApproach(sector, player, at, mapScene.cast.length - 1)
                : undefined,
            beside: trials?.examMarker,
          })
        : planStoryScene({
            ...ground,
            kind: repeat ? "standoff" : kind,
            previousLemu: lemuRef.current,
            gate:
              kind === "ambush" && !repeat && infoRef.current.isWorldCentric
                ? tutorialGate(map)
                : undefined,
            destination:
              schoolX !== undefined && schoolY !== undefined
                ? { x: schoolX, y: schoolY }
                : undefined,
            clearApproach: infoRef.current.isWorldCentric
              ? (at) => scenery.clearApproach(sector, player, at)
              : undefined,
            clearFooting: infoRef.current.isWorldCentric
              ? (at) => !scenery.isTileCovered(sector, at, "footing")
              : undefined,
            ridge: trials?.ridge,
          });
    if (!plan && kind === "ambush")
      plan = planStoryScene({ ...ground, kind: "standoff" });
    if (!plan) {
      setScene(undefined);
      return;
    }
    lemuRef.current = plan.cast
      .find((entry) => entry.role === "lemu")
      ?.walk.tiles.at(-1);
    if (kind === "ambush") seenAmbush.current = sceneKey;
    setScene({
      key: sceneKey,
      map,
      plan,
      startAt,
      missedChase: kind === "ambush" && (isReduced || plan.kind !== "ambush"),
    });
    if (plan.kind !== "ambush" || isReduced) return;
    if (infoRef.current.step) setPlaying(true);
    const timer = setTimeout(() => setPlaying(false), plan.endsAt);
    return () => {
      clearTimeout(timer);
      setPlaying(false);
    };
  }, [kind, sceneKey, isStageable, map, sector, scenery, setPlaying, schoolX, schoolY]);

  // Each line stands for its own stretch of the scene.
  const setSpokenStep = useSetAtom(spokenStepAtom);
  const says = mapScene?.says;
  const spokenWords = spokenWordsOf(says);
  useEffect(() => {
    if (!scene || !stepId || !scene.plan.lines.length) return;
    const { lines } = scene.plan;
    const speak = () => {
      const elapsed = infoRef.current.getNow() - scene.startAt;
      setSpoken(
        lines
          .filter((line) => elapsed >= line.from && elapsed < line.until)
          .map(lineId),
      );
    };
    speak();
    if (guided) setSpokenStep({ stepId, words: spokenWords });
    const elapsed = infoRef.current.getNow() - scene.startAt;
    const timers = lines
      .flatMap((line) => [line.from, line.until])
      .filter((at) => at > elapsed && Number.isFinite(at))
      // A timer can come a moment early; the next frame's clock is past the boundary.
      .map((at) => setTimeout(speak, at - elapsed + 30));
    return () => {
      timers.forEach(clearTimeout);
      setSpoken([]);
      if (guided) setSpokenStep(null);
    };
  }, [scene, stepId, spokenWords, setSpokenStep, guided]);
  // A figure takes the map's attack control once its fight is the player's to start.
  const isRematch = mapScene?.offers === "fight";
  const fight = useQuestFight(
    isRematch && typeof step?.relatedValue === "string"
      ? {
          questId: step.relatedValue,
          battleId: step.objectiveId ? toObjectiveIds(step.objectiveId)[0] : "",
        }
      : {
          questId: TUTORIAL_STARTER_QUEST_ID,
          dialogId: STARTER_QUEST_OBJECTIVES.stand,
          battleId: STARTER_QUEST_OBJECTIVES.double,
        },
  );
  const foe = isRematch ? mapScene.cast.at(-1) : "double";
  const canAttack =
    !!fight && !!foe && spoken.includes(isRematch ? "meeting" : "challenge");
  // A speaker takes the talk control while they wait for an answer.
  const speaker = mapScene?.cast[0];
  const isVillageChoice = stepId === TUTORIAL_VILLAGE_CHOICE_STEP_ID;
  const setVillageChoiceHidden = useSetAtom(villageChoiceHiddenAtom);
  const requestActivity = useSetAtom(activityDockRequestAtom);
  const [talkingId, setTalkingId] = useState<string>();
  const [choiceHidden, setChoiceHidden] = useState(false);
  const delayedTalk = useRef<ReturnType<typeof setTimeout>>(undefined);
  useLayoutEffect(() => {
    setChoiceHidden(false);
    setTalkingId(undefined);
    return () => clearTimeout(delayedTalk.current);
  }, [scene, stepId, offer?.dialog?.id]);
  const canTalk =
    !!scene &&
    !!offer?.dialog &&
    mapScene?.offers === "answer" &&
    spoken.includes("meeting");
  const talk = () => {
    if (!isVillageChoice) setTalkingId(offer?.dialog?.id);
    else if (guided) {
      // The chooser lives in the tutorial tab, unmounted while Activity is closed or on Quests.
      setVillageChoiceHidden(false);
      if (userId)
        requestActivity((current) => ({
          userId,
          sequence: current.sequence + 1,
          open: true,
          tab: "tutorial",
        }));
    } else setChoiceHidden(false);
  };
  const missedChase =
    stepId === TUTORIAL_AMBUSH_STEP_ID &&
    (scene?.missedChase || !art?.[CAST_AI_IDS.pup] || !art?.[CAST_AI_IDS.courier]);
  const lines: MapSpeechLine[] = (scene?.plan.lines ?? [])
    .filter((line) => spoken.includes(line.id))
    .flatMap((line) => {
      const text =
        step &&
        (line.id === "meeting"
          ? (captain?.line ?? (says && spokenTextOf(says, step, offer)))
          : line.id === "challenge" && missedChase
            ? "A masked courier just chased a pup past the gate. That’s a smoke double blocking our way. Take it down!"
            : lineText(line.id, step));
      return text
        ? [
            {
              // The bubble of an answered question is replaced by the next one's.
              id: `${step.id}:${line.id}:${offer?.dialog?.id ?? ""}`,
              anchor: {
                kind: "actor" as const,
                key: captain?.key ?? storyRoleKey(line.role),
              },
              speaker:
                captain?.name ??
                step.speaker?.name ??
                (line.role === "pup" ? undefined : CAST_NAMES[line.role]),
              voiceSequence:
                scene?.plan.kind === "ambush"
                  ? `${step.id}:${scene.startAt}`
                  : undefined,
              isAnimalCall: line.id === "yelp",
              tone: line.id === "yelp" ? ("shout" as const) : ("say" as const),
              text: typeof text === "string" ? parseHtml(text) : text,
              footer:
                line.id === "meeting" && offer ? (
                  <StoryAnswers
                    offer={offer}
                    onTalk={talk}
                    talkLabel={isVillageChoice ? "Choose my village" : undefined}
                  />
                ) : undefined,
            },
          ]
        : [];
    });

  // The third-person camera briefly turns to the speaker, then releases the view.
  // Never take the camera away from a player walking towards the ridge.
  const lastLine = lines.at(-1);
  const speaking = lastLine?.anchor;
  // A reply releases the camera. Only the player can start moving.
  const [departure, depart] = useState<{ plan: StoryScene; at: number }>();
  const departed = scene && departure?.plan === scene.plan ? departure : undefined;
  const { isWorldCentric } = info;
  const dismissed = departed && mapScene?.offers === "continue";
  const walkMarker = trials?.examMarker;
  // The proctor waits while the player prepares. Keep doors and navigation
  // available and let the highlighted clone take the challenge on the map.
  const canPrepare = isWorldCentric && isRematch;
  const exchange = (() => {
    if (!guided || !scene || !step || !isWorldCentric || departed) return;
    const { plan } = scene;
    if (
      plan.kind === "greeting" ||
      plan.kind === "ridge" ||
      walkMarker ||
      mapScene?.offers === "continue"
    ) {
      const rescue = plan.kind === "ridge";
      if (!rescue && !lastLine) return;
      return {
        title: rescue
          ? "The missing pup"
          : walkMarker
            ? "Genin exam"
            : mapScene?.offers === "continue"
              ? "After the ambush"
              : "Horizon · Village gate",
        name: rescue ? "Cornered on the ridge" : lastLine?.speaker,
        line: rescue
          ? "The courier stands between you and the pup. You’ll have to fight to get past."
          : lastLine?.text,
        replies: (
          <button
            type="button"
            className="mission-choice"
            onClick={() => depart({ plan, at: info.getNow() })}
          >
            <ChevronRight size={18} />
            {rescue
              ? "I’ll reach the pup"
              : walkMarker
                ? "I’m ready"
                : (mapScene?.reply ?? "I’ll follow you")}
          </button>
        ),
      };
    }
    if (!lastLine || canPrepare) return;
    if (canAttack)
      return {
        title: "Smoke double",
        voiceSequence: lastLine.voiceSequence,
        name: `${lastLine.speaker}, at your side`,
        line: lastLine.text,
        replies: (
          <button
            type="button"
            className="mission-choice"
            disabled={fight.isPending}
            onClick={fight.start}
          >
            <Swords size={18} />
            {fight.isPending ? "Entering battle…" : "Attack smoke double"}
          </button>
        ),
      };
    // Village selection has its own comparison panel and must keep the dock accessible.
    if (!isVillageChoice && offer && (offer.claim || offer.dialog?.answers.length))
      return {
        title: step.title,
        name: lastLine.speaker,
        line: lastLine.text,
        replies: <StoryAnswers offer={offer} inScene />,
      };
  })();
  const holdShot = !!exchange;
  // Terrain is ready before the opening cast. Keep the first view on the speaker
  // and let the lesson proceed even if staging or a model download fails.
  const welcome = isWorldCentric && guided && opening === "greeting" && !departed;
  const [welcomeReady, setWelcomeReady] = useState(false);
  const framingWelcome = !!welcome && !welcomeReady;
  useEffect(() => {
    if (!welcome || !scenery) {
      setWelcomeReady(false);
      return;
    }
    if (welcomeReady || settled !== scenery) return;
    const timeout = setTimeout(() => setWelcomeReady(true), 2400);
    return () => clearTimeout(timeout);
  }, [welcome, scenery, settled, welcomeReady]);
  // At the ridge the courier blocks the pup. In a conversation the first actor
  // speaks and the others share the shot without lip-syncing the speaker's line.
  const rescue = holdShot && scene?.plan.kind === "ridge" && !!art?.[CAST_AI_IDS.pup];
  const silent = !!rescue || (holdShot && canAttack);
  const speakerKey = rescue
    ? storyRoleKey("pup")
    : holdShot && canAttack
      ? storyRoleKey(foe)
      : !dismissed &&
          (!guided || !!isWorldCentric) &&
          speaking?.kind === "actor" &&
          (holdShot ||
            (!guided && spoken.includes("challenge")) ||
            (spoken.includes("meeting") && !walkMarker && !isRematch))
        ? speaking.key
        : undefined;
  const company = useMemo(() => {
    if (rescue && art?.[CAST_AI_IDS.courier]) return [storyRoleKey("courier")];
    if (!holdShot || canAttack || scene?.plan.kind !== "meeting") return;
    return scene.plan.cast.slice(1).flatMap(({ role }) => {
      const id = CAST_AI_IDS[role];
      return !id || art?.[id] ? [storyRoleKey(role)] : [];
    });
  }, [holdShot, canAttack, scene, art, rescue]);
  const [refocus, turnToSpeaker] = useState(0);
  const [closeUp, setCloseUp] = useState<{
    key: string;
    since: number;
    silent: boolean;
    company?: string[];
    holdAt?: number;
  }>();
  useEffect(() => {
    if (!speakerKey) return;
    setCloseUp({
      key: speakerKey,
      since: performance.now(),
      silent,
      company,
      holdAt: rescue ? infoRef.current.getNow() : undefined,
    });
    const timer =
      talkingId || holdShot ? undefined : setTimeout(() => setCloseUp(undefined), 3500);
    return () => {
      clearTimeout(timer);
      setCloseUp(undefined);
    };
  }, [speakerKey, scene, holdShot, talkingId, refocus, silent, company, rescue]);

  // Only Lemu walks on the player's reply. Hold the final pose for as long
  // as the player wants to look around or approach from another direction.
  const lead = guided && isWorldCentric ? scene?.plan.lead : undefined;
  const guide = useMemo(() => {
    if (!scene || !lead) return;
    const actors = storySceneActors(scene.plan, 0, {}, sector);
    const lemu = actors[0];
    if (lemu)
      lemu.npcWalk = {
        tiles: departed ? lead : lead.slice(0, 1),
        startAt: departed?.at ?? scene.startAt,
        // A hex spans 3.46 m. A brisk walking pace keeps the planted walk clip.
        stepMs: 2100,
      };
    return actors;
  }, [scene, lead, departed, sector]);
  const stationary = useMemo(() => {
    const actors =
      scene?.plan.kind === "meeting" && !captain
        ? storySceneActors(scene.plan, 0, art ?? {}, sector, {
            ...(canAttack && foe ? { [foe]: "HOSTILE" as const } : {}),
            ...(speaker && (canTalk || walkMarker)
              ? { [speaker]: "FRIENDLY" as const }
              : {}),
          })
        : undefined;
    // At a staffed hall the resident delivers the line. Never add a second
    // instructor from the fallback meeting when the captain is already here.
    return officer?.actor ? [...(actors ?? []), officer.actor] : captain ? [] : actors;
  }, [
    scene,
    art,
    sector,
    canAttack,
    foe,
    speaker,
    canTalk,
    walkMarker,
    officer,
    captain,
  ]);
  const party = map?.sector === sector ? companions : undefined;
  const merged = useRef<{
    party: typeof party;
    sector: number;
    users: SectorUser[];
    key: string | SectorUser[];
    art: typeof art;
    result: SectorUser[];
  }>(undefined);
  const withCast = (users: SectorUser[]): SectorUser[] => {
    if (!scene && !stationary && !party?.length) {
      if (merged.current) {
        merged.current = undefined;
        infoRef.current.onCastChange();
      }
      return users;
    }
    const cast =
      guide ??
      stationary ??
      (scene &&
        storySceneActors(
          scene.plan,
          infoRef.current.getNow() - scene.startAt,
          art ?? {},
          sector,
          canAttack && foe ? { [foe]: "HOSTILE" } : {},
        )) ??
      [];
    const key =
      guide ??
      stationary ??
      (!scene
        ? "party"
        : `${scene?.key}:${scene?.startAt}:${cast
            .map(
              (actor) =>
                `${actor.userId}@${actor.npcWalk?.startAt}:${actor.npcInteractionType}`,
            )
            .join("|")}`);
    const previous = merged.current;
    const castChanged =
      previous?.key !== key ||
      previous.art !== art ||
      previous.party !== party ||
      previous.sector !== sector;
    if (!castChanged && previous.users === users) return previous.result;
    const result = [...users, ...cast];
    // Anchor only on cast changes. The renderer follows the live position between snapshots.
    const at = party?.length && infoRef.current.getPosition();
    if (at && party) {
      party.forEach((role, follow) => {
        if (!scene?.plan.cast.some((entry) => entry.role === role))
          result.push(
            ...storyFigure(role, sector, at, companionWalk(at, follow), art ?? {}),
          );
      });
    }
    // A snapshot can arrive before the first player position. Retry the party
    // on the next frame instead of caching an empty formation.
    if (party?.length && !at) return result;
    merged.current = { users, key, art, party, sector, result };
    if (castChanged) infoRef.current.onCastChange();
    return merged.current.result;
  };
  const withCastRef = useRef(withCast);
  useLayoutEffect(() => {
    withCastRef.current = withCast;
  });

  const speakerAiId = speaker && CAST_AI_IDS[speaker];
  const portrait = speakerAiId ? art?.[speakerAiId]?.avatar : IMG_URL_ASSISTANT;
  const marker: MapAnchor | null = scene
    ? { kind: "tile", ...scene.plan.marker, sector: info.sector }
    : null;
  const follow = departed && lead ? lead.at(-1) : undefined;
  // Reporting for duty starts on arrival in the village, without a dialogue to dismiss.
  const hall =
    guided && isWorldCentric && stepId === "exam-report" && !info.atReport
      ? report?.marker
      : undefined;
  const destination = follow ?? walkMarker ?? hall;
  const target =
    guided && canAttack && foe && !fight.isPending
      ? actorAnchor(foe)
      : scene?.plan.kind === "greeting"
        ? marker
        : null;
  return {
    withCast: (users: SectorUser[]) => withCastRef.current(users),
    // The chase is the bridge between two conversations. Avoid briefly
    // restoring the menus and a prompt to attack a double that hasn't arrived.
    showingChase:
      !!isWorldCentric &&
      guided &&
      scene?.plan.kind === "ambush" &&
      !scene.missedChase &&
      !spoken.includes("challenge"),
    framingWelcome,
    exchange: framingWelcome ? undefined : exchange,
    crossing: scene?.plan.crossing,
    follow,
    guideArrivesAt:
      departed && lead && guide?.[0]?.npcWalk
        ? departed.at + (lead.length - 1) * guide[0].npcWalk.stepMs
        : undefined,
    waypoint: lead
      ? actorAnchor("lemu")
      : destination
        ? { kind: "tile" as const, sector, ...destination }
        : art?.[CAST_AI_IDS.pup]
          ? { kind: "actor" as const, key: storyRoleKey("pup"), height: 0.65 }
          : marker,
    walking: hall
      ? "Report to the Mission Hall"
      : guided && isWorldCentric && departed && !dismissed
        ? lead
          ? "Follow Lemu"
          : walkMarker
            ? "Step onto the exam marker"
            : "Reach the pup"
        : undefined,
    // A walking instruction heard in the close-up would cover the waypoint.
    lines:
      isWorldCentric &&
      guided &&
      (scene?.plan.kind === "greeting" || walkMarker || mapScene?.offers === "continue")
        ? []
        : lines,
    closeUp:
      speakerKey && speakerKey === closeUp?.key
        ? framingWelcome
          ? { ...closeUp, startInCloseUp: true, onFramed: () => setWelcomeReady(true) }
          : closeUp
        : undefined,
    onStoryTap: ((placementId) => {
      if (report && officer && placementId === storyPlacementId(officer.role)) {
        if (!captain) return { walkTo: report.marker };
        // Talking can restore the close-up, but never spends the reward.
        turnToSpeaker((n) => n + 1);
        return {};
      }
      if (!scene) return null;
      if (walkMarker && placementId === storyPlacementId("proctor"))
        return { walkTo: walkMarker };
      const actor = merged.current?.result.find(
        (user) => user.npcPlacementId === placementId,
      );
      if (!actor) return null;
      if (
        scene.plan.kind === "ridge" &&
        (placementId === storyPlacementId("pup") ||
          placementId === storyPlacementId("courier"))
      )
        return { walkTo: scene.plan.marker };
      if (canTalk && speaker && placementId === storyPlacementId(speaker)) {
        // A touch ends with a click where it was, which must not reach the dialog.
        clearTimeout(delayedTalk.current);
        delayedTalk.current = setTimeout(talk, TAP_SETTLE_MS);
        return {};
      }
      if (!canAttack || !foe || placementId !== storyPlacementId(foe)) return null;
      fight.start();
      return { attacked: actor };
    }) satisfies StorySceneTap,
    dialogId: canTalk ? offer?.dialog?.id : undefined,
    villageChooser:
      !guided &&
      canTalk &&
      isVillageChoice &&
      !choiceHidden &&
      offer?.dialog?.villageChoice
        ? {
            ...offer.dialog.villageChoice,
            isPending: offer.isPending,
            onHide: () => setChoiceHidden(true),
          }
        : undefined,
    conversation:
      !isVillageChoice &&
      canTalk &&
      offer?.dialog &&
      talkingId === offer.dialog.id &&
      speaker
        ? ({
            title: CAST_NAMES[speaker],
            dialog: offer.dialog,
            characters: portrait ? [portrait] : undefined,
            answers: offer.dialog.answers,
            isPending: offer.isPending,
            onClose: () => setTalkingId(undefined),
          } satisfies ComponentProps<typeof NpcDialogModal>)
        : null,
    isAttacking: !!fight?.isPending,
    // Keep the illustrated objective as a fallback if the pup could not load.
    ridge: scene?.plan.kind === "ridge" && art?.[CAST_AI_IDS.pup] ? marker : null,
    target,
    // Holding the camera also disables building doors. Unguided speech gets only the close-up.
    cameraFocus:
      (departed || hall) && destination
        ? { kind: "tile" as const, sector, ...destination }
        : guided && !dismissed && !walkMarker && !canPrepare
          ? isWorldCentric && scene?.plan.kind === "ambush"
            ? (target ?? marker)
            : (target ?? (departed ? marker : speaking))
          : undefined,
  };
};

/** Lemu stays with the student between the Academy and the field assignment. */
const INSTRUCTOR = ["lemu"] as const;

/** What the scene asks of the rendered map. */
type StoryScenery = Pick<
  Awaited<ReturnType<typeof createWorldTravelScene>>,
  "sceneryReady" | "isTileCovered" | "clearApproach"
>;

/** Long enough after a tap on the map for the click that follows a touch to have come. */
const TAP_SETTLE_MS = 100;

/** Longest the scene waits for scenery to stand its figures clear of. */
const SCENERY_WAIT_MS = 4000;

/**
 * What a tap on a figure does: nothing here (null, and the ground behind it takes the tap),
 * or it was taken, possibly by a fight or a walk to an objective.
 */
export type StorySceneTap = (
  placementId: string,
) => { attacked?: SectorUser; walkTo?: { x: number; y: number } } | null;

const actorAnchor = (role: StoryRole): MapAnchor => ({
  kind: "actor",
  key: storyRoleKey(role),
});

const lineId = (line: StoryLine) => line.id;

/** The words of a line: Lemu's are the lesson's own, which the dock shows without a map. */
const lineText = (id: Exclude<StoryLineId, "meeting">, step: TutorialStepConfig) =>
  id === "warning"
    ? step.sceneLead?.description
    : id === "greeting" || id === "challenge"
      ? step.description
      : STORY_LINES[id];

/** Long enough before now that a scene staged without motion has ended. */
const REDUCED_HEAD_START_MS = 60_000;

const prefersReducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
