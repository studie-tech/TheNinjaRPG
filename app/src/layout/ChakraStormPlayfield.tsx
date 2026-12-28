"use client";

import { Flame } from "lucide-react";
import {
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { PortalContainerContext } from "@/components/ui/portal-container";
import type { useChakraStormRun } from "@/hooks/useChakraStormRun";
import { useChakraStormSteering } from "@/hooks/useChakraStormSteering";
import { useMinigameStage } from "@/hooks/useMinigameStage";
import type { ChakraStormArena } from "@/layout/ChakraStorm";
import {
  ChakraStormBuild,
  ChakraStormDraft,
  ChakraStormOverlay,
  ChakraStormPaused,
  ChakraStormResults,
  StormLoadout,
} from "@/layout/ChakraStormHud";
import { MiniGameJoystick } from "@/layout/MiniGameJoystick";
import { getPlayfieldProtection } from "@/layout/MinigameProtection";
import { ScenePanel } from "@/layout/ScenePanel";
import type { CsStage } from "@/libs/chakraStorm/content";
import type { ChakraStormSceneView } from "@/libs/rendering/scenes/chakraStorm";
import { cn } from "@/libs/shadui";

type ArenaProps = ComponentProps<typeof ChakraStormArena>;

/**
 * A Chakra Storm run on screen: the battlefield with its meters, the draft and the
 * results, and the hero's build beside it on wide screens or below it on tall ones.
 * The hero walks with WASD or the arrow keys, or by dragging anywhere on the field.
 */
export const ChakraStormPlayfield = (props: {
  run: ReturnType<typeof useChakraStormRun>;
  Arena: ComponentType<ArenaProps>;
  appearance: ArenaProps["appearance"];
  sfxOn: boolean;
  onSound?: (enabled: boolean) => void;
  playSound: ArenaProps["playSound"];
  /** Start a run in a region, keeping the lobby's choice in step. */
  onScout: (stage: CsStage) => void;
  /** Shown under the results, such as an invitation to sign in. */
  resultsFooter?: ReactNode;
}) => {
  const { run } = props;
  const { setMove, setPaused, act, getSession, advance } = run;
  const hud = run.hud;
  const playing = run.phase === "playing" && hud;

  // Interrupt a drag while the pause menu or an art choice owns the field.
  const [inspecting, setInspecting] = useState(false);
  const paused = run.paused || inspecting;
  const steering = Boolean(playing && !hud.draft && !paused);
  const {
    stickView,
    handlers: stickHandlers,
    alignMovement,
    getTurn,
  } = useChakraStormSteering({
    playing: run.phase === "playing",
    steering,
    paused,
    setMove,
    setPaused,
  });

  const onFrame = useCallback(
    (delta: number, yaw: number) => {
      alignMovement(yaw);
      advance(delta);
    },
    [alignMovement, advance],
  );

  // The renderer asks for this every frame, so it refills one object.
  const view = useRef<ChakraStormSceneView>({ state: null, pending: 0 });
  const getView = useCallback((): ChakraStormSceneView => {
    const current = getSession();
    view.current.state = current?.state ?? null;
    view.current.turn = steering ? getTurn() : 0;
    view.current.pending = current?.pending ?? 0;
    return view.current;
  }, [getSession, steering, getTurn]);
  const { playSound } = props;
  // Milestones the simulation has no event for carry their own fanfare.
  const { announcement } = run;
  // Changing volume or unmuting must not replay an announcement already on screen.
  const announce = useEffectEvent(() => {
    if (announcement?.sound) playSound(announcement.sound, 0.75);
  });
  useEffect(() => {
    announce();
  }, [announcement]);
  const onPick = useCallback(
    (index: number) => {
      playSound("airy", 0.4);
      act(["pick", index]);
    },
    [act, playSound],
  );
  const onReroll = useCallback(() => {
    playSound("shimmer", 0.35);
    act(["reroll"]);
  }, [act, playSound]);
  const onSkip = useCallback(() => act(["skip"]), [act]);

  const {
    setStageElement,
    element: stageElement,
    isFullscreen,
    toggle: toggleFullscreen,
    fill,
    isWorld,
  } = useMinigameStage(run.runId);
  const protection = getPlayfieldProtection(run.protection, isWorld);
  const { Arena } = props;

  const panel = hud && (
    <ChakraStormBuild
      hud={hud}
      className={cn(
        fill &&
          !isWorld &&
          "min-h-0 overflow-y-auto landscape:w-[clamp(16rem,32vw,26rem)] landscape:flex-none",
      )}
    />
  );
  return (
    <div
      ref={setStageElement}
      className={cn(
        // Dragging to steer must never start a text selection, whatever opens under
        // the pointer mid-drag, and a long press must not open the touch callout.
        "@container flex flex-col gap-1.5 p-1.5 select-none [-webkit-touch-callout:none]",
        fill && "h-full",
        isFullscreen &&
          "bg-background fixed inset-0 z-[100] pt-[max(0.375rem,env(safe-area-inset-top))] pb-[max(0.375rem,env(safe-area-inset-bottom))]",
      )}
    >
      <PortalContainerContext.Provider value={isFullscreen ? stageElement : null}>
        {protection.header}
        <div
          className={
            fill
              ? "flex min-h-0 flex-1 flex-col gap-1.5 landscape:flex-row"
              : "contents"
          }
        >
          <div
            data-arena
            className={cn(
              "relative overflow-hidden rounded-lg bg-black",
              fill
                ? "min-h-0 min-w-0 flex-1 basis-0 portrait:min-h-[60dvh]"
                : "aspect-[4/5] max-h-[78vh] min-h-[340px] w-full @xl:aspect-[4/3]",
            )}
          >
            <div
              className="absolute inset-0 touch-none"
              {...(steering ? stickHandlers : {})}
            >
              {run.runId && (
                <Arena
                  runId={run.runId}
                  stage={hud?.config.stage ?? "horizon"}
                  appearance={props.appearance}
                  onFrame={onFrame}
                  playSound={props.playSound}
                  getView={getView}
                  paused={paused}
                />
              )}
              {steering && stickView && <MiniGameJoystick {...stickView} />}
            </div>
            {playing && (
              <ChakraStormOverlay
                hud={hud}
                paused={run.paused}
                soundOn={props.sfxOn}
                isFullscreen={isFullscreen}
                announcement={run.announcement}
                goal={run.goal}
                record={run.record}
                onPause={setPaused}
                onSound={props.onSound}
                onFullscreen={isWorld ? undefined : toggleFullscreen}
              />
            )}
            {playing && hud.tick < 100 && !stickView && (
              <p
                data-storm-hint
                className="pointer-events-none absolute inset-x-0 bottom-3 z-10 text-center text-base font-semibold text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]"
              >
                <span className="pointer-coarse:hidden">
                  WASD, arrows or drag to move · Right-drag or Q/E to turn · Scroll to
                  zoom
                </span>
                <span className="pointer-fine:hidden">
                  Drag to move · Two fingers to turn · Pinch to zoom
                </span>
              </p>
            )}
            {playing && (
              <ChakraStormDraft
                hud={hud}
                onPick={onPick}
                onReroll={onReroll}
                onSkip={onSkip}
              />
            )}
            {playing && run.paused && !hud.draft && (
              <ChakraStormPaused
                hud={hud}
                goal={run.goal}
                record={run.record}
                onGiveUp={() => act(["quit"])}
                onResume={() => setPaused(false)}
              />
            )}
            {run.phase === "over" && run.outcome && (
              <ChakraStormResults
                outcome={run.outcome}
                goal={run.goal}
                footer={props.resultsFooter}
                onAgain={() => {
                  const outcome = run.outcome;
                  if (!outcome) return;
                  // A challenge starts again from its objective, which the server checks.
                  if (outcome.challenge)
                    void run.start(outcome.stage, outcome.challenge);
                  else props.onScout(outcome.stage);
                }}
                onScout={props.onScout}
                onLeave={run.leave}
                onRetry={() => void run.retryClaim()}
              />
            )}
          </div>
          {isWorld
            ? playing &&
              !run.paused &&
              !hud.draft && (
                <div className="storm-arts" data-map-hud>
                  <ScenePanel
                    onInspect={setInspecting}
                    icon={Flame}
                    label="Build"
                    trigger={<StormLoadout hud={hud} />}
                  >
                    {protection.panel}
                    {panel}
                  </ScenePanel>
                </div>
              )
            : panel}
        </div>
      </PortalContainerContext.Provider>
    </div>
  );
};
