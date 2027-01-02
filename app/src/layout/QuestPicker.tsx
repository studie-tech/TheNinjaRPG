"use client";

import { CircleAlert, MapPin, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LOCAL_GREETING_QUEST_TYPES, type QuestType } from "@/drizzle/constants";
import { useTutorialStep } from "@/hooks/tutorial";
import { useQuestStartCacheUpdate } from "@/hooks/useQuestStartCacheUpdate";
import Accordion from "@/layout/Accordion";
import ContentBox from "@/layout/ContentBox";
import ItemWithEffects from "@/layout/ItemWithEffects";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { LogbookEntry } from "@/layout/Logbook";
import { PetTaskDispatch } from "@/layout/PetTasks";
import { QuestTeams } from "@/layout/QuestTeams";
import { QuestEntryStock, TakeQuestButton } from "@/layout/TakeQuestButton";
import { useVillageMeeting } from "@/layout/VillageMeeting";
import { isPetTaskContract } from "@/libs/pets/tasks";
import { encounterJourney, getVillageEncounter } from "@/libs/quest/encounter";
import {
  blockingQuestsMessage,
  questTypeConcurrentBlockMessage,
  starterQuestSlot,
} from "@/libs/quest/missionHall";
import { residentStory, residentVillage } from "@/libs/quest/residentStory";
import { nameQuestEntryStock } from "@/libs/questRun";
import { showMutationToast } from "@/libs/toast";
import { getTutorialHighlightedQuestId } from "@/libs/tutorial";
import { getContentRole } from "@/utils/permissions";
import { useRequiredUserData } from "@/utils/UserContext";
import { getTravelHref } from "@/validators/travel";

interface QuestPickerProps {
  questType: QuestType;
  title: string;
  subtitle?: string;
  topRightContent?: React.ReactNode;
  /** Leave undefined to include both finished and unfinished quests. */
  completed?: boolean;
  defaultBackHref?: string;
  introduction?: string;
  /** A board with a fixed home can be read anywhere. Only a new assignment needs a visit. */
  startAt?: { sector: number; name: string };
  unavailableText?: string;
  initialBreak?: boolean;
  activeQuestId?: string;
  setActiveQuestId?: React.Dispatch<React.SetStateAction<string>>;
  /** Keep only quests this accepts, e.g. the Academy's Leads or ANBU HQ without them. */
  filterQuest?: (quest: { id: string; huntingAdventure?: boolean }) => boolean;
  /** Quests listed first, in this order, such as the current story chapter. */
  pinnedQuestIds?: readonly string[];
  /** Render nothing when no quest is available instead of the unavailable text. */
  hideWhenEmpty?: boolean;
  /** Open the first quest when none is in progress; defaults to true. */
  autoOpenFirst?: boolean;
}

