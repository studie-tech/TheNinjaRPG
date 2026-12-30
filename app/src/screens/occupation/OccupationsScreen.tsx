"use client";

import { format } from "date-fns";
import { CalendarDays, Hourglass, Settings, ShieldCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import type React from "react";
import { Suspense, useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { OccupationType } from "@/drizzle/constants";
import {
  IMG_OCCUPATION_CRAFTING,
  IMG_OCCUPATION_GATHERING,
  IMG_OCCUPATION_HUNTER,
  OCCUPATION_SWITCH_DELAY_HOURS,
} from "@/drizzle/constants";
import { type RecipeBookQuery, useRecipeBook } from "@/hooks/useRecipeBook";
import { useStateObjectiveRefresh } from "@/hooks/useStateObjectiveRefresh";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { REVEAL_CONTENT_BOX_CONTROLS } from "@/layout/ContentBoxHeaderActions";
import Countdown from "@/layout/Countdown";
import { CraftingServices } from "@/layout/CraftingServices";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import NavTabs from "@/layout/NavTabs";
import OccupationCrafting from "@/layout/OccupationCrafting";
import OccupationGathering from "@/layout/OccupationGathering";
import OccupationHunter from "@/layout/OccupationHunter";
import { ProfessionTask } from "@/layout/ProfessionTask";
import { SupplyRequest } from "@/layout/SupplyRequest";
import { SystemIntroBanner } from "@/layout/SystemIntroBanner";
import { showMutationToast } from "@/libs/toast";
import { RecipeList } from "@/screens/manual/crafting_recipes/CraftingRecipesScreen";
import { canChangeContent } from "@/utils/permissions";
import {
  getDaysHoursMinutesSeconds,
  getOccupationSwitchAvailableAt,
} from "@/utils/time";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Shows occupation selection and the active job's tools. */
export function OccupationsScreen() {
  return (
    <Suspense fallback={<Loader />}>
      <OccupationTabs />
    </Suspense>
  );
}

/**
 * Occupation data
 */
const OCCUPATION_DATA = [
  {
    type: "GATHERING" as const,
    name: "Gathering",
    image: IMG_OCCUPATION_GATHERING,
    description: "Gather resources from the world",
    questAcceptanceNote: "You can accept gathering quests outside the village.",
  },
  {
    type: "HUNTER" as const,
    name: "Hunter",
    image: IMG_OCCUPATION_HUNTER,
    description: "Hunt creatures and enemies",
    questAcceptanceNote: "You can accept hunting contracts outside the village.",
  },
  {
    type: "CRAFTING" as const,
    name: "Crafting",
    image: IMG_OCCUPATION_CRAFTING,
    description: "Craft items and equipment",
  },
];

/** Time left rounded down, e.g. "2d 23h" or "5h 12m". */
const formatDaysHoursLeft = (msLeft: number) => {
  const [days, hours, minutes, seconds] = getDaysHoursMinutesSeconds(msLeft);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${seconds}s`;
};

const baseTabs = [
  { key: "occupation", label: "Occupation" },
  { key: "tasks", label: "Tasks" },
  { key: "supplies", label: "Supply Request" },
  { key: "services", label: "Service Requests" },
] as const;

function OccupationTabs() {
  const { data: profile } = useRequiredUserDataSelector((user) => ({
    occupation: user.occupation,
  }));
  const jobTabs =
    profile?.occupation === "CRAFTING"
      ? [...baseTabs, { key: "recipes", label: "Recipe Book" }]
      : baseTabs;
  const searchParams = useSearchParams();
  const active =
    jobTabs.find(({ key }) => key === searchParams?.get("tab")) ?? baseTabs[0];
  const tab = active.key;
  const recipes = useRecipeBook(
    profile?.occupation === "CRAFTING" && (tab === "occupation" || tab === "recipes"),
  );
  const navigationRef = useRef<HTMLDivElement>(null);
  const focusTabRef = useRef<string | null>(null);
  // Each pane mounts its own header; only a focused navigation action restores focus.
  useEffect(() => {
    if (focusTabRef.current !== tab) return;
    focusTabRef.current = null;
    navigationRef.current?.dispatchEvent(
      new Event(REVEAL_CONTENT_BOX_CONTROLS, { bubbles: true }),
    );
    const frame = requestAnimationFrame(() => {
      navigationRef.current
        ?.querySelector<HTMLButtonElement>('button[aria-current="true"]')
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [tab]);
  const navigation = (
    <div ref={navigationRef} data-occupation-tabs>
      <NavTabs
        listClassName="flex-wrap justify-center"
        current={active.label}
        options={jobTabs.map(({ label }) => label)}
        onChange={(value) => {
          const nextTab =
            jobTabs.find(({ label }) => label === value)?.key ?? "occupation";
          if (nextTab === tab) return;
          focusTabRef.current = navigationRef.current?.contains(document.activeElement)
            ? nextTab
            : null;
          const url = new URL(window.location.href);
          if (nextTab !== "occupation") url.searchParams.set("tab", nextTab);
          else url.searchParams.delete("tab");
          window.history.replaceState(null, "", url);
        }}
      />
    </div>
  );
  if (tab === "recipes")
    return <RecipeList navigation={navigation} recipes={recipes} />;
  if (tab === "tasks") return <ProfessionTask navigation={navigation} />;
  if (tab === "supplies") return <SupplyRequest navigation={navigation} />;
  return tab === "services" ? (
    <CraftingServices navigation={navigation} />
  ) : (
    <OccupationTools navigation={navigation} recipes={recipes} />
  );
}

function OccupationTools({
  navigation,
  recipes,
}: {
  navigation: React.ReactNode;
  recipes: RecipeBookQuery;
}) {
  const refreshOccupation = useStateObjectiveRefresh("choose_occupation");
  const {
    data: userData,
    timeDiff,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((profile) => ({
    occupation: profile.occupation,
    occupationSignupAt: profile.occupationSignupAt,
    role: profile.role,
  }));
  const [selectedOccupation, setSelectedOccupation] = useState<OccupationType | null>(
    null,
  );
  const [changeDialogOpen, setChangeDialogOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const occupationInfo = OCCUPATION_DATA.find(
    (occ) => occ.type === userData?.occupation,
  );

  // Mutation for selecting occupation
  const { mutate: selectOccupation, isPending } =
    api.occupation.selectOccupation.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        setSelectedOccupation(null);
        setChangeDialogOpen(false);
        // A rejected choice has no patch, so refresh the job and cooldown from the server.
        const applied = await updateUser(data, { revision });
        if (data.success && applied) await refreshOccupation();
      },
    });

  if (!userData) {
    return <Loader explanation="Loading jobs data..." />;
  }

  /** Commit the chosen occupation after confirmation. */
  const handleOccupationConfirm = (occupation: OccupationType, close: () => void) => {
    selectOccupation({ occupation }, { onSettled: close });
  };

  // Content staff skip the job change cooldown, matching selectOccupation.
  const skipsDelay = canChangeContent(userData.role);
  const unlockAt = getOccupationSwitchAvailableAt(userData.occupationSignupAt);
  const isLocked = !skipsDelay && unlockAt && unlockAt.getTime() + timeDiff > now;
  const changeJobAction = userData.occupation ? (
    <Dialog open={changeDialogOpen} onOpenChange={setChangeDialogOpen}>
      <DialogTrigger asChild>
        <Button
          disabled={!!isLocked}
          aria-describedby={isLocked ? "job-switch-delay" : undefined}
        >
          <Settings className="mr-2 h-5 w-5" aria-hidden="true" />
          Change Job
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Change Occupation</DialogTitle>
        </DialogHeader>
        <OccupationSelector
          selectedOccupation={selectedOccupation}
          onOccupationSelect={setSelectedOccupation}
          onOccupationConfirm={handleOccupationConfirm}
          currentOccupation={userData.occupation}
          isPending={isPending}
          isChanging
          skipsDelay={skipsDelay}
        />
      </DialogContent>
    </Dialog>
  ) : null;

  /** When the current job started and when it can next be changed. */
  const jobStatus = (
    <ul className="text-muted-foreground mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
      {userData.occupationSignupAt && (
        <li className="flex items-center gap-1.5">
          <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
          Since {format(userData.occupationSignupAt, "PP")}
        </li>
      )}
      {isLocked ? (
        <li id="job-switch-delay" className="flex items-center gap-1.5">
          <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Change available in{" "}
            <Countdown
              targetDate={unlockAt}
              timeDiff={timeDiff}
              format={formatDaysHoursLeft}
              onFinish={() => setNow(Date.now())}
            />
          </span>
        </li>
      ) : (
        skipsDelay && (
          <li className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            No job change cooldown for content staff
          </li>
        )
      )}
    </ul>
  );

  /** Keeps job details and change controls together with crafting's bulk repair action. */
  const renderHeader = (repairAllAction?: React.ReactNode) => (
    <ContentBox
      title="Occupation"
      subtitle="Work for your village"
      defaultBackHref="/profile"
      topRightContent={navigation}
    >
      <SystemIntroBanner system="occupation" />
      {userData.occupation ? (
        // @lg is 384px here: phones and narrow columns put the actions under the job.
        <div className="@container">
          <div className="flex flex-col gap-3 @lg:flex-row @lg:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {occupationInfo && (
                <Image
                  src={occupationInfo.image}
                  alt=""
                  width={56}
                  height={56}
                  className="h-14 w-14 shrink-0 rounded-lg border"
                />
              )}
              <div className="min-w-0">
                <h3 className="text-lg leading-tight font-semibold">
                  {occupationInfo?.name ?? userData.occupation}
                </h3>
                {occupationInfo && (
                  <p className="text-sm">{occupationInfo.description}</p>
                )}
                {occupationInfo?.questAcceptanceNote && (
                  <p className="text-sm">{occupationInfo.questAcceptanceNote}</p>
                )}
                {jobStatus}
              </div>
            </div>
            <div className="flex gap-2 *:min-h-11 *:flex-1 @lg:shrink-0 @lg:*:min-h-0 @lg:*:flex-none">
              {repairAllAction}
              {changeJobAction}
            </div>
          </div>
        </div>
      ) : (
        <OccupationSelector
          selectedOccupation={selectedOccupation}
          onOccupationSelect={setSelectedOccupation}
          onOccupationConfirm={handleOccupationConfirm}
          isPending={isPending}
          skipsDelay={skipsDelay}
        />
      )}
    </ContentBox>
  );

  if (userData.occupation === "CRAFTING") {
    return <OccupationCrafting renderHeader={renderHeader} recipes={recipes} />;
  }

  return (
    <>
      {renderHeader()}
      {userData.occupation === "GATHERING" && <OccupationGathering />}
      {userData.occupation === "HUNTER" && <OccupationHunter />}
    </>
  );
}

// Reusable component for occupation selection
interface OccupationSelectorProps {
  selectedOccupation: OccupationType | null;
  onOccupationSelect: (occupation: OccupationType) => void;
  onOccupationConfirm: (occupation: OccupationType, close: () => void) => void;
  currentOccupation?: OccupationType;
  isPending: boolean;
  isChanging?: boolean;
  /** Content staff may switch jobs without waiting out the cooldown. */
  skipsDelay?: boolean;
}

/** Occupation selector component */
const OccupationSelector: React.FC<OccupationSelectorProps> = ({
  selectedOccupation,
  onOccupationSelect,
  onOccupationConfirm,
  currentOccupation,
  isPending,
  isChanging = false,
  skipsDelay = false,
}) => {
  return (
    <div className="space-y-6">
      <p className="text-muted-foreground text-center">
        {isChanging
          ? "Choose your new occupation."
          : "Choose an occupation to get started."}{" "}
        {skipsDelay
          ? "As content staff you can switch jobs at any time and keep your experience."
          : `You can switch jobs after ${OCCUPATION_SWITCH_DELAY_HOURS} hours and keep your experience.`}
      </p>

      <div className="grid gap-4 md:grid-cols-3">
        {OCCUPATION_DATA.map((occupation) => {
          const isCurrentOccupation = currentOccupation === occupation.type;
          const isDisabled = isChanging && isCurrentOccupation;

          const isSelected = selectedOccupation === occupation.type;

          return (
            <div
              key={occupation.type}
              className={`flex flex-col rounded-lg border p-6 text-center transition-all hover:shadow-lg ${isSelected ? "border-primary bg-primary/5" : "border-border bg-card"} ${isDisabled ? "opacity-50" : ""}`}
            >
              <button
                type="button"
                disabled={isDisabled || isPending}
                aria-pressed={isSelected}
                className={`flex-1 ${isDisabled || isPending ? "cursor-not-allowed" : "cursor-pointer"}`}
                onClick={() => onOccupationSelect(occupation.type)}
              >
                <div className="mb-4 flex justify-center">
                  <Image
                    src={occupation.image}
                    alt={occupation.name}
                    width={128}
                    height={128}
                    className="rounded-lg"
                  />
                </div>
                <h3 className="mb-2 text-xl font-semibold">{occupation.name}</h3>
                <p className="text-muted-foreground mb-4 text-sm">
                  {occupation.description}
                </p>
              </button>
              {isCurrentOccupation && isChanging ? (
                <span className="bg-primary text-primary-foreground inline-flex w-full items-center justify-center rounded-md px-4 py-2 text-sm font-medium">
                  Current Occupation
                </span>
              ) : isSelected ? (
                <Confirm
                  title={isChanging ? "Change Occupation" : "Choose Occupation"}
                  proceed_label={isChanging ? "Change" : "Choose"}
                  proceed_loading_label={isChanging ? "Changing..." : "Selecting..."}
                  triggerClassName="w-full"
                  disabled={isPending}
                  isLoading={isPending}
                  keepOpenOnAccept
                  button={
                    <Button className="w-full" disabled={isPending}>
                      {isPending
                        ? isChanging
                          ? "Changing..."
                          : "Selecting..."
                        : isChanging
                          ? "Confirm Change"
                          : "Confirm Selection"}
                    </Button>
                  }
                  onAccept={(_, { close }) =>
                    onOccupationConfirm(occupation.type, close)
                  }
                >
                  {isChanging ? "Switch to" : "Choose"} {occupation.name}? Daily limits
                  are shared across occupations.
                </Confirm>
              ) : (
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={isDisabled || isPending}
                  onClick={() => onOccupationSelect(occupation.type)}
                >
                  Select
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
