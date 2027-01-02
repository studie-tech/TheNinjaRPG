import "../styles/mission-encounter.css";

import { useAtom, useSetAtom, useStore } from "jotai";
import { ChevronLeft, ChevronRight, MapPin, PawPrint, X } from "lucide-react";
import {
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/components/ui/use-toast";
import type { Quest } from "@/drizzle/schema";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useNavigationRouter } from "@/hooks/navigation";
import { useBattlePyramid } from "@/hooks/useBattlePyramid";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { useRandomMission } from "@/hooks/useRandomMission";
import { useResidentStories } from "@/hooks/useResidentStories";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { storyDockPulseAtom } from "@/hooks/useStoryGuidance";
import Link from "@/layout/Link";
import { WorldLoader } from "@/layout/Loader";
import { useCheckRewards } from "@/layout/Logbook";
import { ConversationPanel, revealConversation } from "@/layout/map/MapSpeech";
import { CompanionPostTask } from "@/layout/PetTasks";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { oddQHexDistance } from "@/libs/hexgrid";
import {
  dialogChoiceContentId,
  getActiveObjective,
  getObjectiveActionGuide,
  hasUnclaimedPredecessorReward,
} from "@/libs/objectives";
import { hasPendingQuestTimer } from "@/libs/quest";
import {
  encounterJourney,
  getVillageEncounter,
  pendingScenery,
} from "@/libs/quest/encounter";
import type { stageFieldVisit } from "@/libs/quest/fieldVisit";
import {
  isMissionDialogue,
  missionEncounterAtom,
  missionFocusAtom,
  missionPanelAtom,
  openPlacedConversationsAtom,
  type ResidentVisit,
  selectMapMissionAtom,
} from "@/libs/quest/missionEncounter";
import { residentGreeting } from "@/libs/quest/residentStory";
import {
  dialogueGuests,
  stagePendingProps,
  villageCast,
} from "@/libs/quest/villageCast";
import { dutyOfficer, officerPost } from "@/libs/quest/villageOfficer";
import {
  type StoryLandmark,
  type TravelActorsSnapshot,
  travelActorKey,
} from "@/libs/rendering/travelPlacements";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import type { SectorPoint, SectorUser } from "@/libs/sector-map/world-types";
import { storyActorKey, storyPlacementId } from "@/libs/storyActors";
import { missionRouteTargetId } from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import {
  ScreenDismissContext,
  type ScreenDismissGuard,
} from "@/screens/ScreenNavigationContext";
import { useActiveLayout } from "@/utils/LayoutContext";
import { parseHtml } from "@/utils/parse";
import { pushToCombat } from "@/utils/routing";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import {
  briefingAnchor,
  isFarmLesson,
  postResident,
  type VillageEncounter,
  type VillagePost,
} from "@/validators/encounter";
import type { ObjectiveTrackerType, QuestTrackerType } from "@/validators/objectives";
import { getTravelHref } from "@/validators/travel";

/** The map owns the cast. Opening the logbook or changing assignments never moves a resident. */
export function MissionEncounter(props: Props) {
  const { map, hall, covered, updateFrame, active, visitResident, field } = props;
  const [stage, setStage] = useAtom(missionEncounterAtom);
  const { quest, progress } = props;
  const staged = useMemo(
    () =>
      map && progress && quest
        ? stagePendingProps(map, pendingScenery(quest, progress, map.sector))
        : map,
    [map, progress, quest],
  );
  const meeting = field?.meeting;
  const companions = props.companions;
  const cast = useMemo(() => {
    if (!staged) return;
    const { actors, visitors, landmarks } = villageCast(staged, hall, covered);
    // Build the visit variants once. The render loop only looks up the current stop.
    const permanent = landmarks.filter((site) => !site.onVisit);
    if (meeting?.prop)
      permanent.push({
        key: `meeting:${meeting.npc.npcPlacementId}`,
        kind: meeting.prop,
        x: meeting.npc.longitude,
        y: meeting.npc.latitude,
        besideResident: true,
      });
    const visits = new Map<string, StoryLandmark[]>();
    for (const site of landmarks) {
      if (site.onVisit) visits.set(site.onVisit, [...permanent, site]);
    }
    // Presence events can replace individual users in place without replacing the array.
    let lastRevision = -1;
    let last: SectorUser[] | undefined;
    let lastStops: string[] | undefined;
    let lastGuests: SectorUser[] | undefined;
    let merged = { users: [] as SectorUser[], residents: actors };
    return {
      landmarksFor: (visit?: string) => (visit && visits.get(visit)) || permanent,
      withCast: (
        users: SectorUser[],
        revision: number,
        stops?: string[],
        guests: SectorUser[] | undefined = companions,
      ) => {
        if (
          last !== users ||
          lastRevision !== revision ||
          lastStops !== stops ||
          lastGuests !== guests
        ) {
          // Presence updates must not invalidate a walking route around stationary residents.
          let residents = merged.residents;
          if (lastStops !== stops) {
            residents =
              stops?.length && visitors.size
                ? [...actors, ...stops.flatMap((key) => visitors.get(key) ?? [])]
                : actors;
          }
          lastStops = stops;
          lastGuests = guests;
          lastRevision = revision;
          last = users;
          merged = { users: [...users, ...residents, ...(guests ?? [])], residents };
        }
        return merged;
      },
    };
  }, [staged, hall, covered, meeting, companions]);
  useLayoutEffect(() => {
    if (!cast) return;
    const greet = (id: string) => {
      const post = map?.anchors.find(
        (a) =>
          storyPlacementId(`post:${a.key}`) === id && postResident(a.post, map.anchors),
      );
      if (!post) return false;
      if (field?.post === post.key) {
        setStage({ post: field.post, selection: field.selection });
        return true;
      }
      if (visitResident?.(post.key)) return true;
      setStage({ post: post.key });
      return true;
    };
    updateFrame({ cast, greet });
    return () => updateFrame({ cast: undefined, greet: undefined });
  }, [cast, map, setStage, updateFrame, visitResident, field]);
  if (!active || !cast) return null;
  if (stage && typeof stage === "object") {
    // A selected letter needs the live roster before a missing speaker can mean
    // the visit is over. A failed read leaves the written reply in the Logbook.
    if (
      props.fieldPending &&
      stage.selection?.letter &&
      stage.post.startsWith("field:")
    )
      return <ConversationLoader />;
    return <ResidentConversation {...props} visit={stage} />;
  }
  return <MissionDialogue key={quest?.id} {...props} />;
}

