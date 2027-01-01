"use client";

import { Layers, X } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { PortalContainerContext } from "@/components/ui/portal-container";
import { useNavigationRouter } from "@/hooks/navigation";
import { dismissFullscreenStageOnEscape } from "@/hooks/useFullscreenStage";
import {
  MinimizeKessenContext,
  WorldStageContext,
  type WorldStageEscape,
  WorldStageEscapeContext,
} from "@/hooks/useWorldStage";
import Loader from "@/layout/Loader";
import {
  type ScreenDismissGuard,
  ScreenNavigationProvider,
} from "@/screens/ScreenNavigationContext";
import { usePublicPathname } from "@/utils/routing";

const TravelScreen = dynamic(
  () => import("@/screens/travel/TravelScreen").then((module) => module.TravelScreen),
  {
    loading: () => <Loader explanation="Loading travel" />,
  },
);

/** Keep one map session while route-backed screen dialogs open and close. */
export function SectorTravelHost({
  children,
  isGuidedTutorial,
  storyPage,
}: {
  storyPage?: string;
  children: ReactNode;
  isGuidedTutorial: boolean;
}) {
  const pathname = usePublicPathname();
  const router = useNavigationRouter();
  const dismissGuard = useRef<ScreenDismissGuard | null>(null);
  const stageEscape = useRef<WorldStageEscape | null>(null);
  const setStageEscape = useCallback((handler: WorldStageEscape | null) => {
    stageEscape.current = handler;
  }, []);
  const returnFocus = useRef<HTMLElement | null>(null);
  const closeScreen = useCallback(
    () => router.replace("/travel", { scroll: false }),
    [router],
  );
  const [pinnedTable, setPinnedTable] = useState(false);
  const minimizeTable = () => {
    setPinnedTable(true);
    closeScreen();
  };
  const [playing, setPlaying] = useState(false);
  // Keep the address and live sector while the visit is a conversation.
  // The page mounts when the player actually needs its controls.
  const isScreenOpen = pathname !== "/travel" && pathname !== storyPage;
  const staged = isScreenOpen && playing;
  const contentRef = useRef<HTMLDivElement>(null);
  const [pageTarget, setPageTarget] = useState<HTMLDivElement | null>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);

  // Each destination starts at its own heading; query-string filters keep their scroll.
  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
    if (pathname === "/kessen") setPinnedTable(false);
  }, [pathname, staged]);

  return (
    <div className="sector-travel-host">
      {/* Keep map overlays below the page, including the combat transition. */}
      <div className="isolate h-full" inert={isScreenOpen}>
        {!staged && <TravelScreen immersive isInteractive={!isScreenOpen} />}
      </div>
      {pinnedTable && !isScreenOpen && (
        <button
          type="button"
          className="world-glass kessen-return"
          data-map-hud
          onClick={() => router.push("/kessen", { scroll: false })}
          aria-label="Resume Kessen"
        >
          <Layers aria-hidden className="size-6" /> Kessen
        </button>
      )}
      <div
        className="sector-screen-layer"
        data-world-stage={staged || undefined}
        data-sector-screen-layer
      >
        {/* The page dims the world while leaving its navigation interactive. */}
        {isScreenOpen && !staged && (
          <div
            className="sector-screen-backdrop"
            data-sector-screen-backdrop
            aria-hidden="true"
          />
        )}
        <div ref={setPageTarget} className="sector-screen-viewport" />
        <div
          ref={setPortalTarget}
          className="sector-screen-portals"
          data-sector-screen-viewport
        />
      </div>
      <PortalContainerContext value={pageTarget}>
        {pageTarget && portalTarget && (
          <Dialog
            open={isScreenOpen}
            modal={false}
            onOpenChange={(open) => {
              if (open || staged) return;
              if (dismissGuard.current) dismissGuard.current(closeScreen);
              else closeScreen();
            }}
          >
            <DialogContent
              showCloseButton={false}
              role={staged ? "region" : "dialog"}
              className={
                staged ? "world-stage-frame" : "sector-screen-frame top-2 translate-y-0"
              }
              data-guided-tutorial={isGuidedTutorial || undefined}
              onOpenAutoFocus={() => {
                returnFocus.current =
                  document.activeElement instanceof HTMLElement &&
                  document.activeElement !== document.body
                    ? document.activeElement
                    : null;
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                const target = returnFocus.current?.isConnected
                  ? returnFocus.current
                  : document.querySelector<HTMLElement>(
                      "[data-sector-travel-link], .sector-nav-map-controls button",
                    );
                target?.focus({ preventScroll: true });
              }}
              onEscapeKeyDown={(event) => {
                dismissFullscreenStageOnEscape(event, contentRef.current);
                if (staged && !event.defaultPrevented) {
                  // Radix only calls the top layer. Nested panels consume their own Escape.
                  stageEscape.current?.(event);
                  event.preventDefault();
                }
              }}
              onInteractOutside={(event) => {
                // Navigation and tutorial controls stay usable without dismissing the page first.
                if (
                  isGuidedTutorial ||
                  !(event.target instanceof Element) ||
                  !event.target.closest("[data-sector-screen-backdrop]")
                )
                  event.preventDefault();
              }}
            >
              <DialogTitle className="sr-only">Game screen</DialogTitle>
              <DialogDescription className="sr-only">
                {staged ? "Game in progress" : "Close to return to the sector map."}
              </DialogDescription>
              <div
                ref={contentRef}
                className={staged ? "world-scene" : "sector-screen-dialog"}
              >
                <ScreenNavigationProvider
                  onBack={closeScreen}
                  dismissGuard={dismissGuard}
                >
                  <PortalContainerContext value={portalTarget}>
                    <WorldStageContext value={setPlaying}>
                      <WorldStageEscapeContext value={setStageEscape}>
                        <MinimizeKessenContext value={minimizeTable}>
                          {isScreenOpen ? children : null}
                        </MinimizeKessenContext>
                      </WorldStageEscapeContext>
                    </WorldStageContext>
                  </PortalContainerContext>
                </ScreenNavigationProvider>
              </div>
              {!staged && (
                <DialogClose
                  id="tutorial-return-to-sector"
                  className="sector-screen-close"
                  aria-label="Close"
                >
                  <X aria-hidden="true" />
                </DialogClose>
              )}
            </DialogContent>
          </Dialog>
        )}
      </PortalContainerContext>
    </div>
  );
}
