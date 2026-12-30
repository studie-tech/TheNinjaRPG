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

const TravelScreen = dynamic(
  () => import("@/screens/travel/TravelScreen").then((m) => m.TravelScreen),
  { ssr: false },
);

/** World players reuse the live sector. Only the management panel that requested a visit mounts a map. */
export function useVillageMeeting(title: string) {
  const [stage, setStage] = useAtom(missionEncounterAtom);
  const focus = useSetAtom(selectMissionAtom);
  const [openedHere, setOpenedHere] = useState<{ letter?: ResidentVisit }>();
  const letter = openedHere?.letter;
  const world = useActiveLayout() === "sector";
  const router = useNavigationRouter();

  // Back can unmount the panel without dismissing its dialog. Leave any newer visit alone.
  useEffect(() => {
    if (!letter) return;
    return () => setStage((current) => (current === letter ? null : current));
  }, [letter, setStage]);
  if (openedHere && (!stage || (letter && letter !== stage))) setOpenedHere(undefined);
  const showMap = (visit?: ResidentVisit) => {
    if (world) void router.push("/travel");
    else setOpenedHere({ letter: visit?.selection?.letter ? visit : undefined });
  };
  const openVisit = (visit: ResidentVisit) => {
    const next: ResidentVisit =
      !world && visit.selection?.letter ? { ...visit, returnToCard: true } : visit;
    setStage(next);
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