/** Offer a tower contact at the exact post. An active reader still takes priority. */
export function NearbyMissionPost({
  reader,
  findReader,
  posts,
  greet,
  sector,
  walk,
  moving,
}: Pick<Props, "sector" | "walk" | "moving"> & {
  reader?: NormalizedSectorMap["anchors"][number];
  findReader?: () => void;
  posts: NormalizedSectorMap["anchors"];
  greet: (placement: string) => void;
}) {
  const { data: user } = useRequiredUserDataSelector((u) => ({
    x: u.longitude,
    y: u.latitude,
    sector: u.sector,
    occupation: u.occupation,
    away: u.petTask?.questId,
    tutorial: isTutorialActive(u),
  }));
  if (!user || user.sector !== sector) return null;
  const distance = (point: { x: number; y: number }) =>
    oddQHexDistance(user.x, user.y, point.x, point.y);
  // A wandering speaker may have crossed the sector since the player reached the trail.
  const nearbyReader =
    reader && (findReader || distance(reader) <= 3) ? reader : undefined;
  const nearest =
    nearbyReader ??
    posts
      .filter((point) => {
        const { post } = point;
        if (post?.pyramid && !user.tutorial && distance(point) === 0) return true;
        const task = post?.companion;
        if (!task || !post.resident) return false;
        return user.away
          ? user.away === task.questId
          : user.occupation === (task.questType === "hunting" ? "HUNTER" : "GATHERING");
      })
      .sort((a, b) => distance(a) - distance(b))[0];
  if (!nearest || (!nearbyReader && distance(nearest) > 3)) return null;
  const here = !findReader && distance(nearest) === 0;
  return (
    <button
      type="button"
      className="world-glass bg-background pointer-events-auto flex min-h-11 max-w-full items-center gap-2 rounded-full px-3 text-white shadow any-pointer-coarse:min-h-[44px]"
      onClick={() => {
        if (moving()) return;
        if (nearbyReader && findReader) findReader();
        else if (here) greet(storyPlacementId(`post:${nearest.key}`));
        else walk({ x: nearest.x, y: nearest.y });
      }}
    >
      {nearbyReader || nearest.post?.pyramid ? (
        <MapPin className="size-4 shrink-0" aria-hidden />
      ) : (
        <PawPrint className="size-4 shrink-0" aria-hidden />
      )}
      <span className="min-w-0 leading-tight text-balance wrap-anywhere">
        {here ? "Talk to" : "Find"} {nearest.post?.resident?.name}
      </span>
    </button>
  );
}

/** Only a resident conversation reads optional topics. Keep them out of the movement loop. */
function ResidentConversation({ visit, ...props }: Props & { visit: ResidentVisit }) {
  const anchor = props.map?.anchors.find((a) => a.key === visit.post);
  const resident = anchor?.post?.resident;
  const { data: atTowerPost, canReadAccount } = useRequiredUserDataSelector(
    (u) =>
      !!anchor?.post?.pyramid &&
      u.status === "AWAKE" &&
      u.sector === props.sector &&
      u.longitude === anchor.x &&
      u.latitude === anchor.y &&
      !isTutorialActive(u),
  );
  const setStage = useSetAtom(missionEncounterAtom);
  const pulseDock = useSetAtom(storyDockPulseAtom);
  const greeting = useResidentStories(
    visit,
    props.sector,
    props.map?.sector === props.sector && !!resident && !resident.onVisit,
    props.field,
  );
  // The next page stays at this post only while the same attempt has an answer here.
  const finished = visit.selection?.letter && !greeting.story?.letter;
  const { openQuest } = props;
  const { update } = greeting;
  useEffect(() => {
    if (!finished) return;
    setStage((current) => (current === visit ? null : current));
    pulseDock((count) => count + 1);
    if (!update || !openQuest) return;
    const id = `field-update:${update.questId}`;
    toast({
      id,
      title: update.title,
      description: parseHtml(update.message),
      duration: 15000,
      action: (
        <ToastAction
          altText={update.label}
          onClick={() => {
            toast.dismiss(id);
            openQuest(update.questId);
          }}
        />
      ),
    });
  }, [finished, visit, setStage, pulseDock, update, openQuest]);
  if (finished) return null;
  if (visit.walking)
    return (
      <ResidentWalk
        {...props}
        visit={visit}
        anchor={anchor}
        story={greeting.story}
        pending={greeting.pending}
      />
    );
  const contact = anchor?.post?.pyramid;
  if (
    contact &&
    atTowerPost &&
    canReadAccount &&
    props.map?.sector === props.sector &&
    resident &&
    !resident.onVisit
  )
    return <TowerConversation {...props} contact={contact} greeting={greeting} />;
  return <MissionDialogue {...props} greeting={greeting} />;
}

/** A walk can lead to a resident’s greeting or a selected ending from the logbook. */
function ResidentWalk({
  sector,
  moving,
  lookAt,
  updateFrame,
  visit,
  anchor,
  story,
  pending,
}: Props & {
  visit: ResidentVisit;
  anchor?: NormalizedSectorMap["anchors"][number];
  story: ReturnType<typeof useResidentStories>["story"];
  pending: boolean;
}) {
  const setStage = useSetAtom(missionEncounterAtom);
  const { data: user } = useRequiredUserDataSelector((u) => ({
    sector: u.sector,
    x: u.longitude,
    y: u.latitude,
  }));
  const here = user?.sector === sector && user.x === anchor?.x && user.y === anchor?.y;
  const party =
    story && "supportingCast" in story.dialogue
      ? story.dialogue.supportingCast
      : undefined;
  const label = visit.selection ? story?.label : anchor?.post?.resident?.name;
  const active = !!label && !!anchor && user?.sector === sector;
  useLayoutEffect(() => {
    if (!active || !anchor || !user) return;
    updateFrame({
      dialogue: {
        trail: { sector, longitude: anchor.x, latitude: anchor.y },
        guests: dialogueGuests(
          sector,
          storyActorKey(`post:${visit.post}`),
          user,
          party,
          true,
        ),
        tap: (id) => {
          if (id !== storyPlacementId(`post:${visit.post}`)) return false;
          lookAt?.();
          return true;
        },
      },
    });
    return () => updateFrame({ dialogue: undefined });
  }, [active, anchor, sector, visit.post, party, updateFrame]);
  useEffect(() => {
    if (!active && pending) return;
    if (!active || here) {
      const id = setInterval(() => {
        if (moving()) return;
        clearInterval(id);
        setStage((stage) =>
          stage === visit ? (active ? { ...visit, walking: undefined } : null) : stage,
        );
      }, 100);
      return () => clearInterval(id);
    }
  }, [active, pending, here, moving, setStage, visit]);
  if (!active || here) return null;
  return (
    <div data-map-hud="" className={promptClass}>
      <button
        type="button"
        className="flex min-h-11 items-center gap-2"
        onClick={() => lookAt?.()}
      >
        <MapPin size={15} aria-hidden /> {label}
      </button>
      <button
        type="button"
        aria-label="Leave walk"
        className="min-h-11 min-w-11"
        onClick={() => setStage(null)}
      >
        <X size={15} className="mx-auto" />
      </button>
    </div>
  );
}