/** Start a selected quest and reconcile its profile, entry costs and discovery lists. */
const QuestPicker: React.FC<QuestPickerProps> = (props) => {
  // Utils
  const { prepareQuestStartUpdate, updateQuestStart } = useQuestStartCacheUpdate();

  // State
  const [startError, setStartError] = useState<{
    message: string;
    questId: string;
    /** True when another unfinished run of the same type is what blocks the start. */
    concurrent: boolean;
  } | null>(null);
  const [localActiveElement, setLocalActiveElement] = useState<string>("");
  const { data: userData, prepareUserUpdate, updateUser } = useRequiredUserData();
  const { openMeeting, openVisit, viewport, isMeetingOpen } = useVillageMeeting(
    props.title,
  );
  const [accepted, setAccepted] = useState<string>();

  // State management
  const activeElement = props.activeQuestId || localActiveElement;
  const setActiveElement = props.setActiveQuestId || setLocalActiveElement;

  // Query
  const { data: fetchedQuests } = api.quests.specificQuests.useQuery(
    {
      level: userData?.level ?? 0,
      questType: props.questType,
    },
    // Owned counts gate the button, and inventory changes elsewhere leave this list cached.
    { enabled: !!userData, refetchOnMount: "always" },
  );

  const { currentStep } = useTutorialStep();
  const tutorialQuestId = userData?.tutorialOn
    ? getTutorialHighlightedQuestId(currentStep)
    : undefined;
  const pinned = props.pinnedQuestIds ?? [];
  const pinRank = (id: string) =>
    pinned.includes(id) ? pinned.indexOf(id) : Number.MAX_SAFE_INTEGER;
  const quests = fetchedQuests
    ?.filter(
      (quest) =>
        (props.filterQuest?.(quest) ?? true) &&
        (props.completed === undefined ||
          quest.id === tutorialQuestId ||
          (quest.completed === 1) === props.completed),
    )
    .sort(
      (a, b) =>
        pinRank(a.id) - pinRank(b.id) ||
        Number(!!a.combatLesson && a.completed === 1) -
          Number(!!b.combatLesson && b.completed === 1),
    );

  const { data: itemNames } = api.item.getAllNames.useQuery(undefined, {
    enabled: quests?.some((quest) => quest.entryRequirements.length > 0) ?? false,
  });

  // Mutations
  const { mutate: startQuest, isPending } = api.quests.startQuest.useMutation({
    onMutate: () => {
      setStartError(null);
      return {
        userRevision: prepareUserUpdate(),
        quests: prepareQuestStartUpdate(),
      };
    },
    onSuccess: async (data, variables, context) => {
      // Failures are shown in the notice above the list, which stays put and can point
      // at the blocking run, so only successes get a toast. Announcements still go out.
      showMutationToast(data.success ? data : { ...data, message: "" }, {
        hideSuccess: true,
      });
      if (!data.success) {
        const quest = quests?.find((q) => q.id === variables.questId);
        setStartError({
          message: data.message,
          questId: variables.questId,
          // Only when the server refused for the concurrency slot, not e.g. for status
          concurrent:
            !!quest &&
            !!userData &&
            data.message === questTypeConcurrentBlockMessage(quest, userData),
        });
      }
      const profileApplied = await updateUser(data, {
        revision: context?.userRevision,
      });
      await updateQuestStart(data, context.quests, profileApplied);
      if (
        data.success &&
        !variables.replayLesson &&
        LOCAL_GREETING_QUEST_TYPES.includes(props.questType)
      )
        setAccepted(variables.questId);
    },
  });

  // Wait for the accepted attempt and its published village destination before framing the speaker.
  useEffect(() => {
    if (!accepted || !userData) return;
    const run = userData.userQuests.find((u) => u.questId === accepted && !u.endAt);
    const tracker = userData.questData?.find((t) => t.id === accepted);
    if (!run || !tracker) return;
    setAccepted(undefined);
    if (
      userData.status === "AWAKE" &&
      getVillageEncounter(run.quest, userData) &&
      encounterJourney(run.quest, tracker)?.villageSector === userData.sector
    )
      openMeeting(accepted, "briefing");
    else if (!isMeetingOpen) {
      const home = residentVillage(userData, run.quest);
      if (home?.sector !== userData.sector) return;
      const story = residentStory(home, run.quest, run, tracker);
      if (story && (story.letter || run.quest.questType === "anbu"))
        openVisit({ post: story.post, selection: story.selection });
    }
  }, [accepted, userData, openMeeting, openVisit, isMeetingOpen]);

  // Default active tab
  useEffect(() => {
    const tutorialQuest =
      typeof tutorialQuestId === "string"
        ? quests?.find((q) => q.id === tutorialQuestId)
        : undefined;
    if (tutorialQuest && activeElement !== tutorialQuest.name) {
      setActiveElement(tutorialQuest.name);
      return;
    }

    const activeQuest = activeElement && quests?.find((q) => q.name === activeElement);
    if (!activeQuest && quests) setActiveElement("");
    if (userData && !activeElement) {
      const currentQuest = userData.userQuests?.find(
        (uq) =>
          uq.quest.questType === props.questType &&
          !uq.endAt &&
          quests?.some((q) => q.id === uq.questId),
      );
      if (currentQuest) {
        setActiveElement(currentQuest.quest.name);
        return;
      }
      if (props.autoOpenFirst !== false && quests?.[0]) {
        setActiveElement(quests[0].name);
      }
    }
  }, [
    userData,
    activeElement,
    props.questType,
    props.autoOpenFirst,
    quests,
    tutorialQuestId,
    setActiveElement,
  ]);

  const availableQuests = quests ?? [];

  // Unfinished runs listed below that block the quest the user tried to start
  const attemptedQuest = availableQuests.find((q) => q.id === startError?.questId);
  const blockingQuests = startError?.concurrent
    ? availableQuests.filter(
        (q) =>
          q.id !== attemptedQuest?.id &&
          q.questType === attemptedQuest?.questType &&
          (q.questType !== "starter" ||
            starterQuestSlot(q.id) === starterQuestSlot(attemptedQuest?.id)) &&
          userData?.userQuests?.some((uq) => uq.questId === q.id && !uq.endAt),
      )
    : [];

  /** Opens a quest's entry in the list and scrolls to it. */
  const showQuest = (quest: { id: string; name: string }) => {
    setActiveElement(quest.name);
    requestAnimationFrame(() =>
      document
        .getElementById(`quest-entry-${quest.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  if (props.hideWhenEmpty && availableQuests.length === 0) return null;

  return (
    <ContentBox
      title={props.title}
      subtitle={props.subtitle}
      topRightContent={props.topRightContent}
      initialBreak={props.initialBreak}
      padding={false}
      defaultBackHref={props.defaultBackHref}
    >
      {viewport}
      {startError && (
        <div className="p-3">
          <Alert className="border-destructive/30 bg-destructive/5 [&>svg]:text-destructive pr-12">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>
              Couldn&apos;t start {attemptedQuest?.name ?? "this quest"}
            </AlertTitle>
            <AlertDescription className="gap-3">
              {blockingQuests.length > 0 ? (
                <p>
                  {blockingQuestsMessage(
                    blockingQuests,
                    userData ? getContentRole(userData) : "USER",
                  )}
                </p>
              ) : (
                <p>{startError.message}</p>
              )}
              {blockingQuests.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {blockingQuests.map((q) => (
                    <Button key={q.id} size="sm" onClick={() => showQuest(q)}>
                      Show {q.name}
                    </Button>
                  ))}
                </div>
              )}
            </AlertDescription>
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-1.5 right-1.5 h-8 w-8"
              aria-label="Dismiss"
              onClick={() => setStartError(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </Alert>
        </div>
      )}
      {isPending && <Loader explanation="Starting quest..." />}
      {!userData && <Loader explanation="Loading userdata..." />}
      {/* The list is still loading; saying nothing is available would be wrong. */}
      {userData && !fetchedQuests && <Loader explanation="Loading..." />}
      {!isPending && userData && fetchedQuests && (
        <div className="bg-popover">
          {props.introduction && (
            <p
              className={
                availableQuests.length > 0
                  ? "text-muted-foreground border-b-2 px-3 py-3"
                  : "text-muted-foreground px-3 pt-3"
              }
            >
              {props.introduction}
            </p>
          )}
          {availableQuests.length === 0 && (
            <p
              className={
                props.introduction ? "px-3 pt-1 pb-3 font-bold" : "p-3 font-bold"
              }
            >
              {props.unavailableText ?? "No quests available right now."}
            </p>
          )}
          {availableQuests.map((quest) => {
            const currentQuest = userData?.userQuests?.find(
              (uq) => uq.quest.id === quest.id && !uq.endAt,
            );
            const currentTracker = userData?.questData?.find((q) => q.id === quest.id);
            const active = currentQuest && currentTracker;
            const isFieldVisit =
              quest.fieldDestination !== undefined &&
              !!quest.fieldResource &&
              userData.status === "AWAKE";
            const replayLesson = !!quest.combatLesson && quest.completed === 1;
            const entryStock = nameQuestEntryStock(quest.entryRequirements, itemNames);

            return (
              <div
                key={quest.id}
                id={`quest-entry-${quest.id}`}
                className="scroll-mt-16"
              >
                <Accordion
                  title={quest.name}
                  selectedTitle={activeElement}
                  titlePrefix={`${quest.combatLesson ? "Combat lesson · " : ""}${userData.petTask?.questId === quest.id ? "Companion task" : active ? "Active" : replayLesson ? "Completed" : "Available"}: `}
                  onClick={(value) => {
                    setStartError(null);
                    setActiveElement(value);
                  }}
                >
                  {userData.petTask?.questId === quest.id ? (
                    <p className="p-3">
                      Your companion is completing this contract.{" "}
                      <Link className="underline" href="/profile?tab=pet">
                        Collect results in companion Tasks
                      </Link>
                      .
                    </p>
                  ) : active ? (
                    <div className="p-3">
                      <LogbookEntry
                        userQuest={currentQuest}
                        tracker={currentTracker}
                        hideTitle
                        showNarrative
                        onMeet={openMeeting}
                      />
                      {!currentTracker.fieldWork && isPetTaskContract(quest) && (
                        <PetTaskDispatch
                          questId={quest.id}
                          questName={quest.name}
                          minutes={quest.petTaskMinutes}
                          reward={quest.content.reward}
                          entryRequirements={quest.entryRequirements}
                        />
                      )}
                    </div>
                  ) : (
                    <ItemWithEffects
                      item={quest}
                      showEdit="quest"
                      playerView
                      footer={
                        <div className="space-y-2">
                          <QuestEntryStock stock={entryStock} />
                          {quest.content.isolated && (
                            <p className="text-sm">
                              Isolated run: outside activities are blocked until
                              completion or abandonment.
                            </p>
                          )}
                          {quest.fieldGatheringExperience !== undefined &&
                            quest.fieldGatheringExperience > 0 &&
                            quest.content.reward.reward_gathering_experience > 0 && (
                              <p className="text-sm">
                                Collect in person for an extra{" "}
                                {quest.fieldGatheringExperience.toLocaleString()} base
                                Gathering XP.
                                {isPetTaskContract(quest) &&
                                  " Companions earn the listed XP."}
                              </p>
                            )}
                          {quest.fieldResource && (
                            <p className="text-sm">
                              {isFieldVisit ? "Look for" : "When awake, look for"}{" "}
                              <strong>{quest.fieldResource}</strong> in sector{" "}
                              {quest.fieldDestination}.
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            {quest.fieldDestination !== undefined &&
                              userData.status === "AWAKE" && (
                                <Button asChild className="min-h-[44px] sm:min-h-9">
                                  <Link
                                    href={
                                      quest.fieldDestination === userData.sector
                                        ? "/travel"
                                        : getTravelHref({
                                            sector: quest.fieldDestination,
                                          })
                                    }
                                  >
                                    <MapPin className="size-4" aria-hidden />
                                    {quest.fieldDestination === userData.sector
                                      ? "Find on this map"
                                      : `Find in sector ${quest.fieldDestination}`}
                                  </Link>
                                </Button>
                              )}
                            {props.startAt &&
                            userData.sector !== props.startAt.sector ? (
                              <Button asChild className="min-h-[44px] sm:min-h-9">
                                <Link href={getTravelHref(props.startAt)}>
                                  <MapPin className="size-4" aria-hidden />
                                  Travel to {props.startAt.name}
                                </Link>
                              </Button>
                            ) : (
                              !isFieldVisit && (
                                <TakeQuestButton
                                  quest={quest}
                                  replayLesson={replayLesson}
                                  entryCost={entryStock}
                                  disabled={entryStock.some(
                                    (required) => required.owned < required.quantity,
                                  )}
                                  onStart={() =>
                                    startQuest({
                                      questId: quest.id,
                                      ...(replayLesson ? { replayLesson } : {}),
                                      userSector: userData.sector,
                                      supportsAnnouncements: true,
                                    })
                                  }
                                />
                              )
                            )}
                            <QuestTeams
                              questId={quest.id}
                              teamEnabled={quest.teamEnabled}
                              maxPlayers={quest.teamMaxPlayers}
                              asAction
                            />
                          </div>
                          {isPetTaskContract(quest) && (
                            <PetTaskDispatch
                              questId={quest.id}
                              questName={quest.name}
                              minutes={quest.petTaskMinutes}
                              reward={quest.content.reward}
                              entryRequirements={quest.entryRequirements}
                            />
                          )}
                        </div>
                      }
                      hideTitle
                    />
                  )}
                </Accordion>
              </div>
            );
          })}
        </div>
      )}
    </ContentBox>
  );
};

export default QuestPicker;
