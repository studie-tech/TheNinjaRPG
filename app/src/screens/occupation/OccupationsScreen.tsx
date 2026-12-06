"use client";

import { Settings } from "lucide-react";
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
  OCCUPATION_CHANGE_COOLDOWN_DAYS,
} from "@/drizzle/constants";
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
import { SystemIntroBanner } from "@/layout/SystemIntroBanner";
import {
  getOccupationChangeAvailableAt,
  getOccupationChangeDaysRemaining,
} from "@/libs/occupation";
import { showMutationToast } from "@/libs/toast";
import { canChangeContent } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Shows occupation selection, job-change availability and the active job's tools. */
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
  },
  {
    type: "HUNTER" as const,
    name: "Hunter",
    image: IMG_OCCUPATION_HUNTER,
    description: "Hunt creatures and enemies",
  },
  {
    type: "CRAFTING" as const,
    name: "Crafting",
    image: IMG_OCCUPATION_CRAFTING,
    description: "Craft items and equipment",
  },
];

function OccupationTabs() {
  const searchParams = useSearchParams();
  const tab = searchParams?.get("tab") === "services" ? "services" : "occupation";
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
    <div ref={navigationRef}>
      <NavTabs
        current={tab === "services" ? "Service Requests" : "Occupation"}
        options={["Occupation", "Service Requests"]}
        onChange={(value) => {
          const nextTab = value === "Service Requests" ? "services" : "occupation";
          if (nextTab === tab) return;
          focusTabRef.current = navigationRef.current?.contains(document.activeElement)
            ? nextTab
            : null;
          const url = new URL(window.location.href);
          if (value === "Service Requests") url.searchParams.set("tab", "services");
          else url.searchParams.delete("tab");
          window.history.replaceState(null, "", url);
        }}
      />
    </div>
  );
  return tab === "services" ? (
    <CraftingServices navigation={navigation} />
  ) : (
    <OccupationTools navigation={navigation} />
  );
}

function OccupationTools({ navigation }: { navigation: React.ReactNode }) {
  // Utils

  // State
  const {
    data: userData,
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

  // Logic for when the user can change occupation
  const occupationInfo = OCCUPATION_DATA.find(
    (occ) => occ.type === userData?.occupation,
  );

  // Mutation for selecting occupation
  const { mutate: selectOccupation, isPending } =
    api.occupation.selectOccupation.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        if (data?.success) {
          setSelectedOccupation(null);
          setChangeDialogOpen(false);
          await updateUser(data, { revision });
        }
      },
    });

  if (!userData) {
    return <Loader explanation="Loading jobs data..." />;
  }

  /** Commit the chosen occupation once the player accepts the cooldown dialog. */
  const handleOccupationConfirm = (occupation: OccupationType, close: () => void) => {
    selectOccupation({ occupation }, { onSettled: close });
  };

  const canChange =
    !userData.occupation ||
    !userData.occupationSignupAt ||
    getOccupationChangeDaysRemaining(userData.occupationSignupAt) === 0 ||
    canChangeContent(userData.role);

  const changeJobAction =
    userData.occupation && canChange ? (
      <Dialog open={changeDialogOpen} onOpenChange={setChangeDialogOpen}>
        <DialogTrigger asChild>
          <Button>
            <Settings className="mr-2 h-5 w-5" />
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
          />
        </DialogContent>
      </Dialog>
    ) : null;

  /** Keeps job details and change controls together with crafting's bulk repair action. */
  const renderHeader = (repairAllAction?: React.ReactNode) => (
    <ContentBox
      title="Occupation"
      subtitle="Work for your village"
      defaultBackHref="/profile"
      topRightContent={navigation}
    >
      <SystemIntroBanner system="occupation" />
      {(repairAllAction || changeJobAction) && (
        <div className="mb-3 flex flex-wrap justify-end gap-2">
          {repairAllAction}
          {changeJobAction}
        </div>
      )}
      {userData.occupation ? (
        <div>
          {occupationInfo && (
            <div className="flex flex-col gap-0.5 sm:gap-1">
              <p className="text-muted-foreground mt-0.5 text-sm leading-relaxed sm:text-base">
                {occupationInfo.description}
              </p>
            </div>
          )}
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
            {userData.occupationSignupAt && (
              <div className="text-muted-foreground flex items-center gap-1.5 text-xs sm:text-sm">
                <span className="font-medium">Started:</span>
                <span className="font-mono">
                  {userData.occupationSignupAt.toLocaleDateString()}
                </span>
              </div>
            )}
            {!canChange && (
              <div className="flex items-center gap-1.5 text-xs font-medium text-orange-600 sm:text-sm">
                <span>You can change occupations in</span>
                {userData.occupationSignupAt && (
                  <span className="bg-popover rounded px-2 py-0.5 font-mono">
                    <Countdown
                      targetDate={getOccupationChangeAvailableAt(
                        userData.occupationSignupAt,
                      )}
                    />
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <OccupationSelector
          selectedOccupation={selectedOccupation}
          onOccupationSelect={setSelectedOccupation}
          onOccupationConfirm={handleOccupationConfirm}
          isPending={isPending}
        />
      )}
    </ContentBox>
  );

  if (userData.occupation === "CRAFTING") {
    return <OccupationCrafting renderHeader={renderHeader} />;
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
}

/** Occupation selector component */
const OccupationSelector: React.FC<OccupationSelectorProps> = ({
  selectedOccupation,
  onOccupationSelect,
  onOccupationConfirm,
  currentOccupation,
  isPending,
  isChanging = false,
}) => {
  return (
    <div className="space-y-6">
      {isChanging && (
        <p className="text-muted-foreground text-center">
          Choose your new occupation. You can change again in{" "}
          {OCCUPATION_CHANGE_COOLDOWN_DAYS} days.
        </p>
      )}

      {!isChanging && (
        <p className="text-muted-foreground text-center">
          Choose an occupation to begin your journey. You can change your occupation
          every {OCCUPATION_CHANGE_COOLDOWN_DAYS} days.
        </p>
      )}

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
                  You are choosing the {occupation.name} occupation. You will not be
                  able to change your occupation again for{" "}
                  {OCCUPATION_CHANGE_COOLDOWN_DAYS} days.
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