const promptClass =
  "mission-prompt absolute bottom-[calc(var(--sector-bottom-nav-space,0px)+1rem)] left-1/2 z-20 flex min-h-[44px] w-max max-w-[90%] -translate-x-1/2 scroll-mb-4 items-center gap-2 rounded-full border border-amber-200/50 bg-slate-950/90 px-4 py-2 font-semibold text-amber-100 shadow-lg hover:bg-slate-800";

/** Entry stays optional. The arena owns confirmations for team, isolated and paid climbs. */
function TowerConversation({
  contact,
  greeting,
  ...props
}: Props & {
  contact: NonNullable<VillagePost["pyramid"]>;
  greeting: ReturnType<typeof useResidentStories>;
}) {
  const { userData, towers, activeQuest, startQuest, startError, isPending, listing } =
    useBattlePyramid();
  const store = useStore();
  const { questId } = contact;
  const tower = towers?.find((row) => row.id === questId);
  const active = activeQuest?.questId === questId ? activeQuest : undefined;
  const receipt = userData?.completedQuests?.find(
    (row) =>
      row.questId === questId && (!row.questType || row.questType === "battlepyramid"),
  );
  const returned =
    !!receipt?.completed ||
    !!receipt?.previousCompletes ||
    !!active?.previousCompletes ||
    !!tower?.previousCompletes;
  const { visit } = greeting;
  const topics = returned ? (["ending", "briefing"] as const) : (["briefing"] as const);
  const stories =
    tower || active || returned
      ? topics.map((part) => {
          const { label, line, prompt, answer } = contact[part];
          return {
            post: visit.post,
            name: tower?.name ?? active?.quest.name ?? "Battle Pyramid",
            label,
            selection: { questId, attempt: part },
            dialogue: { label, line, questions: [{ prompt, answer }] },
            letter: undefined,
            topics: [],
          };
        })
      : [];
  const selected = stories.find(
    (story) =>
      story.selection.questId === visit.selection?.questId &&
      story.selection.attempt === visit.selection?.attempt,
  );
  const finishVisit = (next: ResidentVisit | null) => {
    if (store.get(missionEncounterAtom) !== visit) return false;
    store.set(missionEncounterAtom, next);
    return true;
  };
  const leave = () => finishVisit(null);
  // Sector hosts the quest card, so a temporary map keeps the greeting behind it.
  const resume = () => {
    const next = store.get(missionPanelAtom) ? { post: visit.post } : null;
    if (finishVisit(next)) props.openQuest?.(questId);
  };
  const freeEntry =
    tower &&
    !activeQuest &&
    !tower.teamEnabled &&
    !tower.entryRequirements.length &&
    !tower.content.isolated;
  const action = selected?.selection.attempt === "briefing" && (
    <>
      {startError && <p role="alert">{startError.message}</p>}
      {tower?.climb?.petXP && (
        <p>
          Only a battle-ready active companion earns pet XP.{" "}
          {!activeQuest?.isolated && (
            <Link className="underline" href="/profile?tab=pet" onNavigate={leave}>
              Check companion
            </Link>
          )}
        </p>
      )}
      {props.openQuest && (active || freeEntry) ? (
        <button
          type="button"
          className="mission-choice"
          onClick={() => {
            if (props.moving()) return;
            if (active) return resume();
            startQuest(
              { questId, userSector: props.sector, supportsAnnouncements: true },
              {
                onSuccess: (result) => {
                  if (result.success) resume();
                },
              },
            );
          }}
        >
          <ChevronRight size={16} /> {active ? "Resume climb" : "Climb tower"}
        </button>
      ) : (
        tower &&
        (userData?.isOutlaw || userData?.village?.sector === props.sector ? (
          <Link
            className="mission-choice"
            href="/battlearena#Battle%20Pyramid"
            onNavigate={leave}
          >
            <ChevronRight size={16} /> Battle Pyramid
          </Link>
        ) : (
          <p>Visit Battle Pyramid in your village to enter this tower.</p>
        ))
      )}
    </>
  );
  return (
    <MissionDialogue
      {...props}
      towerAction={action}
      towerPending={isPending}
      greeting={{
        ...greeting,
        stories: [...greeting.stories, ...stories],
        story: greeting.story ?? selected,
        pending: greeting.pending || listing.isLoading,
        retry:
          greeting.retry ??
          (listing.isError
            ? () => {
                void listing.refetch();
              }
            : undefined),
      }}
    />
  );
}

/** Topics and answers only navigate the conversation. Only the quest card pays a reward. */
function ResidentTopics({
  greeting,
  disabled,
}: {
  greeting: ReturnType<typeof useResidentStories>;
  disabled: boolean;
}) {
  const setStage = useSetAtom(missionEncounterAtom);
  const { visit, stories, story, topic, pending, retry } = greeting;
  const sharedLetters = stories.filter((s) => s.letter).length > 1;
  const choices: { label: string; next: ResidentVisit }[] = story
    ? story.topics.map((t) => ({
        label: t.label,
        next: { ...visit, topic: t.objectiveId },
      }))
    : stories.map((s) => ({
        label: sharedLetters && s.letter ? `${s.label} · ${s.name}` : s.label,
        next: { post: visit.post, selection: s.selection },
      }));
  return (
    <>
      {!topic &&
        choices.map(({ label, next }) => (
          <button
            key={next.topic ?? `${next.selection?.questId}:${next.selection?.attempt}`}
            type="button"
            className="mission-choice min-w-0 wrap-anywhere"
            disabled={disabled}
            onClick={() => setStage(next)}
          >
            <ChevronRight size={16} />
            {label}
          </button>
        ))}
      {visit.selection && (
        <button
          type="button"
          className="mission-choice"
          disabled={disabled}
          onClick={() =>
            setStage({
              post: visit.post,
              selection: topic ? visit.selection : undefined,
            })
          }
        >
          <ChevronLeft size={16} />
          {topic ? "Back" : "Back to greeting"}
        </button>
      )}
      {pending && <p role="status">Checking for stories…</p>}
      {retry && (
        <button type="button" className="mission-choice" onClick={retry}>
          Couldn’t load stories. Retry
        </button>
      )}
    </>
  );
}

