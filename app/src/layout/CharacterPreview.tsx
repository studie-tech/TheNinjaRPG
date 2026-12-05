"use client";

import { RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCharacterModelSources } from "@/hooks/characterModels";
import { useGameScene } from "@/hooks/game-scene";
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (preview.error) setRendererAttempt((value) => value + 1);
              else setRetry((value) => value + 1);
            }}
          >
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
