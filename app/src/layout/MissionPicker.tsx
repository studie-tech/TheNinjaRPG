import { Loader2 } from "lucide-react";
import type React from "react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import Image from "@/layout/Image";
import { usePageArt } from "@/layout/PageArt";
import { cn } from "@/libs/shadui";

interface MissionPickerProps {
  setting: {
    name: string;
    image: string;
  };
  missions: PickerMission[];
  disabled?: boolean;
  onMissionSelect: (mission: PickerMission) => boolean | Promise<boolean>;
  dialogTitle: string;
  dialogDescription: (mission: PickerMission) => React.ReactNode;
  actionDisabled?: boolean;
  actionText?: string;
  additionalContent?: (mission: PickerMission) => React.ReactNode;
  emptyContent?: React.ReactNode;
  /** Locks sibling mission controls while a mutually-exclusive start is in progress. */
  interactionDisabled?: boolean;
  /** Keeps the exact confirmation open and identifies its scoped pending state. */
  pendingMissionId?: string | null;
}

export const MissionPicker: React.FC<MissionPickerProps> = ({
  setting,
  missions,
  disabled = false,
  onMissionSelect,
  dialogTitle,
  dialogDescription,
  actionDisabled = false,
  actionText = "Accept Mission",
  additionalContent,
  emptyContent,
  interactionDisabled = false,
  pendingMissionId = null,
}) => {
  const showArt = usePageArt();
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);

  return (
    <Popover
      open={isPopoverOpen}
      onOpenChange={(open) => {
        if (!open && pendingMissionId) return;
        setIsPopoverOpen(open);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled || interactionDisabled}
          aria-busy={pendingMissionId ? true : undefined}
          className={cn(
            "disabled:cursor-not-allowed disabled:opacity-60",
            !showArt && MISSION_TEXT_TILE_CLASSES,
            disabled || interactionDisabled ? "grayscale filter" : MISSION_TILE_CLASSES,
          )}
        >
          {showArt && (
            <Image
              alt=""
              className={MISSION_TILE_IMAGE_CLASSES}
              src={setting.image}
              width={256}
              height={256}
            />
          )}
          <p className="font-bold">{setting.name}</p>
          <p>
            {showArt ? (
              `[Select out of ${missions.length} available]`
            ) : (
              <>
                {missions.length} available{missions.length > 0 && " · choose"}
              </>
            )}
          </p>
        </button>
      </PopoverTrigger>
      <PopoverContent>
        {(missions.length === 0 || disabled) && emptyContent}
        <div
          className={cn(
            "grid gap-2",
            showArt ? "grid-cols-3" : "max-h-[50dvh] overflow-y-auto p-1",
          )}
        >
          {missions.map((mission) => {
            const isStartingMission = pendingMissionId === mission.id;
            const isMissionDisabled =
              disabled || (interactionDisabled && !isStartingMission);
            return (
              <AlertDialog
                key={mission.id}
                open={selectedMissionId === mission.id}
                onOpenChange={(open) => {
                  if (!open && isStartingMission) return;
                  setSelectedMissionId(open ? mission.id : null);
                }}
              >
                <AlertDialogTrigger asChild>
                  <button
                    type="button"
                    disabled={isMissionDisabled}
                    className={cn(
                      MISSION_TILE_CLASSES,
                      !showArt && MISSION_TEXT_TILE_CLASSES,
                      "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100 disabled:hover:ring-0",
                    )}
                  >
                    <div className="flex flex-col items-center justify-center">
                      {showArt && (
                        <Image
                          alt=""
                          className={cn("rounded-lg", MISSION_TILE_IMAGE_CLASSES)}
                          src={mission.image || setting.image}
                          width={128}
                          height={128}
                        />
                      )}
                      <p className={cn("text-center font-bold", showArt && "text-xs")}>
                        {mission.name}
                      </p>
                      {additionalContent?.(mission)}
                    </div>
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent aria-busy={isStartingMission}>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {dialogTitle}: {mission.name}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {dialogDescription(mission)}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={isStartingMission}>
                      Cancel
                    </AlertDialogCancel>
                    {actionDisabled || (interactionDisabled && !isStartingMission) ? (
                      <AlertDialogAction disabled>{actionText}</AlertDialogAction>
                    ) : (
                      <AlertDialogAction
                        disabled={isStartingMission}
                        aria-busy={isStartingMission}
                        onClick={(event) => {
                          event.preventDefault();
                          if (isStartingMission) return;
                          void Promise.resolve(onMissionSelect(mission)).then(
                            (started) => {
                              if (started) {
                                setSelectedMissionId(null);
                                setIsPopoverOpen(false);
                              }
                            },
                          );
                        }}
                      >
                        {isStartingMission ? (
                          <>
                            <Loader2
                              className="mr-2 h-4 w-4 animate-spin"
                              aria-hidden
                            />
                            <span role="status" aria-live="polite">
                              Starting
                            </span>
                          </>
                        ) : (
                          actionText
                        )}
                      </AlertDialogAction>
                    )}
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default MissionPicker;

/** Give text-only missions a visible hit area, including unavailable ranks. */
export const MISSION_TEXT_TILE_CLASSES =
  "min-h-12 rounded-lg border bg-card p-3 enabled:hover:bg-accent";

/** Hover and focus affordance shared by Mission Hall and mission picker tiles. */
export const MISSION_TILE_CLASSES =
  "group rounded-lg transition-transform hover:scale-[1.03] hover:cursor-pointer hover:ring-2 hover:ring-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:scale-100";

/** Brightens and lifts the tile art and, unless motion is reduced, grows it while the tile is hovered or focused. */
export const MISSION_TILE_IMAGE_CLASSES =
  "transition duration-300 ease-out group-hover:brightness-110 group-hover:drop-shadow-lg group-focus-visible:brightness-110 group-focus-visible:drop-shadow-lg group-disabled:group-hover:brightness-100 group-disabled:group-hover:drop-shadow-none motion-safe:group-hover:scale-105 motion-safe:group-focus-visible:scale-105 motion-safe:group-disabled:group-hover:scale-100";

type PickerMission = { id: string; name: string; image?: string };
