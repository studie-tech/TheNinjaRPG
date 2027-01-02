"use client";
import "../styles/mission-encounter.css";

import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import dynamic from "next/dynamic";
import { createContext, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useNavigationRouter } from "@/hooks/navigation";
import { WorldLoader } from "@/layout/Loader";
import {
  missionEncounterAtom,
  missionPanelAtom,
  type ResidentVisit,
  selectMissionAtom,
} from "@/libs/quest/missionEncounter";
import type { TutorialStepConfig } from "@/libs/tutorialSteps";
import { visitScene } from "@/libs/tutorialWay";
import {
  ScreenDismissContext,
  type ScreenDismissGuard,
} from "@/screens/ScreenNavigationContext";
import { useActiveLayout } from "@/utils/LayoutContext";
import { usePublicPathname } from "@/utils/routing";

const TravelScreen = dynamic(
  () => import("@/screens/travel/TravelScreen").then((m) => m.TravelScreen),
  { ssr: false },
);

/** Only a management panel away from Travel needs a temporary map for a conversation. */
export function useVillageMeeting(title: string) {
  const [stage, setStage] = useAtom(missionEncounterAtom);
  const focus = useSetAtom(selectMissionAtom);
  const store = useStore();
  const currentPanel = useAtomValue(missionPanelAtom);
  const [panel, setPanel] = useState<symbol>();
  const world = useActiveLayout() === "sector";
  const onTravel = usePublicPathname() === "/travel";
  const router = useNavigationRouter();

  // Back can unmount the panel without dismissing its dialog. Leave any newer visit alone.
  useEffect(() => {
    if (!panel) return;
    return () => {
      if (store.get(missionPanelAtom) === panel) setStage(null);
    };
  }, [panel, store, setStage]);
  if (panel && currentPanel !== panel) setPanel(undefined);
  const temporary = !world && !onTravel;
  const showMap = (owner?: symbol) => {
    if (onTravel) return;
    if (world) void router.push("/travel");
    else setPanel(owner);
  };
  const openVisit = (visit: ResidentVisit, closeUpdate?: () => void) => {
    const next: ResidentVisit = temporary
      ? {
          ...visit,
          panel: Symbol(),
          returnToCard: visit.selection?.letter ? true : undefined,
        }
      : visit;
    setStage(next);
    if (onTravel) closeUpdate?.();
    showMap(next.panel);
  };
  const openMeeting = (
    questId: string | undefined,
    next: "offer" | "briefing" | "resume",
  ) => {
    const owner = temporary ? Symbol() : undefined;
    focus(questId, next, undefined, owner);
    showMap(owner);
  };
  const viewport = !world && panel && stage && (
    <MeetingDialog
      title={title}
      onClose={() => {
        if (store.get(missionPanelAtom) === panel)
          setStage((current) => (current === stage ? null : current));
      }}
    >
      <TravelScreen immersive />
    </MeetingDialog>
  );
  return { openMeeting, openVisit, viewport, isMeetingOpen: !!stage };
}

/** Only an embedded Travel page lends its existing canvas to a dialog. */
export const TravelSurfaceContext = createContext<HTMLDivElement | null>(null);

const StorySector = dynamic(
  () => import("@/layout/Sector").then((m) => m.StorySector),
  { ssr: false },
);

/** Mount travel only for an available reply, never for a journal summary or a past turn. */
export function StoryMeeting({
  step,
  sector,
  children,
}: {
  step: TutorialStepConfig;
  sector: number;
  children: ReactNode;
}) {
  const [mode, setMode] = useState<"live" | "closed" | "read">("live");
  const pathname = usePublicPathname();
  const world = useActiveLayout() === "sector";
  const visit = step.worldVisit;
  if (world || !visit || pathname !== visit.page) return children;
  if (mode === "read") return children;
  if (mode === "closed")
    return (
      <>
        <Button
          id="tutorial-dialog-options"
          variant="outline"
          className="w-full"
          onClick={() => setMode("live")}
        >
          Resume conversation
        </Button>
        <Button variant="link" onClick={() => setMode("read")}>
          Read and answer here
        </Button>
      </>
    );
  return (
    <MeetingDialog title={step.title} onClose={() => setMode("closed")}>
      <div data-travel-viewport="" className="story-visit h-full" data-mission-scene="">
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2">
          <WorldLoader />
          <Button
            variant="link"
            className="text-amber-100"
            onClick={() => setMode("read")}
          >
            Read and answer here
          </Button>
        </div>
        <StorySector step={visitScene(step, visit, sector)} sector={sector} />
      </div>
    </MeetingDialog>
  );
}

/** Building visits and conversations on Travel share the same accessible, bounded viewport. */
export function MeetingDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dismissGuard = useRef<ScreenDismissGuard | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open) return;
        if (dismissGuard.current) dismissGuard.current(onClose);
        else onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="mission-viewport block h-dvh overflow-hidden border-amber-200/50 bg-slate-950 p-0 text-white sm:h-[min(82dvh,720px)] md:max-w-[min(94vw,1120px)]"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <ScreenDismissContext value={dismissGuard}>{children}</ScreenDismissContext>
      </DialogContent>
    </Dialog>
  );
}
