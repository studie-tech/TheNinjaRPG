"use client";
import "../styles/mission-encounter.css";

import { useAtom, useSetAtom } from "jotai";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useNavigationRouter } from "@/hooks/navigation";
import {
  missionEncounterAtom,
  type ResidentVisit,
  selectMissionAtom,
} from "@/libs/quest/missionEncounter";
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
  const [openedHere, setOpenedHere] = useState<{ letter?: ResidentVisit }>();
  const letter = openedHere?.letter;
  const world = useActiveLayout() === "sector";
  const onTravel = usePublicPathname() === "/travel";
  const router = useNavigationRouter();

  // Back can unmount the panel without dismissing its dialog. Leave any newer visit alone.
  useEffect(() => {
    if (!letter) return;
    return () => setStage((current) => (current === letter ? null : current));
  }, [letter, setStage]);
  if (openedHere && (!stage || (letter && letter !== stage))) setOpenedHere(undefined);
  const showMap = (visit?: ResidentVisit) => {
    if (onTravel) return;
    if (world) void router.push("/travel");
    else setOpenedHere({ letter: visit?.selection?.letter ? visit : undefined });
  };
  const openVisit = (visit: ResidentVisit, closeUpdate?: () => void) => {
    const next: ResidentVisit =
      !world && !onTravel && visit.selection?.letter
        ? { ...visit, returnToCard: true }
        : visit;
    setStage(next);
    if (onTravel) closeUpdate?.();
    showMap(next);
  };
  const openMeeting = (
    questId: string | undefined,
    next: "offer" | "briefing" | "resume",
  ) => {
    focus(questId, next);
    showMap();
  };
  const viewport = !world && openedHere && stage && (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) setStage((current) => (current === stage ? null : current));
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="mission-viewport block h-dvh overflow-hidden border-amber-200/50 bg-slate-950 p-0 text-white sm:h-[min(82dvh,720px)] md:max-w-[min(94vw,1120px)]"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <TravelScreen immersive />
      </DialogContent>
    </Dialog>
  );
  return { openMeeting, openVisit, viewport, isMeetingOpen: !!stage };
}
