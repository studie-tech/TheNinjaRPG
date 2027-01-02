"use client";

import { Check, ChevronLeft, ChevronRight, PawPrint, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import {
  IMG_LOADER,
  PET_GENDER_LABELS,
  PET_GENERATION_EXPECTED_MS,
  PET_NAME_MAX_LENGTH,
  PET_OPTION_COUNTS,
  PET_REPLACEMENT_COST,
  PET_SEICHI_SILVER_COST,
  type PetGender,
  PetGenders,
  PetPaymentCurrencies,
  type PetPaymentCurrency,
} from "@/drizzle/constants";
import { usePetGenerationPoll } from "@/hooks/usePetGenerationPoll";
import { usePetMutationFeedback } from "@/hooks/usePetMutationFeedback";
import { useStoryOffer } from "@/hooks/useStoryOffer";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { PetAppearanceButton } from "@/layout/PetAppearanceButton";
import { QueryError } from "@/layout/QueryError";
import { StoryAnswers } from "@/layout/StoryAnswers";
import { StoryMeeting } from "@/layout/VillageMeeting";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import {
  type PetAppearanceOption,
  type PetSpeciesOption,
  SANCTUARY_PUP,
} from "@/libs/pets/catalogue";
import { getPetPotentialOdds } from "@/libs/pets/potential";
import {
  getPetPaintingProgress,
  getPetPaymentOption,
  getPetRank,
  isPetAppearanceReady,
} from "@/libs/pets/progression";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import {
  getStarterQuestProgress,
  isStarterObjectiveSatisfied,
  STARTER_QUEST_OBJECTIVES,
  TUTORIAL_WAKE_SECTOR,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { BONDKEEPER_SIGNAL, TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import { parseHtml } from "@/utils/parse";
import { useRequiredUserData } from "@/utils/UserContext";
import { acquirePetSchema } from "@/validators/pets";

/**
 * Guide daily trait selection, claim a companion, then request its first artwork.
 * A saved companion survives image failures; uncertain adoption responses are
 * reconciled with the collection before another potentially paid claim is allowed.
 */
export function PetAcquisition() {
  const {
    data: userData,
    timeDiff,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserData();
  const [name, setName] = useState("");
  const [gender, setGender] = useState<PetGender | null>(null);
  const [currency, setCurrency] = useState<PetPaymentCurrency>("REPUTATION");
  const [selection, setSelection] = useState<PetSelection>(emptySelection);
  const [stage, setStage] = useState(0);
  const [isPreviewing, setIsPreviewing] = useState(false);
  // The player chose to design a companion over taking the Sanctuary pup.
  const [prefersDesign, setPrefersDesign] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Presses on a step's button before its choice is made; each one shakes the hint again.
  const [missingPresses, setMissingPresses] = useState(0);
  const [acquiredPetId, setAcquiredPetId] = useState<string | null>(null);
  const [isAcquiring, setIsAcquiring] = useState(false);
  const [needsCollectionCheck, setNeedsCollectionCheck] = useState(false);
  // Lock synchronously across claim, artwork and recovery before pending state paints.
  const inFlight = useRef(false);
  const stageHeading = useRef<HTMLHeadingElement>(null);
  const shouldFocusStage = useRef(false);
  // Keep a pre-claim identity snapshot until the server's committed pet is known.
  const adoptionAttempt = useRef<{
    previousIds: Set<string>;
    input: RouterInputs["pets"]["acquirePet"];
  } | null>(null);
  const selectedDay = useRef<string | null>(null);
  const selectedCatalogue = useRef<string | null>(null);
  const { data, isPending, isFetching, error, refetch } = api.pets.getPet.useQuery(
    acquiredPetId ? { petId: acquiredPetId } : undefined,
    {
      enabled: !!userData,
      staleTime: 0,
      refetchOnMount: "always",
      // The claimed companion's first read keeps the page in place rather than reloading it.
      placeholderData: (previous) => previous,
    },
  );
  usePetGenerationPoll(
    isAcquiring || data?.pet?.generationStatus === "GENERATING",
    data?.pets,
    timeDiff,
  );
  const dayKey = data?.dayKey;
  const {
    cost: paymentCost,
    balance: paymentBalance,
    label: paymentLabel,
  } = getPetPaymentOption(currency, userData, {
    reputation: data?.replacementCost ?? 0,
    silver: data?.replacementSilverCost ?? 0,
  });
  const canAfford = paymentBalance >= paymentCost;
  // Day, tier and appearance changes invalidate a draft; adoption only removes a species.
  const catalogueKey = data
    ? `${data.dayKey}:${data.optionCount}:${[
        data.options.palettes,
        data.options.characteristics,
        data.options.auras,
      ]
        .flatMap((options) => options.map(petTraitValue))
        .join(",")}`
    : null;
  useEffect(() => {
    if (!dayKey || !catalogueKey || catalogueKey === selectedCatalogue.current) return;
    if (selectedCatalogue.current) {
      setSelection(emptySelection);
      setStage(0);
      setMessage(
        selectedDay.current !== dayKey
          ? "A new UTC day has begun. Choose from today's refreshed options."
          : "Your available companion traits changed. Review the choices again.",
      );
    }
    selectedDay.current = dayKey;
    selectedCatalogue.current = catalogueKey;
  }, [dayKey, catalogueKey]);
  useEffect(() => {
    if (shouldFocusStage.current) {
      stageHeading.current?.focus();
      shouldFocusStage.current = false;
    }
  }, [stage, prefersDesign]);

  const changeStage = (next: number) => {
    shouldFocusStage.current = true;
    setMissingPresses(0);
    setStage(next);
  };

  const { invalidatePetData, finishMutation, failMutation } = usePetMutationFeedback({
    setMessage,
    updateUser,
  });
  const acquire = api.pets.acquirePet.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: finishMutation,
    onError: failMutation,
  });
  const generate = api.pets.generateAppearance.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (result, _variables, revision) => {
      setMessage(result.success ? null : result.message);
      showMutationToast(result, { hideSuccess: true });
      if (result.success || result.userRecovery)
        await updateUser(result, { revision, refetch: false });
      await invalidatePetData();
    },
    onError: async (cause) => {
      setMessage(cause.message);
      await invalidatePetData();
    },
  });
  const isBusy =
    needsCollectionCheck || isAcquiring || acquire.isPending || generate.isPending;

  /** Reconcile an uncertain claim against newly added matching pets before enabling another charge. */
  const checkAdoption = async () => {
    const attempt = adoptionAttempt.current;
    if (!attempt) return;
    setNeedsCollectionCheck(true);
    const refreshed = await refetch({ throwOnError: false });
    if (refreshed.error || !refreshed.data) {
      setNeedsCollectionCheck(true);
      setMessage(
        "Your adoption could not be confirmed. Refresh your collection before trying again so you are not charged twice.",
      );
      return;
    }
    const claimed = refreshed.data.pets.find(
      (entry) =>
        !attempt.previousIds.has(entry.id) &&
        entry.name === attempt.input.name &&
        entry.gender === attempt.input.gender &&
        entry.speciesId === attempt.input.speciesId &&
        entry.paletteIndex === attempt.input.paletteIndex &&
        entry.characteristicIndex === attempt.input.characteristicIndex &&
        entry.auraIndex === attempt.input.auraIndex,
    );
    if (claimed) setAcquiredPetId(claimed.id);
    setNeedsCollectionCheck(false);
    adoptionAttempt.current = null;
    setMessage(
      claimed
        ? "Your companion is saved. Retry its appearance for free, or open its profile."
        : "Your collection was checked and no new matching companion was found. You can try adopting again.",
    );
  };

  /** Validate the displayed day's selection, claim once, then generate art for that committed pet. */
  const meetPet = async () => {
    if (inFlight.current || !data?.canAcquire || !canAfford || isBusy) return;
    if (Object.values(selection).some((value) => value === null)) {
      setMessage("Choose one option for each of your companion's four traits.");
      return;
    }
    const parsed = acquirePetSchema.safeParse({
      name,
      gender,
      ...selection,
      dayKey: data.dayKey,
      currency,
    });
    if (!parsed.success) {
      setMessage(
        parsed.error.issues[0]?.message ?? "Review your companion's name and traits.",
      );
      return;
    }
    await adopt(parsed.data);
  };
  /** Adopt the Sanctuary pup the player rescued, with its fixed look and suggested name. */
  const adoptPup = async () => {
    if (inFlight.current || !data?.canAdoptSanctuaryPup || isBusy) return;
    await adopt({
      ...SANCTUARY_PUP,
      name: name.trim() || SANCTUARY_PUP.name,
      dayKey: data.dayKey,
      currency,
      isSanctuaryPup: true,
    });
  };
  /** Claim once, then generate art for that committed pet. */
  const adopt = async (input: RouterInputs["pets"]["acquirePet"]) => {
    if (!data) return;
    inFlight.current = true;
    setIsAcquiring(true);
    setMessage(null);
    adoptionAttempt.current = {
      previousIds: new Set(data.pets.map((entry) => entry.id)),
      input,
    };
    try {
      const result = await acquire.mutateAsync(input);
      if (result.success && result.petId) {
        adoptionAttempt.current = null;
        setAcquiredPetId(result.petId);
        await generate.mutateAsync({ petId: result.petId });
      } else if (result.success) await checkAdoption();
      else adoptionAttempt.current = null;
    } catch {
      // A claimed companion survives image failures and can be retried without a second charge.
      if (adoptionAttempt.current) await checkAdoption();
    } finally {
      inFlight.current = false;
      setIsAcquiring(false);
    }
  };
  /** Resume artwork for the saved companion without re-entering the adoption/charge path. */
  const retryAppearance = async (
    appearance?: RouterInputs["pets"]["generateAppearance"]["appearance"],
  ) => {
    if (inFlight.current || !data?.pet) return;
    inFlight.current = true;
    setIsAcquiring(true);
    setMessage(null);
    try {
      await generate.mutateAsync({
        petId: data.pet.id,
        ...(appearance ? { appearance } : {}),
      });
    } catch {
      // The inline error keeps the companion and retry action visible.
    } finally {
      inFlight.current = false;
      setIsAcquiring(false);
    }
  };

  if (!userData || isPending)
    return <Loader explanation="The Bondkeepers are preparing today's choices..." />;
  if (error || !data)
    return (
      <ContentBox
        id="tutorial-pet-acquisition"
        title="Meet your companion"
        initialBreak
      >
        <QueryError
          layout="stacked"
          message={error?.message ?? "Today's companions could not be loaded."}
          messageClassName="mb-3 text-red-600"
          retryVariant="outline"
          onRetry={() => void (needsCollectionCheck ? checkAdoption() : refetch())}
        />
      </ContentBox>
    );

  // While a just-claimed companion loads, the previous read's companion is not it.
  const pet = !acquiredPetId || data.pet?.id === acquiredPetId ? data.pet : null;
  const selectedTraits = traitStages.map((trait) =>
    data.options[trait.options].find(
      (option) => petTraitValue(option) === selection[trait.field],
    ),
  );
  const activeTrait = traitStages[stage];
  const hasSelection =
    selectedTraits.every(Boolean) && name.trim().length > 0 && gender !== null;
  const canMeetPet = data.canAcquire && canAfford && hasSelection && !isBusy;
  // An earlier trait the naming step lacks, such as a species a refresh no longer offers.
  const missingTrait = activeTrait
    ? undefined
    : traitStages.find((_, index) => !selectedTraits[index]);
  // What the open step still needs, shown beside its dimmed button.
  const missingChoice = isBusy
    ? null
    : activeTrait
      ? selectedTraits[stage]
        ? null
        : `Choose ${activeTrait.prompt} to continue.`
      : missingTrait
        ? `Choose ${missingTrait.prompt} again to continue.`
        : getMissingIdentity(name, gender);
  /** Answer a press on a dimmed step button: shake its hint and move to the missing choice. */
  const pressMissing = () => {
    if (missingTrait) {
      changeStage(traitStages.indexOf(missingTrait));
      setMissingPresses(1);
      return;
    }
    setMissingPresses((previous) => previous + 1);
    const missing = activeTrait
      ? document.querySelector<HTMLInputElement>(
          `input[name="pet-${activeTrait.field}"]`,
        )
      : name.trim()
        ? document.getElementById(`new-pet-gender-${PetGenders[0].toLowerCase()}`)
        : document.getElementById("new-pet-name");
    missing?.focus();
  };
  const isReplacement = data.replacementCost > 0;
  const isCollectionFull = data.pets.length >= data.slots;
  const unavailableReason =
    isCollectionFull && data.slots >= data.maxSlots && data.options.species.length > 0
      ? "Your collection is full. Release a companion before adopting another."
      : data.unavailableReason;
  // The rescued pup is offered once the player has handed it to the Bondkeepers on the
  // starter quest; until then the page points back to that hand-over.
  const starterProgress = getStarterQuestProgress(userData);
  const isPupHandedOver =
    !!starterProgress &&
    isStarterObjectiveSatisfied(STARTER_QUEST_OBJECTIVES.sanctuary, starterProgress);
  const isCarryingPup =
    !!starterProgress &&
    !isPupHandedOver &&
    isStarterObjectiveSatisfied(STARTER_QUEST_OBJECTIVES.pup, starterProgress);
  const canOfferPup =
    !isReplacement && data.pets.length === 0 && data.canAdoptSanctuaryPup;
  const isPupOffered = canOfferPup && isPupHandedOver;
  const lesson = isTutorialActive(userData)
    ? TUTORIAL_STEPS[userData.tutorialStep]
    : undefined;
  const inSanctuary =
    userData.sector === TUTORIAL_WAKE_SECTOR &&
    !isTutorialActive(userData) &&
    starterProgress &&
    !starterProgress.finished;
  const isReturningPup =
    inSanctuary &&
    isCarryingPup &&
    isStarterObjectiveSatisfied(STARTER_QUEST_OBJECTIVES.pup, starterProgress, true);
  // The one control the tutorial points at: the pup's until the player designs their own.
  const isDesigning =
    !isPupOffered || prefersDesign || stage > 0 || selectedTraits.some(Boolean);
  const nextControl = !isDesigning
    ? "pup"
    : activeTrait
      ? selectedTraits[stage]
        ? "continue"
        : activeTrait.field
      : hasSelection
        ? "meet"
        : "identity";
  const guideId = (control: typeof nextControl) =>
    control === nextControl ? `tutorial-pet-${control}` : undefined;
  const appearanceReady = pet ? isPetAppearanceReady(pet) : false;
  const retryAt = data.generationRetryAt;
  const canRetry =
    pet && !appearanceReady && (retryAt === null || retryAt.getTime() <= Date.now());
  // A retryable attempt's start belongs to the expired attempt, not the one being requested.
  const paintingStartedAt =
    pet?.generationStatus === "GENERATING" && pet.generationStartedAt && !canRetry
      ? pet.generationStartedAt.getTime() + timeDiff
      : null;
  // Keep a final in-flight attempt pending until it finishes or its server lease expires.
  const needsAppearanceSupport =
    pet &&
    !appearanceReady &&
    data.remainingGenerations <= 0 &&
    !isBusy &&
    (pet.generationStatus !== "GENERATING" || canRetry);
  // Painting runs from the request until the image lands or a stalled attempt can retry.
  const isPainting =
    !!pet &&
    !appearanceReady &&
    !needsAppearanceSupport &&
    (generate.isPending || (pet.generationStatus === "GENERATING" && !canRetry));

  return (
    <ContentBox id="tutorial-pet-acquisition" title="Meet your companion" initialBreak>
      {message && (
        <p
          role="alert"
          className="mb-4 rounded border border-red-500/40 bg-red-500/10 p-3 text-red-600"
        >
          {message}
        </p>
      )}
      {needsCollectionCheck && (
        <Button
          variant="outline"
          className="mb-4"
          disabled={isFetching}
          onClick={() => void checkAdoption()}
        >
          {isFetching ? "Checking collection..." : "Refresh collection"}
        </Button>
      )}
      {!acquiredPetId && !isPupOffered && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium">
              {isCollectionFull
                ? "Your collection is full"
                : isReplacement
                  ? `Adoption: ${data.replacementCost} reputation or ${data.replacementSilverCost} Seichi Silver.`
                  : "Your first companion is free."}
            </p>
            {data.pets.length > 0 && (
              <p className="text-muted-foreground text-sm">
                {data.pets.length} / {data.slots} collection slots
              </p>
            )}
          </div>
          {data.pets.length > 0 && (
            <Button variant={isCollectionFull ? "default" : "outline"} asChild>
              <Link href="/profile?tab=pet">Manage my collection</Link>
            </Button>
          )}
        </div>
      )}
      {lesson?.worldVisit?.page === "/pets" &&
        (userData.sector === TUTORIAL_WAKE_SECTOR || lesson.id === "genin-debrief") && (
          <SanctuaryConversation
            key={lesson.id}
            id={lesson.id}
            sector={userData.sector}
          />
        )}
      {inSanctuary && (isReturningPup || isPupHandedOver) && (
        <SanctuaryConversation
          sector={userData.sector}
          id={
            isReturningPup
              ? "bond-return-pup"
              : isPupOffered && !acquiredPetId
                ? "bond-adopt"
                : "genin-debrief"
          }
        />
      )}
      {!acquiredPetId &&
        canOfferPup &&
        (isPupHandedOver ? (
          <FirstCompanionChoice
            name={name}
            onNameChange={setName}
            hasRescuedPup={
              starterProgress?.finished === false &&
              starterProgress.goals.some(
                (goal) => goal.id === STARTER_QUEST_OBJECTIVES.pup && goal.done,
              )
            }
            isGuided={!isDesigning}
            isBusy={isBusy}
            onAdopt={() => void adoptPup()}
            designFocusRef={stageHeading}
            onDesign={() => {
              if (prefersDesign) stageHeading.current?.focus();
              else {
                shouldFocusStage.current = true;
                setPrefersDesign(true);
              }
            }}
          />
        ) : (
          isCarryingPup &&
          !isReturningPup && (
            <p
              className="mb-4 rounded-lg border-2 border-dashed border-violet-500/50 bg-violet-500/5 p-3 text-sm"
              role="status"
            >
              The pup you rescued is still at your side. Hand it over to the Bondkeepers
              first
              {isTutorialActive(userData) ? (
                "."
              ) : (
                <>
                  , in your <b>Quests</b>.
                </>
              )}
            </p>
          )
        ))}
      {!acquiredPetId && unavailableReason && (
        <p className="text-muted-foreground mb-4 text-sm" role="status">
          {unavailableReason}
        </p>
      )}
      {/* Keep artwork recovery available even when the collection is full. */}
      {pet && (!appearanceReady || acquiredPetId) ? (
        <section
          aria-label={`${pet.name}'s bond`}
          className="@container bg-muted/30 mb-4 rounded border p-4"
        >
          {/* Portrait beside the details from @xs (240px, a 390px phone's card); narrower cards stack. */}
          <div className="flex flex-col gap-4 @xs:flex-row @xs:items-start">
            <div className="bg-background relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded border @md:h-28 @md:w-28">
              {isPainting ? (
                // The Bondkeepers are still painting: a shimmering canvas with the paw and the game's spinner.
                <>
                  <Skeleton className="absolute inset-0 rounded-none" />
                  <PawPrint
                    className="text-primary/40 relative h-1/2 w-1/2 animate-pulse"
                    aria-hidden="true"
                  />
                  <Image
                    alt=""
                    src={IMG_LOADER}
                    className="absolute right-1 bottom-1 animate-spin"
                    width={18}
                    height={18}
                    unoptimized
                  />
                </>
              ) : pet.avatar ? (
                <Image
                  src={pet.avatar}
                  alt={pet.name}
                  width={112}
                  height={112}
                  className="h-full w-full object-contain"
                />
              ) : (
                <PawPrint
                  className="text-muted-foreground h-12 w-12"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="min-w-0 grow space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold break-words">{pet.name}</h3>
                <Badge variant="outline">{getPetRank(pet.rank).name}</Badge>
              </div>
              {isPainting ? (
                <div className="space-y-2" role="status">
                  <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    <li className="flex items-center gap-1.5">
                      <Check className="h-4 w-4 text-green-700" aria-hidden="true" />
                      Bond formed
                    </li>
                    <li className="flex items-center gap-1.5 font-semibold">
                      <Sparkles
                        className="text-primary h-4 w-4 animate-pulse"
                        aria-hidden="true"
                      />
                      Painting {pet.name}&apos;s portrait
                    </li>
                  </ol>
                  <PetPaintingProgress
                    key={paintingStartedAt ?? "requested"}
                    petName={pet.name}
                    startedAt={paintingStartedAt}
                  />
                </div>
              ) : appearanceReady ? (
                <p role="status">{pet.name} is ready to join you.</p>
              ) : (
                <p className="text-sm">
                  {needsAppearanceSupport
                    ? "Your companion is saved, but its appearance is unfinished."
                    : "Your companion has been claimed. Its appearance must be ready to train and earn experience."}
                </p>
              )}
              {!appearanceReady && !isPainting && (
                <p className="text-muted-foreground text-sm">
                  {data.remainingGenerations} / {data.generationLimit} image attempts
                  remain for this rank. Only an accepted image uses an attempt, and
                  retrying never charges adoption again.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant={acquiredPetId ? "default" : "outline"} asChild>
                  <Link href={`/profile?tab=pet&petId=${encodeURIComponent(pet.id)}`}>
                    {acquiredPetId ? "Open pet profile" : "View companion"}
                  </Link>
                </Button>
                {needsAppearanceSupport ? (
                  <p className="text-sm">
                    <Link href="/support" className="underline">
                      Contact support
                    </Link>{" "}
                    to request an image attempt reset for this companion.
                  </p>
                ) : canRetry ? (
                  <PetAppearanceButton
                    pet={pet}
                    options={data.options}
                    dayKey={data.dayKey}
                    disabled={
                      isBusy ||
                      data.remainingGenerations <= 0 ||
                      !canAttemptAwakeAction(userData)
                    }
                    onGenerate={retryAppearance}
                  >
                    {generate.isPending ? "Creating appearance..." : "Retry appearance"}
                  </PetAppearanceButton>
                ) : null}
                {acquiredPetId && data.canAcquire && (
                  <Button
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => {
                      setAcquiredPetId(null);
                      setName("");
                      setGender(null);
                      setSelection(emptySelection);
                      setStage(0);
                    }}
                  >
                    Meet another companion
                  </Button>
                )}
              </div>
              {!appearanceReady &&
                !isPainting &&
                data.remainingGenerations > 0 &&
                retryAt &&
                !canRetry && (
                  <p className="text-muted-foreground text-sm">
                    Appearance retry available in{" "}
                    <Countdown targetDate={retryAt} onFinish={() => void refetch()} />.
                  </p>
                )}
            </div>
          </div>
        </section>
      ) : isBusy ? (
        <div className="mb-4" aria-live="polite">
          <Loader explanation="Forming your new bond..." />
        </div>
      ) : (
        acquiredPetId && (
          <div className="mb-4 space-y-3">
            <p>Your bond is saved.</p>
            <Button asChild>
              <Link
                href={`/profile?tab=pet&petId=${encodeURIComponent(acquiredPetId)}`}
              >
                Open pet profile
              </Link>
            </Button>
          </div>
        )
      )}
      {acquiredPetId || !isDesigning ? null : (
        <>
          {isCollectionFull && data.options.species.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              className="mb-3 px-0"
              aria-expanded={isPreviewing}
              onClick={() => setIsPreviewing((previous) => !previous)}
            >
              {isPreviewing ? "Hide today's choices" : "Preview today's choices"}
              <ChevronRight
                className={`ml-1 h-4 w-4 ${isPreviewing ? "rotate-90" : ""}`}
                aria-hidden="true"
              />
            </Button>
          )}
          {(!isCollectionFull || isPreviewing) && data.options.species.length > 0 && (
            <div>
              <form
                data-spotlight-panel=""
                onSubmit={(event) => {
                  event.preventDefault();
                  if (isBusy) return;
                  if (missingChoice) pressMissing();
                  else if (activeTrait) changeStage(stage + 1);
                  else if (!isReplacement && canMeetPet) void meetPet();
                }}
              >
                <div className="mb-4 flex items-baseline justify-between gap-3">
                  <h3
                    ref={stageHeading}
                    tabIndex={-1}
                    className="text-lg font-semibold"
                  >
                    {activeTrait?.title ?? "Name your companion"}
                  </h3>
                  <span className="text-muted-foreground shrink-0 text-sm">
                    Step {stage + 1} of {traitStages.length + 1}
                  </span>
                </div>
                {activeTrait ? (
                  <PetTraitChoices
                    id={guideId(activeTrait.field)}
                    title={activeTrait.title}
                    field={activeTrait.field}
                    options={data.options[activeTrait.options]}
                    selected={selection[activeTrait.field]}
                    disabled={isBusy}
                    onSelect={(value) => {
                      setMissingPresses(0);
                      setSelection((previous) =>
                        activeTrait.field === "speciesId"
                          ? { ...previous, speciesId: String(value) }
                          : { ...previous, [activeTrait.field]: Number(value) },
                      );
                    }}
                  />
                ) : (
                  <div id={guideId("identity")} className="space-y-2">
                    <Label htmlFor="new-pet-name">Companion name</Label>
                    <Input
                      id="new-pet-name"
                      placeholder="Name your companion"
                      value={name}
                      maxLength={PET_NAME_MAX_LENGTH}
                      disabled={isBusy}
                      onChange={(event) => setName(event.target.value)}
                      className="max-w-md"
                    />
                    <fieldset className="pt-2" disabled={isBusy}>
                      <legend className="mb-2 text-sm font-medium">Gender</legend>
                      <RadioGroup
                        aria-label="Companion gender"
                        value={gender ?? ""}
                        className="flex flex-wrap gap-x-5 gap-y-2"
                        onValueChange={(value) => {
                          const next = PetGenders.find((entry) => entry === value);
                          if (next) setGender(next);
                        }}
                      >
                        {PetGenders.map((entry) => (
                          <div key={entry} className="flex items-center gap-2">
                            <RadioGroupItem
                              id={`new-pet-gender-${entry.toLowerCase()}`}
                              value={entry}
                            />
                            <Label htmlFor={`new-pet-gender-${entry.toLowerCase()}`}>
                              {PET_GENDER_LABELS[entry]}
                            </Label>
                          </div>
                        ))}
                      </RadioGroup>
                      <p className="text-muted-foreground mt-2 text-sm">
                        Its artwork follows this choice, e.g. a male lion grows a mane.
                      </p>
                    </fieldset>
                    {isReplacement && (
                      <div className="pt-2">
                        <RadioGroup
                          aria-label="Adoption payment"
                          value={currency}
                          disabled={isBusy}
                          className="flex flex-wrap gap-x-5 gap-y-2"
                          onValueChange={(value) => {
                            const next = PetPaymentCurrencies.find((c) => c === value);
                            if (next) setCurrency(next);
                          }}
                        >
                          <div className="flex items-center gap-2">
                            <RadioGroupItem
                              id="adoption-reputation"
                              value="REPUTATION"
                            />
                            <Label htmlFor="adoption-reputation">
                              {data.replacementCost} reputation
                            </Label>
                          </div>
                          <div className="flex items-center gap-2">
                            <RadioGroupItem
                              id="adoption-silver"
                              value="SEICHI_SILVER"
                            />
                            <Label htmlFor="adoption-silver">
                              {data.replacementSilverCost} Seichi Silver
                            </Label>
                          </div>
                        </RadioGroup>
                        <p className="text-muted-foreground mt-2 text-sm" role="status">
                          Balance: {paymentBalance.toLocaleString()} {paymentLabel}.
                          {!canAfford &&
                            " Choose another currency or earn more to adopt."}
                        </p>
                      </div>
                    )}
                  </div>
                )}
                {selectedTraits.some(Boolean) && (
                  <p
                    role="status"
                    aria-label="Selected traits"
                    className="text-muted-foreground mt-3 text-sm"
                  >
                    {selectedTraits
                      .filter((trait) => trait !== undefined)
                      .map((trait) => trait.name)
                      .join(" · ")}
                  </p>
                )}
                {/* Hint, Back and the step button share a row from @3xl (576px, the classic
                    centre column); a phone's narrower form puts the hint above them. */}
                <div className="@container mt-4">
                  <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
                    {stage > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        className="mr-auto"
                        disabled={isBusy}
                        onClick={() => changeStage(stage - 1)}
                      >
                        <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
                        Back
                      </Button>
                    )}
                    {missingChoice && (
                      <div className="order-first flex basis-full justify-end @3xl:order-none @3xl:basis-auto">
                        <p
                          key={missingPresses}
                          id="pet-step-missing"
                          role="status"
                          className={cn(
                            "text-sm",
                            missingPresses > 0
                              ? "motion-safe:animate-tutorial-nudge rounded border border-amber-500 bg-amber-500/25 px-2 py-1 font-semibold"
                              : "text-muted-foreground",
                          )}
                        >
                          {missingChoice}
                        </p>
                      </div>
                    )}
                    {activeTrait ? (
                      <Button
                        id={guideId("continue")}
                        type="submit"
                        disabled={isBusy}
                        aria-disabled={!!missingChoice || undefined}
                        aria-describedby={
                          missingChoice ? "pet-step-missing" : undefined
                        }
                        className={MISSING_CHOICE_BUTTON}
                      >
                        Continue
                        <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : isReplacement ? (
                      <Confirm
                        title={`Form a new bond for ${paymentCost} ${paymentLabel}?`}
                        disabled={!canMeetPet}
                        button={
                          <Button type="button" disabled={!canMeetPet}>
                            <Sparkles className="mr-2 h-4 w-4" />
                            Meet my new companion
                          </Button>
                        }
                        onAccept={() => void meetPet()}
                      >
                        <p className="mb-3">
                          The Bondkeepers will guide you to a new companion. This costs{" "}
                          {paymentCost} {paymentLabel}. Your companion starts at the
                          first rank with new pet stats.
                        </p>
                        <p>
                          New companion: <strong>{name.trim()}</strong> ·{" "}
                          {gender ? `${PET_GENDER_LABELS[gender]} · ` : ""}
                          {selectedTraits
                            .map((trait) => trait?.name)
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </Confirm>
                    ) : (
                      <Button
                        id={guideId("meet")}
                        type="submit"
                        disabled={isBusy || !data.canAcquire || !canAfford}
                        aria-disabled={!!missingChoice || undefined}
                        aria-describedby={
                          missingChoice ? "pet-step-missing" : undefined
                        }
                        className={MISSING_CHOICE_BUTTON}
                      >
                        <Sparkles className="mr-2 h-4 w-4" />
                        Meet my first companion
                      </Button>
                    )}
                  </div>
                </div>
              </form>
              <details className="text-muted-foreground mt-4 text-sm">
                <summary className="cursor-pointer">About daily choices</summary>
                <div className="mt-2 space-y-2">
                  <p>
                    Choose a species, colour palette, defining characteristic and aura.
                    The Bondkeepers create a unique image from these appearance traits.
                    Your companion starts at {getPetRank(1).name} and keeps its identity
                    through later evolutions.
                  </p>
                  <p>
                    Today's {data.optionCount} choices per trait reset at midnight UTC (
                    {data.dayKey}). Returning today keeps the same choices. Regular
                    accounts receive {PET_OPTION_COUNTS.NONE} choices per trait; Normal,
                    Silver, Gold and Diamond federal support gives{" "}
                    {PET_OPTION_COUNTS.NORMAL}, {PET_OPTION_COUNTS.SILVER},{" "}
                    {PET_OPTION_COUNTS.GOLD} and {PET_OPTION_COUNTS.DIAMOND}. Support
                    also improves daily species rarity.
                  </p>
                  <p>
                    Each companion has {data.generationLimit} image attempts per rank,
                    including its first image. Failed generations do not use an attempt.
                  </p>
                  {data.activePetId && (
                    <p>
                      Your active companion stays with you. New companions join your
                      collection with their own stats and experience.
                    </p>
                  )}
                </div>
              </details>
            </div>
          )}
        </>
      )}
    </ContentBox>
  );
}

/** The same speakers and quest replies as the lesson, in the Sanctuary itself. */
function SanctuaryConversation({ id, sector }: { id: string; sector: number }) {
  const step = TUTORIAL_STEPS.find((entry) => entry.id === id);
  const offer = useStoryOffer(step);
  if (!step || (!offer && id !== "bond-adopt")) return null;
  const speaker = step.speaker ?? "Lemu";
  const lines = [{ speaker, description: step.description, offer }];
  // Keep the elder's explanation beside Lemu regardless of when the player adopted.
  if (id === "genin-debrief") {
    lines.unshift({ ...BONDKEEPER_SIGNAL, offer: undefined });
  }
  const copy = lines.map(({ speaker, description, offer }) => (
    <section
      key={speaker}
      aria-label={speaker}
      className="mb-4 space-y-2 rounded-lg border p-3"
    >
      <h3 className="font-bold">{speaker}</h3>
      <p>{typeof description === "string" ? parseHtml(description) : description}</p>
      {offer && <StoryAnswers offer={offer} />}
    </section>
  ));
  return step.worldVisit ? (
    <StoryMeeting key={id} step={step} sector={sector}>
      {copy}
    </StoryMeeting>
  ) : (
    copy
  );
}

/** Accessible single-choice controls whose values remain the catalogue's persisted trait IDs. */
function PetTraitChoices({
  id,
  title,
  field,
  options,
  selected,
  disabled,
  onSelect,
}: {
  id?: string;
  title: string;
  field: keyof PetSelection;
  options: (PetAppearanceOption | PetSpeciesOption)[];
  selected: string | number | null;
  disabled: boolean;
  onSelect: (value: string | number) => void;
}) {
  return (
    <fieldset id={id} disabled={disabled}>
      <legend className="sr-only">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {options.map((option) => {
          const value = petTraitValue(option);
          return (
            <label
              key={value}
              className={`has-[:focus-visible]:outline-ring flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-[:focus-visible]:outline-2 ${selected === value ? "border-primary bg-primary/10" : "hover:bg-muted/40"} ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
            >
              <input
                type="radio"
                name={`pet-${field}`}
                value={value}
                checked={selected === value}
                onChange={() => onSelect(value)}
                className="accent-primary mt-1"
              />
              <span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{option.name}</span>
                  {"rarity" in option && (
                    <Badge variant="outline">{option.rarity}</Badge>
                  )}
                </span>
                <span className="text-muted-foreground mt-1 block text-sm">
                  {option.description}
                </span>
                {"potentialMode" in option && (
                  <span className="text-muted-foreground mt-1 block text-xs">
                    {option.potentialMode === "RANDOM"
                      ? "Random potential (revealed after adoption)"
                      : "Fixed potential"}
                    :{" "}
                    {getPetPotentialOdds(option)
                      .filter((tier) => tier.chance > 0)
                      .map(
                        (tier) =>
                          `${tier.title} (${Number((tier.capMultiplier * 100).toFixed(2))}% stat caps, ${Number((tier.chance * 100).toFixed(2))}%)`,
                      )
                      .join(" · ")}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Species use stable database IDs while authored cosmetic traits retain numeric IDs. */
const petTraitValue = (option: PetAppearanceOption | PetSpeciesOption) =>
  "id" in option ? option.id : option.index;

/** Incomplete wizard draft; null differs from catalogue index zero, which is a valid choice. */
type PetSelection = {
  speciesId: string | null;
  paletteIndex: number | null;
  characteristicIndex: number | null;
  auraIndex: number | null;
};
const emptySelection: PetSelection = {
  speciesId: null,
  paletteIndex: null,
  characteristicIndex: null,
  auraIndex: null,
};

const traitStages = [
  { title: "Species", field: "speciesId", options: "species", prompt: "a species" },
  {
    title: "Colour palette",
    field: "paletteIndex",
    options: "palettes",
    prompt: "a colour palette",
  },
  {
    title: "Defining characteristic",
    field: "characteristicIndex",
    options: "characteristics",
    prompt: "its defining characteristic",
  },
  { title: "Aura", field: "auraIndex", options: "auras", prompt: "an aura" },
] as const;

/** A step button waiting on a choice looks disabled but still answers a press. */
const MISSING_CHOICE_BUTTON =
  "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/** What the naming step still needs before the companion can be met, if anything. */
const getMissingIdentity = (name: string, gender: PetGender | null) => {
  const needsName = name.trim().length === 0;
  if (needsName && gender === null)
    return "Name your companion and choose its gender to continue.";
  if (needsName) return "Name your companion to continue.";
  if (gender === null) return "Choose its gender to continue.";
  return null;
};

/**
 * How far the portrait has come, paced by the usual painting time, so the wait never looks
 * frozen. A portrait requested earlier counts from its server start.
 */
const PetPaintingProgress: React.FC<{ petName: string; startedAt: number | null }> = ({
  petName,
  startedAt,
}) => {
  const [start] = useState(() => startedAt ?? Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const { percent, secondsLeft, isOverdue } = getPetPaintingProgress(now - start);
  return (
    <div className="space-y-2">
      <div className="max-w-md space-y-1">
        <Progress value={percent} aria-label={`${petName}'s portrait`} />
        <p className="text-muted-foreground flex flex-wrap justify-between gap-x-3 text-sm">
          <span>
            {isOverdue
              ? "Taking a little longer than usual"
              : `Usually ready in about ${PET_GENERATION_EXPECTED_MS / 1000} seconds`}
          </span>
          <span className="tabular-nums">
            {isOverdue ? "Almost there" : `${secondsLeft} s left`}
          </span>
        </p>
      </div>
      <p className="text-muted-foreground text-sm">
        You can leave this page: the portrait finishes on its own and appears on{" "}
        {petName}&apos;s profile.
      </p>
    </div>
  );
};

/**
 * The first companion is a choice between two free paths: the rescued pup, ready-made with
 * a suggested name, or one the player designs in the steps below. Both are offered as
 * equals, and adopting the pup asks first, since it spends the one free adoption.
 */
const FirstCompanionChoice: React.FC<{
  name: string;
  onNameChange: (name: string) => void;
  /** Express graduates can adopt without a rescue on their record. */
  hasRescuedPup: boolean;
  /** The tutorial points at the choice. */
  isGuided: boolean;
  isBusy: boolean;
  onAdopt: () => void;
  onDesign: () => void;
  /** Where focus lands when the player picks the designer from the pup's confirmation. */
  designFocusRef: React.RefObject<HTMLElement | null>;
}> = ({
  name,
  onNameChange,
  hasRescuedPup,
  isGuided,
  isBusy,
  onAdopt,
  onDesign,
  designFocusRef,
}) => {
  // Choosing the designer from the dialog hands focus to its first step, not the trigger.
  const [isLeavingForDesign, setIsLeavingForDesign] = useState(false);
  const pupName = name.trim() || SANCTUARY_PUP.name;
  return (
    <section aria-labelledby="first-companion-title" className="@container mb-4">
      <h3 id="first-companion-title" className="sr-only">
        Choose your first companion
      </h3>
      {/* Side by side in the classic centre column (about 650px), stacked on a phone. */}
      <div
        id={isGuided ? "tutorial-sanctuary-pup" : undefined}
        data-spotlight-panel=""
        className="grid gap-3 text-base @xl:grid-cols-2 [&_button]:min-h-14 [&_button]:text-base [&_input]:min-h-12"
      >
        <p className="text-center font-semibold @xl:col-span-2">
          You get one free companion.
        </p>
        <div className="flex flex-col gap-3 rounded-lg border-2 border-violet-500/50 bg-violet-500/10 p-4">
          <div className="grow">
            <p className="flex items-center gap-2 font-bold">
              <PawPrint className="h-5 w-5 shrink-0" aria-hidden="true" />
              Adopt the Sanctuary pup
            </p>
            <p className="text-sm">
              {hasRescuedPup
                ? "The pup you rescued won't leave your side."
                : "The Sanctuary pup noses your hand."}{" "}
              In battle, its collar sparks violet and its coat turns black.
            </p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="sanctuary-pup-name">Its name</Label>
            <Input
              id="sanctuary-pup-name"
              value={name}
              placeholder={SANCTUARY_PUP.name}
              maxLength={PET_NAME_MAX_LENGTH}
              onChange={(event) => onNameChange(event.target.value)}
            />
          </div>
          <Confirm
            title={`Adopt ${pupName} as your free companion?`}
            disabled={isBusy}
            isLoading={isBusy}
            proceed_label={`Adopt ${pupName}`}
            proceed_loading_label="Adopting..."
            returnFocusRef={isLeavingForDesign ? designFocusRef : undefined}
            onClose={() => setIsLeavingForDesign(false)}
            onAccept={onAdopt}
            button={
              <Button type="button" disabled={isBusy} className="w-full">
                <PawPrint className="mr-2 h-4 w-4" aria-hidden="true" />
                {isBusy ? "Adopting..." : "Adopt the pup"}
              </Button>
            }
            footerExtra={({ close }) => (
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                className="z-30 order-1"
                onClick={() => {
                  // Once the adoption is under way the dialog stays until it settles.
                  if (isBusy) return;
                  setIsLeavingForDesign(true);
                  close();
                  onDesign();
                }}
              >
                <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />
                Design my own instead
              </Button>
            )}
          >
            <p className="mb-3 text-base font-semibold">
              This uses your free first companion; you can&apos;t get another free one.
            </p>
            <p className="mb-3 text-sm">
              Every companion after it costs {PET_REPLACEMENT_COST} reputation or{" "}
              {PET_SEICHI_SILVER_COST} Seichi Silver.
            </p>
            <div className="rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-3 text-sm">
              <p className="flex items-center gap-2 font-bold">
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                Or design your own, also free
              </p>
              <p>
                Pick its species from today&apos;s sanctuary offer, then its colours,
                look and aura, and name it.
              </p>
            </div>
          </Confirm>
        </div>
        <div className="flex flex-col gap-3 rounded-lg border-2 border-amber-500/50 bg-amber-500/10 p-4">
          <div className="grow">
            <p className="flex items-center gap-2 font-bold">
              <Sparkles className="h-5 w-5 shrink-0" aria-hidden="true" />
              Design your own
            </p>
            <p className="text-sm">
              Choose its species, colours, look and aura, then name it. Its portrait is
              painted for you.
            </p>
            <ol className="mt-2 flex flex-wrap gap-1" aria-label="Design steps">
              {[...traitStages.map((stage) => stage.title), "Name"].map(
                (title, index) => (
                  <li key={title}>
                    <Badge variant="outline">
                      {index + 1}. {title}
                    </Badge>
                  </li>
                ),
              )}
            </ol>
          </div>
          <Button type="button" disabled={isBusy} onClick={onDesign} className="w-full">
            <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />
            Design my own
          </Button>
        </div>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        Each additional companion costs {PET_REPLACEMENT_COST} reputation or{" "}
        {PET_SEICHI_SILVER_COST} Seichi Silver.
      </p>
    </section>
  );
};
