"use client";

import { Crosshair, EyeOff, Navigation, Star, Target, Wind } from "lucide-react";
import {
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { PortalContainerContext } from "@/components/ui/portal-container";
import { SB_REGION_IMAGE_URLS } from "@/drizzle/constants";
import { useChakraStormSteering } from "@/hooks/useChakraStormSteering";
import { useFullscreenStage } from "@/hooks/useFullscreenStage";
import type { SilentBladeHud, SilentBladeRun } from "@/hooks/useSilentBladeRun";
import Image from "@/layout/Image";
import { MiniGameJoystick } from "@/layout/MiniGameJoystick";
import { PageArt } from "@/layout/PageArt";
import type { SilentBladeArena } from "@/layout/SilentBlade";
import {
  SB_GUARD_ICONS,
  SB_STAR_INFO,
  SbModifierList,
  SilentBladeBriefing,
  SilentBladeOverlay,
  SilentBladePaused,
  SilentBladeResults,
  SmokeButton,
  sbContractName,
} from "@/layout/SilentBladeHud";
import type { SilentBladeSceneView } from "@/libs/rendering/scenes/silentBlade";
import { cn } from "@/libs/shadui";
import {
  SB_GUARD_INFO,
  SB_REGION_INFO,
  SB_STARS,
  type SbGuardKind,
} from "@/libs/silentBlade/content";
import { type SbLevelRef, sbLevel } from "@/libs/silentBlade/level";

type ArenaProps = ComponentProps<typeof SilentBladeArena>;

/**
 * A Silent Blade contract on screen: the camp with its meters, the smoke bomb and the
 * results, and the contract's intel beside it on wide screens or below it on tall ones.
 * The infiltrator walks with WASD or the arrow keys, or by dragging anywhere on the camp.
 */
export const SilentBladePlayfield = (props: {
  run: SilentBladeRun;
  Arena: ComponentType<ArenaProps>;
  appearance: ArenaProps["appearance"];
  sfxOn: boolean;
  onSound?: (enabled: boolean) => void;
  playSound: ArenaProps["playSound"];
  /** Start a contract, keeping the lobby's choice in step. */
  onContract: (level: SbLevelRef) => void;
  /** Host controls that remain above the arena in full screen. */
  stageHeader?: ReactNode;
  /** Shown under the results, such as an invitation to sign in. */
  resultsFooter?: ReactNode;
}) => {
  const { run, playSound } = props;
  const { setMove, setPaused, act, getSession, advance, smoke } = run;
  const hud = run.hud;
  const playing = run.phase === "playing" && hud;

  const steering = Boolean(playing && !run.paused);
  const {
    stickView,
    handlers: stickHandlers,
    alignMovement,
    getTurn,
  } = useChakraStormSteering({
    orbit: true,
    playing: run.phase === "playing",
    steering,
    paused: run.paused,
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
  const view = useRef<SilentBladeSceneView>({
    state: null,
    pending: 0,
    started: false,
  });
  const getView = useCallback((): SilentBladeSceneView => {
    const current = getSession();
    view.current.state = current?.state ?? null;
    view.current.pending = current?.pending ?? 0;
    view.current.started = current?.started ?? false;
    view.current.turn = steering ? getTurn() : 0;
    return view.current;
  }, [getSession, steering, getTurn]);

  const {
    setStageElement,
    element: stageElement,
    isFullscreen,
    toggle: toggleFullscreen,
    exit: exitFullscreen,
  } = useFullscreenStage();
  useEffect(() => {
    if (run.phase === "lobby") exitFullscreen();
  }, [exitFullscreen, run.phase]);
  // Phones and tablets play on the whole screen: a drag on the camp must never scroll
  // the page. Each contract enters once.
  const staged = useRef<string | null>(null);
  useEffect(() => {
    if (!stageElement || !run.runId || staged.current === run.runId) return;
    staged.current = run.runId;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (touch && !isFullscreen) toggleFullscreen();
  }, [isFullscreen, run.runId, stageElement, toggleFullscreen]);
  // Starting a contract plays a short dash once per run; the sound plays only once a run
  // exists.
  const dashed = useRef<string | null>(null);
  useEffect(() => {
    if (!hud?.started || !run.runId || dashed.current === run.runId) return;
    dashed.current = run.runId;
    playSound("dash", 0.3);
  }, [hud?.started, playSound, run.runId]);
  const { Arena } = props;

  return (
    <div
      ref={setStageElement}
      className={cn(
        // Dragging to steer must never start a text selection, and a long press must not
        // open the touch callout.
        "@container flex flex-col gap-1.5 p-1.5 select-none [-webkit-touch-callout:none]",
        isFullscreen &&
          "bg-background fixed inset-0 z-[100] pt-[max(0.375rem,env(safe-area-inset-top))] pb-[max(0.375rem,env(safe-area-inset-bottom))]",
      )}
    >
      <PortalContainerContext.Provider value={isFullscreen ? stageElement : null}>
        {props.stageHeader}
        <div
          className={
            isFullscreen
              ? "flex min-h-0 flex-1 flex-col gap-1.5 landscape:flex-row"
              : "contents"
          }
        >
          <div
            className={cn(
              "relative overflow-hidden rounded-lg bg-black",
              isFullscreen
                ? "min-h-0 min-w-0 flex-1 basis-0 portrait:min-h-[64dvh]"
                : "aspect-[4/5] max-h-[78vh] min-h-[340px] w-full @xl:aspect-[16/10]",
            )}
          >
            <div
              className="absolute inset-0 touch-none"
              {...(steering ? stickHandlers : {})}
            >
              {run.runId && hud && (
                <Arena
                  runId={run.runId}
                  level={hud.config.level}
                  appearance={props.appearance}
                  onFrame={onFrame}
                  playSound={props.playSound}
                  getView={getView}
                  paused={run.paused}
                />
              )}
              {steering && stickView && <MiniGameJoystick {...stickView} />}
            </div>
            {playing && hud.started && (
              <SilentBladeOverlay
                hud={hud}
                paused={run.paused}
                soundOn={props.sfxOn}
                isFullscreen={isFullscreen}
                announcement={run.announcement}
                onPause={setPaused}
                onSound={props.onSound}
                onFullscreen={toggleFullscreen}
              />
            )}
            {playing && !hud.started && !run.paused && (
              <SilentBladeBriefing hud={hud} />
            )}
            {playing &&
              hud.started &&
              !run.paused &&
              !hud.modifiers.includes("emptyPouch") && (
                <SmokeButton count={hud.smokes} onSmoke={smoke} />
              )}
            {playing && run.paused && (
              <SilentBladePaused
                hud={hud}
                onGiveUp={() => act(["quit"])}
                onResume={() => setPaused(false)}
              />
            )}
            {run.phase === "over" && run.outcome && (
              <SilentBladeResults
                outcome={run.outcome}
                footer={props.resultsFooter}
                onAgain={() => {
                  const outcome = run.outcome;
                  if (!outcome) return;
                  // A challenge starts again from its objective, which the server checks.
                  if (outcome.challenge)
                    void run.start(outcome.level, outcome.challenge);
                  else props.onContract(outcome.level);
                }}
                onNext={props.onContract}
                onLeave={run.leave}
                onRetry={() => void run.retryClaim()}
              />
            )}
          </div>
          {hud && (
            <SilentBladeIntel
              hud={hud}
              roomy={isFullscreen}
              className={cn(
                isFullscreen &&
                  "min-h-0 overflow-y-auto landscape:w-[clamp(15rem,28vw,22rem)] landscape:flex-none",
              )}
            />
          )}
        </div>
      </PortalContainerContext.Provider>
    </div>
  );
};

/**
 * The contract's intel in one card: the stars it offers, who guards the camp, and how
 * to stay unseen. Beside the camp in a landscape full screen, below it otherwise.
 */
const SilentBladeIntel = (props: {
  hud: SilentBladeHud;
  /** In full screen the panel has room for the region's painting. */
  roomy?: boolean;
  className?: string;
}) => {
  const { hud } = props;
  const level = sbLevel(hud.config.level);
  const kinds = new Map<SbGuardKind, { count: number; targets: number }>();
  for (const guard of level.guards) {
    const entry = kinds.get(guard.kind) ?? { count: 0, targets: 0 };
    entry.count++;
    if (guard.target) entry.targets++;
    kinds.set(guard.kind, entry);
  }
  return (
    <div className={cn("@container", props.className)}>
      <div className={cn("bg-card space-y-2 rounded-lg border p-2", "text-sm")}>
        {props.roomy && (
          <div className="relative h-20 overflow-hidden rounded-md bg-slate-800">
            <PageArt>
              <Image
                src={SB_REGION_IMAGE_URLS[hud.region]}
                alt=""
                width={480}
                height={320}
                className="h-full w-full object-cover"
              />
            </PageArt>
            <span className="absolute inset-0 bg-gradient-to-t from-black/85 to-transparent" />
            <span className="absolute right-2 bottom-1.5 left-2 text-white">
              <span className="block text-sm font-semibold text-white/80">
                {SB_REGION_INFO[hud.region].band}
              </span>
              <span className="block text-lg leading-tight font-black">
                {sbContractName(hud.config.level)}
              </span>
            </span>
          </div>
        )}
        <ul className="flex flex-wrap gap-1.5" aria-label="Stars">
          {SB_STARS.map((star) => (
            <li
              key={star}
              className="flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-0.5"
            >
              <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />
              <span className="font-semibold">{SB_STAR_INFO[star].label}</span>
              <span className="text-muted-foreground">
                {SB_STAR_INFO[star].hint(hud.par)}
              </span>
            </li>
          ))}
        </ul>
        {hud.config.level.kind === "elusive" && (
          <p className="flex items-start gap-1.5 font-semibold text-rose-700 dark:text-rose-300">
            <Target className="mt-0.5 h-4 w-4 shrink-0" />
            One attempt this week: the captain flees the moment anyone raises the alarm.
          </p>
        )}
        <SbModifierList
          title={
            hud.config.level.kind === "heat"
              ? `Heat ${hud.config.level.heat} rules`
              : "This week's rules"
          }
          modifiers={hud.modifiers}
          deadline={hud.deadline}
        />
        {/* Two columns once each gets about 200px; one in a narrow side panel. */}
        <div className="grid gap-2 @[34rem]:grid-cols-2">
          <ul className="space-y-1" aria-label="In the camp">
            {[...kinds.entries()].map(([kind, entry]) => {
              const info = SB_GUARD_INFO[kind];
              const Icon = SB_GUARD_ICONS[kind];
              return (
                <li key={kind} className="flex items-start gap-1.5">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="min-w-0">
                    <span className="font-semibold">
                      {entry.count}{" "}
                      {(entry.count === 1 ? info.name : info.plural).toLowerCase()}
                    </span>
                    {entry.targets > 0 && (
                      <span className="text-red-600 dark:text-red-400">
                        {" "}
                        · {entry.targets} marked
                      </span>
                    )}
                    <span className="text-muted-foreground"> · {GUARD_TIPS[kind]}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <ul className="space-y-1" aria-label="How to stay unseen">
            <li className="flex items-start gap-1.5">
              <Crosshair className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
              Walk into a marked outlaw from outside its cone to take it down.
            </li>
            {!hud.modifiers.includes("thinBrush") && (
              <li className="flex items-start gap-1.5">
                <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" />
                Stand still in a bush and only an outlaw beside you can see you.
              </li>
            )}
            {!hud.modifiers.includes("emptyPouch") && (
              <li className="flex items-start gap-1.5">
                <Wind className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Smoke
                  <span className="[@media(pointer:coarse)]:hidden"> (Space)</span>{" "}
                  blinds and dazes everyone in its cloud.
                </span>
              </li>
            )}
            <li className="flex items-start gap-1.5">
              <Navigation className="mt-0.5 h-4 w-4 shrink-0 rotate-90 text-red-500" />
              Red arrows at the edge point to targets out of view, gold ones to coin
              pouches.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};

const GUARD_TIPS: Record<SbGuardKind, string> = {
  watchman: "walks a patrol and glances aside at each stop",
  sentry: "stands watch, sweeping side to side",
  hound: "notices you up close and runs fast",
  captain: "keen-eyed; only a strike from behind works",
};
