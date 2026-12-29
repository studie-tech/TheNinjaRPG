"use client";
import "../styles/mission-encounter.css";

import { useAtom, useSetAtom } from "jotai";
import dynamic from "next/dynamic";
import { useState } from "react";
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
  const [openedHere, setOpenedHere] = useState(false);
  const world = useActiveLayout() === "sector";
  const router = useNavigationRouter();

  if (openedHere && !stage) setOpenedHere(false);
  const showMap = () => {
    if (world) void router.push("/travel");
    else setOpenedHere(true);
  };
  const openVisit = (visit: ResidentVisit) => {
    setStage(visit);
    showMap();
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
        if (!open) setStage(null);
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="mission-viewport block h-[min(82dvh,720px)] overflow-hidden border-amber-200/50 bg-slate-950 p-0 text-white md:max-w-[min(94vw,1120px)]"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <TravelScreen immersive />
      </DialogContent>
    </Dialog>
  );
  return { openMeeting, openVisit, viewport };
}
