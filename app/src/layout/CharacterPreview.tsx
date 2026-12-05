"use client";

import { RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCharacterModelSources } from "@/hooks/characterModels";
import { useGameScene } from "@/hooks/game-scene";
import { useSidewaysDrag } from "@/hooks/useSidewaysDrag";
import { characterPreviewAnimation } from "@/libs/characterSprites/actions";
import {
  resolveSpriteAppearance,
  type SpriteUser,
} from "@/libs/characterSprites/appearance";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { cn } from "@/libs/shadui";
import type { CharacterModelProfile } from "@/validators/characterModel";
import type { CharacterPreviewInspection } from "@/validators/characterPlayground";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

/**
 * Preview appearances with the native definitions used in gameplay. Atlas authoring
 * explicitly selects its renderer and catalog for sheet metadata drafts.
 * One renderer serves the component's lifetime: a recipe change keeps the current figure on
 * screen until its replacement loads. Load failures leave the surrounding form usable.
 */
export const CharacterPreview = ({
  user,
  animation: requestedAnimation = "idle",
  className,
  label = "Your ninja",
  catalog,
  appearance,
  allowHeadZoom = false,
  resolution,
  inspection,
  renderer = "model",
  onAnimationDuration,
  modelDrafts,
}: {
  user: SpriteUser;
  catalog?: CharacterCatalog;
  modelDrafts?: ReadonlyMap<string, CharacterModelProfile>;
  appearance?: SpriteAppearance;
  animation?: CharacterAnimationName;
  className?: string;
  label?: string;
  allowHeadZoom?: boolean;
  /** Defaults to detailed artwork, or gameplay artwork on touch and low-memory devices. */
  resolution?: "gameplay" | "preview";
  inspection?: CharacterPreviewInspection;
  renderer?: "model" | "atlas";
  onAnimationDuration?: (duration: number) => void;
}) => {
  const sources = useCharacterModelSources();
  const drafts = useRef(modelDrafts);
  drafts.current = modelDrafts;
  const animation = characterPreviewAnimation(requestedAnimation);
  const usesModel = renderer === "model";
  const previewCatalog = usesModel ? undefined : catalog;
  const animationDuration = useRef(onAnimationDuration);
  animationDuration.current = onAnimationDuration;
  const mount = useRef<HTMLDivElement>(null);
  const [retry, setRetry] = useState(0);
  const [rendererAttempt, setRendererAttempt] = useState(0);
  const [focus, setFocus] = useState<"body" | "head">("body");
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [updating, setUpdating] = useState(false);
  const signature = JSON.stringify(appearance ?? resolveSpriteAppearance(user));
  const preview = useGameScene(
    "character-preview",
    mount,
    async (element, signal, onError) => {
      if (usesModel) {
        const { createCharacterModelPreviewScene } = await import(
          "@/libs/rendering/world3d/characterPreview"
        );
        return createCharacterModelPreviewScene({
          mount: element,
          signal,
          onError,
          sources,
          getDrafts: () => drafts.current,
        });
      }
      const { createCharacterPreviewScene } = await import(
        "@/libs/rendering/scenes/characterPreview"
      );
      return createCharacterPreviewScene({
        mount: element,
        signal,
        onError,
        characterResolution: resolution,
      });
    },
    `${usesModel}:${resolution ?? "device"}:${rendererAttempt}`,
  );
  const { scene: sceneRef, isReady } = preview;
  useEffect(() => {
    const scene = sceneRef.current;
    if (!isReady || !scene) return;
    let isCurrent = true;
    setFailed(false);
    setUpdating(true);
    // Loading failures belong to this appearance, so another edit can retry on the same renderer.
    scene
      .show(
        JSON.parse(signature),
        animation,
        previewCatalog,
        allowHeadZoom ? focus : "body",
      )
      .then(
        (result) => {
          if (isCurrent) {
            setReady(true);
            setUpdating(false);
            if (result) animationDuration.current?.(result.duration);
          }
        },
        (cause: unknown) => {
          if (!isCurrent) return;
          reportRendererFailure(cause, { surface: "character-preview", phase: "init" });
          setFailed(true);
          setReady(false);
          setUpdating(false);
        },
      );
    return () => {
      isCurrent = false;
    };
  }, [
    isReady,
    sceneRef,
    signature,
    animation,
    previewCatalog,
    modelDrafts,
    focus,
    allowHeadZoom,
    retry,
    usesModel,
  ]);
  useEffect(() => {
    if (isReady) sceneRef.current?.setInspection(inspection);
  }, [isReady, sceneRef, inspection]);
  const error = preview.error || failed;
  const retryPreview = () => {
    if (preview.error) setRendererAttempt((value) => value + 1);
    else setRetry((value) => value + 1);
  };
  const turn = (steps: number) => sceneRef.current?.rotate(steps);
  const dragHandlers = useSidewaysDrag({
    isEnabled: !!bare && ready && !error && !inspection,
    stepPx: TURN_STEP_PX,
    // The facings run so that the character's front follows the pointer.
    onSteps: turn,
  });
  if (bare) {
    return (
      <figure className="relative flex flex-col items-center">
        <div
          {...dragHandlers}
          className={cn(
            // Vertical swipes stay with the page; only sideways ones turn the character.
            "relative touch-pan-y select-none",
            ready && !error && "cursor-grab active:cursor-grabbing",
            className,
          )}
        >
          {/* On dark panels a faint light behind dark clothes keeps the figure readable. */}
          <span
            aria-hidden
            className="pointer-events-none absolute -inset-x-[45%] -inset-y-[6%] hidden bg-[radial-gradient(closest-side,hsl(var(--muted-foreground)/0.32),transparent)] dark:block"
          />
          {/* A soft shadow on the ground; the artwork itself has none. */}
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-[4%] left-1/2 h-[9%] w-[110%] -translate-x-1/2 bg-[radial-gradient(closest-side,rgb(0_0_0/0.28),transparent)] dark:bg-[radial-gradient(closest-side,rgb(0_0_0/0.6),transparent)]"
          />
          {/* The renderer leaves room around the pose for every facing. That room spills
              over the box evenly, so the box has the size of the figure. */}
          <div
            ref={mount}
            className="pointer-events-none absolute top-1/2 left-1/2 aspect-[4/5] h-[136%] -translate-x-1/2 -translate-y-1/2 [&>canvas]:!h-auto [&>canvas]:!w-full"
            role="img"
            aria-label={`Animated appearance: ${label}`}
            aria-busy={!error && (!ready || updating)}
          />
          <figcaption
            role="status"
            className={cn(
              "text-muted-foreground text-scaled-11/14 absolute inset-0 flex flex-col items-center justify-center gap-[6px] text-center",
              ready && !error && "sr-only",
            )}
          >
            {error ? "Character unavailable" : ready ? label : "Loading…"}
            {error && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-scaled-12 h-[32px] rounded-[8px] px-[10px] pointer-coarse:h-[44px]"
                aria-label="Retry preview"
                onClick={retryPreview}
              >
                Retry
              </Button>
            )}
          </figcaption>
        </div>
        {!inspection && !error && (
          <button
            type="button"
            aria-label="Turn character"
            title="Turn character: click, drag it sideways, or use the arrow keys"
            disabled={!ready}
            onClick={() => turn(1)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              turn(event.key === "ArrowRight" ? 1 : -1);
            }}
            className={cn(
              "text-muted-foreground hover:text-foreground focus-visible:ring-ring text-scaled-12 flex cursor-pointer items-center justify-center gap-[5px] rounded-full outline-none focus-visible:ring-2 disabled:cursor-default disabled:opacity-50",
              // Fingers drag the character; there the button serves keyboards and screen
              // readers and appears once focused.
              "not-any-pointer-fine:sr-only not-any-pointer-fine:focus-visible:not-sr-only",
              bare === "small"
                ? "absolute top-[2px] -right-[2px] z-10 h-[24px] w-[24px]"
                : "mt-[8px] h-[24px] px-[8px]",
            )}
          >
            <RotateCw className="h-[13px] w-[13px]" aria-hidden />
            {bare === "large" && "Turn"}
          </button>
        )}
      </figure>
    );
  }
  return (
    <figure className={cn("mx-auto w-64 max-w-full text-center", className)}>
      {/* Keep the portrait fitted when renderer density changes write inline pixel sizes. */}
      <div
        ref={mount}
        className="aspect-[4/5] w-full overflow-hidden rounded-lg bg-black/10 [&>canvas]:!h-auto [&>canvas]:!w-full"
        role="img"
        aria-label={`Animated appearance: ${label}`}
        aria-busy={!error && (!ready || updating)}
      />
      {/* The rotate control sits below the figure so it never covers the character. */}
      <div
        className={cn(
          "mt-1 flex flex-wrap items-center justify-center gap-2",
          error && "flex-col",
        )}
      >
        <figcaption
          className={cn(
            "text-muted-foreground flex min-h-6 min-w-0 items-center text-sm",
            (error || !ready) && "w-full justify-center",
          )}
          role="status"
        >
          {error
            ? "Character preview unavailable. You can continue editing."
            : ready && updating
              ? "Updating preview…"
              : ready
                ? label
                : "Loading character preview…"}
        </figcaption>
        {error && (
          <Button type="button" variant="outline" size="sm" onClick={retryPreview}>
            Retry preview
          </Button>
        )}
        {allowHeadZoom && !error && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0 px-2"
            disabled={!isReady || !!error}
            aria-pressed={focus === "head"}
            onClick={() => setFocus(focus === "head" ? "body" : "head")}
          >
            {focus === "head" ? "Full body" : "Face"}
          </Button>
        )}
        {!inspection && !error && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label="Rotate character preview"
            hoverText="Rotate preview"
            disabled={!ready || error}
            onClick={() => sceneRef.current?.rotate()}
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>
    </figure>
  );
};

/** A sideways drag turns a bare character by one of its six facings per this distance. */
const TURN_STEP_PX = 24;

/** Readable pose names shared by character previews and staff editors. */
export const characterAnimationLabels: Record<CharacterAnimationName, string> = {
  stand: "Standing",
  idle: "Idle",
  combat: "Combat stance",
  walk: "Walking",
  slash: "Melee attack",
  thrust: "Thrust attack",
  spellcast: "Cast spell",
  shoot: "Shoot bow",
  hurt: "Take damage",
  punch: "Punch",
  throw: "Throw",
  crossbow: "Fire crossbow",
  block: "Block",
  die: "Fall",
};