/** Only an active conversation or assignment subscribes to movement and quest mutations. */
function MissionDialogue({
  sector,
  hall,
  quest,
  progress,
  map,
  updateFrame,
  walk,
  lookAt,
  moving,
  greeting,
  field: linkedField,
  towerAction,
  towerPending = false,
}: Props & {
  towerAction?: ReactNode;
  towerPending?: boolean;
  greeting?: ReturnType<typeof useResidentStories>;
}) {
  const [stage, setStage] = useAtom(missionEncounterAtom);
  const focus = useSetAtom(missionFocusAtom);
  const selectMission = useSetAtom(selectMapMissionAtom);
  const store = useStore();
  const world = useActiveLayout() === "sector";
  const router = useNavigationRouter();
  const post =
    greeting && !greeting.visit.selection && map?.sector === sector
      ? map.anchors.find((a) => a.key === greeting.visit.post)?.post
      : undefined;
  const commission = post?.companion;
  const {
    data: user,
    canReadAccount,
    prepareUserUpdate,
    refreshUser,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    level: u.level,
    isOutlaw: u.isOutlaw,
    tutorialOn: u.tutorialOn,
    tutorialStep: u.tutorialStep,
    villageId: u.villageId,
    sector: u.sector,
    longitude: u.longitude,
    latitude: u.latitude,
    canApproachTower:
      !!post?.pyramid &&
      !isTutorialActive(u) &&
      u.status === "AWAKE" &&
      !hasPendingQuestTimer(u.questData),
    expedition:
      commission &&
      (u.petTask?.questId === commission.questId
        ? "away"
        : u.completedQuests?.some(
              (q) => q.questId === commission.questId && q.completed,
            )
          ? "returned"
          : undefined),
    greeting:
      map?.sector === sector &&
      ((stage === "offer" && !quest) || (greeting && !greeting.visit.selection))
        ? residentGreeting(
            u,
            sector,
            stage === "offer"
              ? officerPost(map?.anchors ?? [])
              : map?.anchors.find((a) => a.key === greeting?.visit.post),
          )
        : undefined,
  }));
  const scene = user && quest && getVillageEncounter(quest, user);
  const route = scene && quest && encounterJourney(quest, progress);
  const step = route?.step;
  const farm = !!scene && !!quest && isFarmLesson(quest);
  const field =
    farm && !route && progress ? getActiveObjective(quest, progress) : undefined;
  const farmGuide = field && getObjectiveActionGuide(field);
  const supplies =
    farm &&
    !route?.returning &&
    !!step &&
    !!progress &&
    hasUnclaimedPredecessorReward(quest, progress, step.objectiveId);
  const target = route?.destination;
  const destination = tileInSector(target, sector);
  const onFoot = world && route?.onFoot;
  const trip =
    (onFoot || route?.hasFieldBattles) &&
    target?.sector !== undefined &&
    target.sector !== sector
      ? target
      : undefined;
  // A stale map or a saved ordinary tile cannot stand in for a live field post.
  const missingPost =
    (route?.isFieldBattle || route?.isLesson || (farm && !!route)) &&
    (!target?.locationChecked ||
      target.checkedPost !== step?.anchor ||
      (target.sector === sector &&
        !map?.anchors.some(
          (a) =>
            a.key === step?.anchor &&
            a.x === target.longitude &&
            a.y === target.latitude &&
            postResident(a.post, map.anchors),
        )));
  const arrived =
    !missingPost &&
    !!destination &&
    user?.longitude === destination.x &&
    user.latitude === destination.y &&
    user.sector === sector;
  const [questionIndex, ask] = useState<number>();
  const [error, setError] = useState("");
  const [timer, setTimer] = useState<string>();
  const [previous, setPrevious] = useState<VillageEncounter["steps"][number]>();
  const draw = useRandomMission();
  const { checkRewards, isCheckingRewards } = useCheckRewards();
  const { prepareCombatEntry, loadBattle } = useCombatEntry();
  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
  const choice = useSingleFlight<number>();
  const objectiveAt = (id: string) =>
    quest?.content.objectives.find((o) => o.id === id);
  const prepareInteraction = (input: RouterInputs["quests"]["interactAtPost"]) => {
    const task = objectiveAt(input.objectiveId)?.task;
    if (task === "defeat_opponents" || task === "start_battle") prepareCombatEntry();
    return { revision: prepareUserUpdate(), inventory: prepareInventoryUpdate() };
  };
  // A lost response can hide passive crafting and training on any post action.
  const reconcileInteraction = async (
    input: RouterInputs["quests"]["interactAtPost"],
    snapshot?: ReturnType<typeof prepareInteraction>,
    result?: RouterOutputs["quests"]["interactAtPost"],
  ) => {
    const finish = input.action === "finish";
    const changed =
      !result || ("requiresUserRefresh" in result && result.requiresUserRefresh);
    const itemsChanged = !result || ("itemsChanged" in result && result.itemsChanged);
    await Promise.all([
      (finish || changed) && updateUser(undefined, { revision: snapshot?.revision }),
      snapshot &&
        (itemsChanged ||
          (finish && objectiveAt(input.objectiveId)?.task === "collect_item")) &&
        updateInventory(undefined, snapshot.inventory),
    ]);
  };
  const interaction = api.quests.interactAtPost.useMutation({
    onMutate: prepareInteraction,
    onSuccess: async (result, input, snapshot) => {
      if (!result.success) {
        setError(result.message);
        setTimer(undefined);
        await reconcileInteraction(input, snapshot, result);
        return;
      }
      showActionReadinessToast(result);
      // Post pickups and passive grants may create stacks the client has never seen.
      if (result.itemsChanged) void updateInventory(undefined, snapshot.inventory);
      const { revision } = snapshot;
      if ("battleId" in result) {
        loadBattle(result.battleId, result.battle);
        setStage(null);
        if (result.requiresUserRefresh) await refreshUser();
        else await updateUser(result, { revision });
        pushToCombat(router, result.battleId);
        return;
      }
      if (input.action === "finish") setPrevious(step);
      // A confirmed read can resume timed work even when hydration withheld a patch.
      const needsRefresh =
        !result.userPatch || result.userRecovery?.requiresUserRefresh;
      const applied = needsRefresh
        ? await refreshUser()
        : await updateUser(result, { revision });
      setTimer(applied && input.action === "start" ? result.start : undefined);
      if (!applied) {
        if (!needsRefresh && result.userRecovery)
          await updateUser(undefined, { revision });
        setError("Your quest changed. Check your current objective.");
        return;
      }
      if (
        input.action === "finish" &&
        store.get(missionFocusAtom)?.questId === input.questId &&
        store.get(missionEncounterAtom) === "interact"
      ) {
        const next = input.nextObjectiveId && objectiveAt(input.nextObjectiveId);
        setStage(
          step?.followUp || (farm && next && getObjectiveActionGuide(next))
            ? "followUp"
            : "walking",
        );
      }
    },
    onError: async (_error, input, snapshot) => {
      setTimer(undefined);
      setError(
        "Could not confirm the action. Check the current objective before retrying.",
      );
      await reconcileInteraction(input, snapshot);
    },
    onSettled: () => choice.release(),
  });
  const { mutate } = interaction;
  const talking = isMissionDialogue(stage);
  const offer = stage === "offer";
  const reward = stage === "reward";
  const briefing = stage === "briefing";
  const working = stage === "interact";
  const objective = working && step ? objectiveAt(step.objectiveId) : undefined;
  const letter = greeting?.story?.letter;
  const replies =
    letter?.nextObjectiveId ??
    (!supplies && objective?.task === "dialog" ? objective.nextObjectiveId : undefined);
  const inspecting =
    questionIndex !== undefined &&
    ((working && !!step?.questions[questionIndex]?.showDetail) ||
      (!!commission && !!post?.prop && !post.propOnVisit));
  // Return from a question before showing replies that commit the player's choice.
  const reading = inspecting || (!!replies && questionIndex !== undefined);
  const replyMenu = replies && !reading ? (letter?.id ?? step?.objectiveId) : undefined;
  const idle = !!greeting;
  const returning = route?.returning;
  // A traveler can reach the commissioning village without reopening its board.
  const inVillage = route?.villageSector === sector;
  const speaker = inVillage ? briefingAnchor(scene, user?.villageId) : undefined;
  const contact = !stage && !route?.underway ? speaker : undefined;
  // An explicit commissioning resident takes precedence over the local officer.
  const officer = offer || (briefing && inVillage && !speaker);
  const targetKey =
    briefing || contact
      ? speaker
      : idle
        ? greeting.visit.post
        : stage === "followUp"
          ? previous?.anchor
          : step?.anchor;
  const anchors = map?.anchors ?? [];
  const anchor = officer
    ? officerPost(anchors)
    : anchors.find((a) => a.key === targetKey);
  const resident =
    postResident(anchor?.post, anchors) ?? (officer ? dutyOfficer : undefined);
  const linked =
    greeting && linkedField?.post === greeting.visit.post ? linkedField : undefined;
  const npc = linked?.meeting?.npc;
  const spoken = !!npc || !!linked?.reader;
  const role =
    anchor?.post && (resident || anchor.post.prop)
      ? `post:${anchor.key}`
      : officer
        ? "officer"
        : undefined;
  const speakerKey = npc ? travelActorKey(npc) : role && storyActorKey(role);
  const busy =
    towerPending ||
    draw.isPending ||
    interaction.isPending ||
    choice.isPending ||
    isCheckingRewards;
  const canDismiss = !busy && !timer;
  const dismissGuard = useContext(ScreenDismissContext);
  // A temporary map hosts the dialog outside this panel. Dismissing it stops the finish timer.
  useLayoutEffect(() => {
    if (!dismissGuard || !talking) return;
    const dismiss: ScreenDismissGuard = (leave) => {
      if (canDismiss) leave();
    };
    dismissGuard.current = dismiss;
    return () => {
      if (dismissGuard.current === dismiss) dismissGuard.current = null;
    };
  }, [dismissGuard, talking, canDismiss]);
  const [ready, setReady] = useState(false);
  const [framed, setFramed] = useState<string>();
  // Detail shots frame the work itself, so there may be no resident to report readiness.
  const showDetail =
    inspecting ||
    (stage === "followUp" &&
      scene?.steps.some((s) => s.anchor === previous?.anchor && !!s.pendingProp));
  const pending =
    talking && (npc || resident) && !showDetail && speakerKey !== framed
      ? speakerKey
      : undefined;
  function go() {
    if (missingPost) {
      setError(postUnavailable);
      return;
    }
    if (onFoot && (trip || destination)) {
      if (stage === "walking") lookAt?.();
      else selectMission(quest?.id, "walking");
      return;
    }
    if (trip) {
      selectMission(quest?.id);
      void router.push(getTravelHref(trip));
      return;
    }
    if (!destination) {
      setError("Return to the assignment’s village to continue.");
      return;
    }
    selectMission(quest?.id, "walking");
    if (!arrived) walk(destination);
  }
  useEffect(() => {
    if (!timer || !quest || !step?.seconds || !working || !arrived) return;
    const id = setTimeout(
      () =>
        mutate({
          questId: quest.id,
          objectiveId: step.objectiveId,
          action: "finish",
          start: timer,
        }),
      step.seconds * 1000,
    );
    return () => clearTimeout(id);
  }, [timer, quest?.id, step?.objectiveId, step?.seconds, working, arrived, mutate]);

  // Wait for the visible walk as well as the server position before cutting to the speaker.
  useEffect(() => {
    if (stage !== "walking" || !arrived || !step || busy) return;
    const id = setInterval(() => {
      if (moving()) return;
      clearInterval(id);
      setStage(returning ? "reward" : "interact");
    }, 100);
    return () => clearInterval(id);
  }, [stage, arrived, !!step, busy, returning, setStage, moving]);
  useEffect(() => {
    if (!stage || busy || idle) return;
    if (scene && quest)
      focus((current) =>
        current?.questId === quest.id ? current : { questId: quest.id },
      );
    if (offer && scene) setStage("briefing");
    else if (
      (!offer && !scene) ||
      (briefing && !inVillage) ||
      (farm && !route && !(stage === "followUp" && farmGuide))
    )
      setStage(null);
    else if (stage === "resume" && (destination || (onFoot && trip))) {
      // Keep a temporary map open without forcing World back to Sector on every tab change.
      if (missingPost) setStage("walking");
      else go();
    } else if ((working || reward) && (!arrived || reward !== returning))
      setStage("walking");
    else if (stage === "followUp" && !previous) setStage("walking");
  }, [
    focus,
    quest,
    stage,
    busy,
    idle,
    offer,
    briefing,
    inVillage,
    missingPost,
    !!scene,
    farm,
    !!route,
    farmGuide,
    onFoot,
    trip?.sector,
    destination?.x,
    destination?.y,
    working,
    reward,
    arrived,
    returning,
    previous,
    setStage,
  ]);
  useEffect(() => {
    // Another tab can advance to a new objective at this post without changing stage.
    ask(undefined);
    setError("");
    setTimer(undefined);
  }, [
    stage,
    quest?.id,
    step?.objectiveId,
    greeting?.story?.selection.attempt,
    greeting?.topic?.objectiveId,
    user?.expedition,
    letter?.id,
  ]);
  const dialogue = greeting
    ? (greeting.topic ??
      greeting.story?.dialogue ??
      (commission && user && !user.greeting
        ? {
            line:
              user.expedition === "away"
                ? commission.searching
                : user.expedition === "returned"
                  ? commission.returned
                  : resident?.greeting,
            questions: [{ prompt: commission.prompt, answer: commission.assignment }],
          }
        : undefined))
    : offer
      ? {
          line: resident?.greeting ?? dutyOfficer.greeting,
          questions: [
            {
              prompt: "How does it work?",
              answer: "One errand at a time. Take the next slip and see it through.",
            },
          ],
        }
      : briefing
        ? scene?.briefing
        : reward
          ? scene?.handIn
          : working
            ? supplies
              ? undefined
              : step
            : undefined;
  const supportingCast =
    stage === "followUp"
      ? previous?.supportingCast
      : dialogue && "supportingCast" in dialogue
        ? dialogue.supportingCast
        : undefined;
  // An escort belongs to the selected leg, including intermediate sectors.
  // Seed the formation once. The scene follows the player's actual foot position.
  const trail =
    onFoot && stage === "walking" && !missingPost && (destination || trip)
      ? target
      : undefined;
  const party = route?.supportingCast;
  const escort =
    stage === "followUp"
      ? previous?.escort
      : working || (trail && destination)
        ? route?.escort
        : undefined;
  const visitKey = step && storyActorKey(`post:${step.anchor}`);
  useLayoutEffect(() => {
    // A temporary resident can receive a hand-in after the work prop has gone.
    const stop =
      stage === "followUp"
        ? previous?.anchor
        : destination && !missingPost
          ? step?.anchor
          : undefined;
    const stops = stop ? [stop] : [];
    const parked =
      stage !== "followUp" && stop && route?.parkedCart && !anchor?.post?.propOnVisit
        ? route.parkedCart
        : undefined;
    if (parked) stops.push(parked);
    // A visitor who becomes the next speaker cannot also wait at the far post.
    // Mount the stationary figure and its prop only after the walking actor retires.
    if (trail && escort && destination) {
      const source = anchors.find((a) => a.key === escort.from)?.post;
      const visitor = postResident(source, anchors);
      if (visitor && visitor === resident) stops.length = 0;
    }
    // Keep distinct contacts visible together, but a traveling speaker can only be at one post.
    if (speaker && speaker !== stop && (briefing || !route?.underway)) {
      const source = (key: string) =>
        map?.anchors.find((a) => a.key === key)?.post?.visitorFrom ?? key;
      if (!stop || source(stop) !== source(speaker)) stops.push(speaker);
      else if (briefing) stops[0] = speaker;
    }
    const guests =
      trail && user && visitKey
        ? dialogueGuests(
            sector,
            visitKey,
            { x: user.longitude, y: user.latitude },
            party,
            true,
            escort,
            anchors,
            destination ?? undefined,
          )
        : talking && !showDetail && speakerKey && (resident || npc)
          ? dialogueGuests(
              sector,
              speakerKey,
              npc
                ? { x: npc.longitude, y: npc.latitude }
                : (anchor ?? { x: hall?.longitude ?? 0, y: hall?.latitude ?? 0 }),
              supportingCast,
              false,
              escort,
              anchors,
            )
          : undefined;
    const dialogue: MissionFrame["dialogue"] = {
      trail,
      guests,
      stops,
      visit:
        (returning && stage !== "followUp") || (trail && escort?.role === "cart")
          ? undefined
          : (parked ?? stops[0]),
      speaker:
        talking && speakerKey
          ? {
              key: speakerKey,
              since: performance.now(),
              silent: (!resident && !npc) || !!timer,
              company: guests?.map((guest) => travelActorKey(guest)),
              showDetail,
              onFramed: pending ? () => setFramed(pending) : undefined,
            }
          : undefined,
      tap: (id) => {
        if (contact && id === storyPlacementId(`post:${contact}`)) {
          selectMission(quest?.id, "briefing");
          return true;
        }
        if (
          !step ||
          !destination ||
          missingPost ||
          id !== storyPlacementId(`post:${step.anchor}`)
        )
          return false;
        go();
        return true;
      },
    };
    updateFrame({ dialogue });
    return () => updateFrame({ dialogue: undefined });
  }, [
    updateFrame,
    selectMission,
    quest?.id,
    speakerKey,
    supportingCast,
    party,
    escort,
    trail,
    visitKey,
    sector,
    anchor,
    hall?.longitude,
    hall?.latitude,
    npc,
    map,
    scene,
    pending,
    returning,
    previous,
    resident,
    contact,
    arrived,
    missingPost,
    step?.anchor,
    showDetail,
    speaker,
    route?.underway,
    route?.parkedCart,
    briefing,
    destination?.x,
    destination?.y,
    stage,
    timer,
  ]);
  useEffect(() => {
    // Keep the assignment accessible if the camera cannot frame the speaker.
    if (!pending) return;
    const frameTimeout = setTimeout(() => setFramed(pending), 2500);
    return () => clearTimeout(frameTimeout);
  }, [pending]);
  useEffect(() => {
    if (!talking) setFramed(undefined);
    // A second tap on Back must not choose a reply that just appeared in its place.
    setReady(false);
    if (!talking || pending) return;
    const id = setTimeout(() => setReady(true), 430);
    return () => clearTimeout(id);
  }, [speakerKey, talking, replyMenu, pending]);

  if (!user) return null;
  const leave = () => {
    setStage(null);
    if (world && offer) void router.push("/missionhall");
  };
  const approach = () => {
    if (!anchor) return;
    // A temporary map needs a live visit through arrival. Travel offers Talk to on the tile.
    if (store.get(missionPanelAtom)) setStage({ post: anchor.key, walking: true });
    else leave();
    walk(anchor);
  };
  const travelLabel = trip
    ? `${onFoot ? "Walk" : "Travel"} to sector ${trip.sector} · ${route?.label}`
    : route?.label;
  if (!talking) {
    if (!route || (!destination && !trip) || (stage === "walking" && arrived))
      return null;
    const canBrief = contact && resident;
    const disabled = missingPost && !canBrief;
    const prompt = trip || arrived ? travelLabel : `${quest?.name} · ${route.label}`;
    return (
      <button
        type="button"
        data-map-hud=""
        id={quest && !disabled ? missionRouteTargetId(quest.id) : undefined}
        title={trail ? "Look toward the objective" : undefined}
        disabled={disabled}
        ref={world || stage ? undefined : revealConversation}
        className={promptClass}
        onClick={canBrief ? () => selectMission(quest?.id, "briefing") : go}
      >
        <MapPin size={15} className="shrink-0" />
        {canBrief
          ? `${quest?.name} · Talk to ${resident.name}`
          : missingPost
            ? postUnavailable
            : prompt}
      </button>
    );
  }
  if (pending) return <ConversationLoader />;
  const other = offer && quest && !scene;
  const reply =
    questionIndex === undefined ? undefined : dialogue?.questions[questionIndex];
  const line = other
    ? quest.name
    : reply?.answer ||
      (canReadAccount && user.greeting) ||
      dialogue?.line ||
      (working &&
        supplies &&
        "Collect your planting supplies before opening the next fold.") ||
      (stage === "followUp" && field?.description) ||
      (idle
        ? (resident?.greeting ??
          "This resident is unavailable. Leave the conversation and check the map.")
        : previous?.followUp);
  const action = reading
    ? "Back"
    : offer
      ? "Draw a random errand"
      : reward
        ? route?.isLesson
          ? "Finish lesson"
          : "Collect reward"
        : idle
          ? "Farewell"
          : working && supplies
            ? "Collect supplies"
            : working && step
              ? step.action + (step.seconds ? ` · ${step.seconds}s` : "")
              : (travelLabel ?? "Continue");
  const primary = () => {
    setError("");
    if (reading) ask(undefined);
    else if (idle || other) leave();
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
    else if ((reward || (working && supplies)) && quest)
      checkRewards({ questId: quest.id });
    else if (working && step && quest) {
      mutate({
        questId: quest.id,
        objectiveId: step.objectiveId,
        action: timer ? "cancel" : step.seconds ? "start" : "finish",
        start: timer,
      });
      setTimer(undefined);
    } else go();
  };
  const chooseReply = (index: number) => {
    if (letter && greeting?.story) {
      const answer = letter.nextObjectiveId[index];
      if (!answer || !choice.claim(index)) return;
      setError("");
      checkRewards(
        {
          questId: greeting.story.selection.questId,
          nextObjectiveId: dialogChoiceContentId(answer.nextObjectiveId, letter.id),
        },
        {
          onSuccess: (result) => {
            if (!result.success) setError(result.message ?? "Please try again.");
          },
          onError: () =>
            setError("Could not confirm your answer. Check your field notes."),
          onSettled: () => choice.release(),
        },
      );
      return;
    }
    const nextObjectiveId = replies?.[index]?.nextObjectiveId;
    if (!quest || !step || !nextObjectiveId || !choice.claim(index)) return;
    setError("");
    mutate({
      questId: quest.id,
      objectiveId: step.objectiveId,
      action: "finish",
      nextObjectiveId,
    });
  };
  return (
    <ConversationPanel
      label="Village conversation"
      onClose={() => {
        if (canDismiss) leave();
      }}
      turn={JSON.stringify([step?.objectiveId, letter?.id, questionIndex, line])}
      title={
        <>
          {offer
            ? "Mission Hall"
            : idle
              ? (greeting.story?.name ?? (commission ? "Companions" : "Village"))
              : quest?.name}
          {resident?.role && ` · ${resident.role}`}
        </>
      }
      name={
        npc?.username ??
        resident?.name ??
        (stage === "followUp" ? previous?.label : step?.label)
      }
      line={
        spoken && letter?.description
          ? parseHtml(letter.description)
          : timer
            ? `${step?.action}…`
            : line
      }
      details={
        <>
          {!spoken && letter?.description && (
            <div
              data-reading-text
              className="mt-3 border-l-2 border-amber-300/70 bg-slate-950/85 p-3 font-serif text-[16px] leading-snug text-amber-50 sm:leading-relaxed"
            >
              {parseHtml(letter.description)}
            </div>
          )}
          {timer && (
            <div
              role="progressbar"
              aria-label={step?.action}
              className="mt-3 h-1 overflow-hidden rounded bg-white/25"
            >
              <div
                className="h-full origin-left bg-amber-200"
                style={{ animation: `mission-sweep ${step?.seconds}s linear both` }}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-rose-200">
              {error}
            </p>
          )}
        </>
      }
      replies={
        <>
          {greeting && !letter && resident && questionIndex === undefined && (
            <ResidentTopics greeting={greeting} disabled={busy || !ready} />
          )}
          {ready && !busy && towerAction}
          {user.canApproachTower &&
            !commission &&
            anchor &&
            user.sector === sector &&
            (user.longitude !== anchor.x || user.latitude !== anchor.y) && (
              <button
                type="button"
                className="mission-choice"
                disabled={busy || !ready}
                onClick={approach}
              >
                <MapPin size={16} /> Approach
              </button>
            )}
          {commission &&
            anchor &&
            !user.greeting &&
            (questionIndex !== undefined || user.expedition === "away") &&
            (user.longitude === anchor.x &&
            user.latitude === anchor.y &&
            user.sector === sector ? (
              <div className="bg-background text-foreground rounded-md p-3 text-sm">
                <CompanionPostTask assignment={commission} />
              </div>
            ) : (
              <button
                type="button"
                className="mission-choice"
                disabled={busy}
                onClick={approach}
              >
                <MapPin size={16} /> Approach
              </button>
            ))}
          {farmGuide && stage === "followUp" ? (
            <Link className="mission-choice" href={farmGuide.href} onNavigate={leave}>
              <ChevronRight size={16} /> {farmGuide.label}
            </Link>
          ) : replies && !reading ? (
            <fieldset
              className="flex min-w-0 flex-col gap-1"
              aria-label={letter ? "Your answer" : step?.action}
            >
              {replies.map(({ text, nextObjectiveId }, index) => (
                <button
                  key={`${index}-${text}`}
                  type="button"
                  className="mission-choice wrap-anywhere"
                  disabled={
                    busy || !ready || (!letter && (!arrived || !nextObjectiveId))
                  }
                  aria-busy={choice.pending === index}
                  onClick={() => chooseReply(index)}
                >
                  <ChevronRight size={16} className="shrink-0" />
                  {choice.pending === index ? "Please wait…" : text}
                </button>
              ))}
            </fieldset>
          ) : (
            <button
              type="button"
              className="mission-choice"
              id={offer && !quest ? "tutorial-missionhall-accept" : undefined}
              onClick={primary}
              disabled={busy || (!ready && !reading)}
            >
              {reading ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
              {busy
                ? "Please wait…"
                : timer
                  ? "Cancel action"
                  : other
                    ? "Review assignment"
                    : action}
            </button>
          )}
          {!timer &&
            !other &&
            !reading &&
            dialogue?.questions.map((q, index) => (
              <button
                key={q.prompt}
                type="button"
                className="mission-choice"
                disabled={busy}
                onClick={() => ask(questionIndex === index ? undefined : index)}
              >
                <ChevronRight size={16} />
                {questionIndex === index ? "Back" : q.prompt}
              </button>
            ))}
          {!timer && !other && (!idle || letter) && (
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
        </>
      }
    />
  );
}

/** A roaming speaker uses the same camera and reply layout as a resident, but never joins the village cast. */
export function PlacedConversation({
  turn,
  speaker,
  updateFrame,
  ...props
}: {
  turn: string;
  name: string;
  dialog: { description?: string | null };
  answers: { text: string; choose: () => void }[];
  isPending: boolean;
  onClose: () => void;
  speaker?: { key: string; at: number; questName: string };
  updateFrame: Props["updateFrame"];
}) {
  const countConversations = useSetAtom(openPlacedConversationsAtom);
  useLayoutEffect(() => {
    countConversations((count) => count + 1);
    return () => countConversations((count) => count - 1);
  }, [countConversations]);
  const [framed, setFramed] = useState(false);
  const [cameraExpired, setCameraExpired] = useState(false);
  const key = speaker?.key;
  const at = speaker?.at;
  useLayoutEffect(() => {
    if (!key || at === undefined || cameraExpired) return;
    updateFrame({
      npcSpeaker: {
        key,
        since: performance.now(),
        holdAt: at,
        silent: false,
        onFramed: framed ? undefined : () => setFramed(true),
      },
    });
    return () => updateFrame({ npcSpeaker: undefined });
  }, [key, at, updateFrame, framed, cameraExpired]);
  useEffect(() => {
    if (!key || framed || cameraExpired) return;
    // A missing model must leave the dialogue and all its answers available.
    const timeout = setTimeout(() => setCameraExpired(true), 2400);
    return () => clearTimeout(timeout);
  }, [key, framed, cameraExpired]);
  if (speaker && !framed && !cameraExpired) return <ConversationLoader />;
  return (
    <ConversationPanel
      key={turn}
      label="Conversation"
      onClose={() => {
        if (!props.isPending) props.onClose();
      }}
      title={speaker?.questName}
      name={props.name}
      line={parseHtml(props.dialog.description ?? "")}
      replies={
        <div id="tutorial-npc-answers" className="flex flex-col gap-2">
          {props.answers.map((answer, index) => (
            <button
              key={`${index}-${answer.text}`}
              type="button"
              className="mission-choice wrap-anywhere"
              disabled={props.isPending}
              onClick={answer.choose}
            >
              <ChevronRight size={16} /> {answer.text}
            </button>
          ))}
          <button
            type="button"
            className="mission-choice"
            disabled={props.isPending}
            onClick={props.onClose}
          >
            <X size={15} />
            Leave conversation
          </button>
        </div>
      }
    />
  );
}

function ConversationLoader() {
  return (
    <div
      data-map-hud=""
      data-mission-scene=""
      // A cached speaker can be ready on the next frame.
      className="animate-in fade-in-0 fill-mode-backwards absolute inset-0 z-30 flex items-center justify-center bg-slate-950/85 delay-200 motion-reduce:duration-0"
    >
      <WorldLoader />
    </div>
  );
}

const postUnavailable = "The post is unavailable. Reload the map and try again.";

/** Resolve an authored objective against its active sector, including coordinates at zero. */
function tileInSector(goal: ObjectiveTrackerType | undefined, sector: number) {
  return goal?.sector === sector &&
    goal.longitude !== undefined &&
    goal.latitude !== undefined
    ? { x: goal.longitude, y: goal.latitude }
    : null;
}

export type MissionFrame = {
  npcSpeaker?: TravelActorsSnapshot["speaker"];
  greet?: (id: string) => boolean;
  cast?: {
    landmarksFor: (visit?: string) => StoryLandmark[];
    withCast: (
      users: SectorUser[],
      revision: number,
      stops?: string[],
      guests?: SectorUser[],
    ) => { users: SectorUser[]; residents: SectorUser[] };
  };
  dialogue?: {
    trail?: Pick<ObjectiveTrackerType, "sector" | "longitude" | "latitude">;
    visit?: string;
    stops?: string[];
    guests?: SectorUser[];
    speaker?: TravelActorsSnapshot["speaker"];
    tap: (id: string) => boolean;
  };
};
type Props = {
  companions?: SectorUser[];
  active: boolean;
  quest?: Quest;
  field?: NonNullable<ReturnType<typeof stageFieldVisit>>["story"];
  fieldPending?: boolean;
  openQuest?: (questId: string) => void;
  visitResident?: (key: string) => boolean;
  progress?: QuestTrackerType;
  sector: number;
  map: NormalizedSectorMap | null | undefined;
  hall?: { longitude: number; latitude: number };
  updateFrame: (changes: MissionFrame) => void;
  covered: (point: SectorPoint) => boolean;
  walk: (point: SectorPoint) => void;
  lookAt?: () => void;
  moving: () => boolean;
};
