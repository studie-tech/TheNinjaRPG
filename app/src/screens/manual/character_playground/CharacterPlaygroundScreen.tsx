"use client";

import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Redo2,
  Share2,
  Undo2,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCharacterDesigns } from "@/hooks/characterModels";
import { useLocalStorage } from "@/hooks/localstorage";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useRequireRole } from "@/hooks/useRequireRole";
import { useVisualEffects } from "@/hooks/visual-effects";
import { CharacterPreview, characterAnimationLabels } from "@/layout/CharacterPreview";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import { visibleSpriteLayers } from "@/libs/characterSprites/catalog";
import {
  type CharacterDesignConfig,
  characterDesignColors,
  characterDesignName as wardrobeName,
} from "@/libs/characterSprites/designs";
import {
  changePlaygroundBody,
  characterPlaygroundAppearance,
  characterRecipeByteLimit,
  defaultCharacterPlaygroundRecipe,
  parseCharacterPlaygroundRecipe,
  wearCharacterDesign,
} from "@/libs/characterSprites/playground";
import { cn } from "@/libs/shadui";
import { canPlaySpriteAnimations } from "@/libs/visualEffects";
import { CharacterWardrobe } from "@/screens/manual/character_playground/CharacterWardrobe";
import { moveItem } from "@/utils/array";
import { downloadBlob } from "@/utils/dom";
import { canChangeContent } from "@/utils/permissions";
import type { CharacterPlaygroundRecipe } from "@/validators/characterPlayground";
import { characterPlaygroundRecipeValidator } from "@/validators/characterPlayground";
import {
  characterAnimationNames,
  characterBodyStyles,
} from "@/validators/characterSprites";

type Recipe = CharacterPlaygroundRecipe;

/** Staff-only wardrobe drafts use the game renderer without changing character or item data. */
export function CharacterPlaygroundScreen() {
  const { hasAccess, userData } = useRequireRole(canChangeContent);
  if (!userData || !hasAccess)
    return <Loader explanation="Checking character playground access" />;
  return <CharacterPlayground key={userData.userId} userId={userData.userId} />;
}

function CharacterPlayground({ userId }: { userId: string }) {
  const designs = useCharacterDesigns();
  const [storedRecipe, storeRecipe] = useLocalStorage<Recipe>(
    `character-playground:${userId}`,
    defaultCharacterPlaygroundRecipe(),
  );
  const [draft, setDraft] = useState<{
    recipe: Recipe;
    past: Recipe[];
    future: Recipe[];
  }>(() => ({
    recipe:
      characterPlaygroundRecipeValidator.safeParse(storedRecipe).data ??
      defaultCharacterPlaygroundRecipe(),
    past: [],
    future: [],
  }));
  const { recipe } = draft;
  // Shell changes can remount this screen; retain the bounded look, not its playback clock or undo history.
  useEffect(() => storeRecipe(recipe), [recipe, storeRecipe]);
  const [selected, setSelected] = useState("hair");
  const [stackPieces, setStackPieces] = useState(false);
  const [autoPlay, setAutoPlay] = useState(true);
  const [time, setTime] = useState(0);
  const [clip, setClip] = useState<{
    animation: Recipe["animation"];
    duration: number;
  }>();
  const duration = clip?.animation === recipe.animation ? clip.duration : 0;
  const [origin, setOrigin] = useState(0);
  const isFall = recipe.animation === "die";
  const { visualEffects } = useVisualEffects();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const motionEnabled = canPlaySpriteAnimations(visualEffects, reducedMotion);
  const canPlay = motionEnabled && duration > 0;
  // Hold the final pose without disabling autoplay for the next motion.
  const playing = canPlay && autoPlay && !(isFall && time >= duration);
  useEffect(() => {
    // Re-enabling motion must not count time spent still toward a fall.
    if (!motionEnabled) setAutoPlay(false);
  }, [motionEnabled]);
  useEffect(() => {
    if (!playing || !isFall) return;
    const remaining = origin + duration * 1000 - performance.now();
    const timer = setTimeout(() => setTime(duration), remaining);
    return () => clearTimeout(timer);
  }, [playing, isFall, duration, origin]);
  const [backdrop, setBackdrop] = useState("neutral");
  const [sharing, setSharing] = useState(false);
  const [recipeText, setRecipeText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recipeInput = useRef<HTMLInputElement>(null);
  const [recipeFile, setRecipeFile] = useState<File | null>(null);
  useEffect(() => {
    if (!recipeFile) return;
    let cancelled = false;
    void recipeFile.text().then(
      (text) => {
        if (cancelled) return;
        if (!text.trim()) {
          if (recipeInput.current) recipeInput.current.value = "";
          setError("The file is empty. Choose a saved JSON look.");
        }
        setRecipeText(text);
        setRecipeFile(null);
      },
      () => {
        if (cancelled) return;
        if (recipeInput.current) recipeInput.current.value = "";
        setError("Could not read the file. Choose another file or paste the JSON.");
        setRecipeFile(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [recipeFile]);
  const configs = useMemo(
    () =>
      new Map(
        (designs.data ?? []).map(({ id, characterConfig }) => [id, characterConfig]),
      ),
    [designs.data],
  );
  const catalog = useMemo(() => ({ designs: Object.fromEntries(configs) }), [configs]);
  const appearance = useMemo(() => characterPlaygroundAppearance(recipe), [recipe]);
  const coveredSlots = useMemo(() => {
    const visible = new Set(visibleSpriteLayers(catalog, appearance));
    return appearance.layers
      .filter((layer) => !visible.has(layer))
      .map((layer) => layer.slot!);
  }, [catalog, appearance]);
  const inspection = useMemo(
    () => ({
      direction: recipe.direction,
      playing,
      time: Math.min(time, duration),
      origin,
    }),
    [recipe.direction, playing, time, duration, origin],
  );
  const update = (change: Recipe | ((current: Recipe) => Recipe)) => {
    setDraft((current) => {
      const next = typeof change === "function" ? change(current.recipe) : change;
      return next === current.recipe
        ? current
        : {
            recipe: next,
            past: [...current.past.slice(-29), current.recipe],
            future: [],
          };
    });
    setMessage(null);
  };
  const undo = (redo = false) =>
    setDraft((current) => {
      const stack = redo ? current.future : current.past;
      const next = stack.at(-1);
      if (!next) return current;
      return redo
        ? {
            recipe: next,
            past: [...current.past, current.recipe],
            future: stack.slice(0, -1),
          }
        : {
            recipe: next,
            past: stack.slice(0, -1),
            future: [...current.future, current.recipe],
          };
    });
  const patch = (slot: string, change: Partial<Recipe["layers"][number]>) =>
    update((current) => ({
      ...current,
      layers: current.layers.map((layer) => {
        if (layer.slot === slot)
          return {
            ...layer,
            ...change,
            // Merge channel deltas against current state so rapid edits retain other dyes.
            ...(change.materialColors && {
              materialColors: { ...layer.materialColors, ...change.materialColors },
            }),
          };
        // Face and body use one skin tone, including embedded skin on garments.
        if (
          change.color &&
          ["body", "head"].includes(slot) &&
          ["body", "head"].includes(layer.slot) &&
          configs.has(layer.profile) &&
          characterDesignColors(configs.get(layer.profile)!, [current.body]).includes(
            change.color,
          )
        )
          return { ...layer, color: change.color };
        return layer;
      }),
    }));
  const remove = (slot: string) =>
    update((current) =>
      current.layers.length <= 1
        ? current
        : { ...current, layers: current.layers.filter((layer) => layer.slot !== slot) },
    );
  const wear = (
    design: { id: string; characterConfig: CharacterDesignConfig },
    hand: "left" | "right",
    extraSlot?: string,
  ) => {
    const next = wearCharacterDesign(recipe, design, configs, hand, extraSlot);
    if (next === recipe) {
      setMessage("This look has 32 pieces. Remove a piece before adding another.");
      return;
    }
    update(next);
    setSelected(next.layers.at(-1)!.slot);
  };
  const restart = () => {
    setTime(0);
    setOrigin(performance.now());
  };
  const rotate = (offset: number) => {
    update((current) => {
      const index = facings.findIndex(([value]) => value === current.direction);
      return {
        ...current,
        direction: facings[(index + offset + facings.length) % facings.length]![0],
      };
    });
  };
  const togglePlayback = () => {
    if (playing) {
      const elapsed = Math.max(0, performance.now() - origin) / 1000;
      setTime(
        duration > 0 ? (isFall ? Math.min(elapsed, duration) : elapsed % duration) : 0,
      );
      setAutoPlay(false);
    } else {
      const resume = isFall && time >= duration ? 0 : time;
      setTime(resume);
      setOrigin(performance.now() - resume * 1000);
      setAutoPlay(true);
    }
  };
  const serialized = JSON.stringify(recipe, null, 2);
  const applyRecipe = () => {
    try {
      const imported = parseCharacterPlaygroundRecipe(recipeText, configs);
      update(imported);
      setSelected(imported.layers[0]!.slot);
      restart();
      setError(null);
      setMessage("Look imported");
      setSharing(false);
    } catch (cause) {
      setError(
        cause instanceof SyntaxError
          ? "This file or pasted text is not valid JSON. Use an exported character look."
          : cause instanceof Error
            ? cause.message
            : "Could not load this look.",
      );
    }
  };
  const active = recipe.layers.find((layer) => layer.slot === selected);
  const background = {
    neutral: "",
    light: "[&_[role=img]]:bg-white",
    dark: "[&_[role=img]]:bg-slate-800",
    checker:
      "[&_[role=img]]:bg-[repeating-conic-gradient(#d1d5db_0%_25%,#f3f4f6_0%_50%)] [&_[role=img]]:bg-size-[20px_20px]",
  }[backdrop];
  return (
    <ContentBox
      title="Character playground"
      subtitle="Build a look, try it in motion, share it with the team"
      defaultBackHref="/manual"
    >
      {designs.isPending && <Loader explanation="Loading character wardrobe" />}
      {(designs.error || designs.unavailable > 0) && (
        <div role="alert" className="space-y-2 text-destructive">
          <p>
            {designs.error
              ? "Could not load the character library."
              : "Some wardrobe designs are unavailable."}
          </p>
          <Button variant="outline" onClick={() => void designs.refetch()}>
            Retry library
          </Button>
        </div>
      )}
      {designs.data && (
        <div className="@container">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <p className="text-muted-foreground text-xs">
              Draft only · game items stay unchanged
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!draft.past.length}
                onClick={() => undo()}
              >
                <Undo2 className="mr-1 size-3.5" aria-hidden />
                Undo
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!draft.future.length}
                aria-label="Redo"
                onClick={() => undo(true)}
              >
                <Redo2 className="size-3.5" aria-hidden />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  update(defaultCharacterPlaygroundRecipe());
                  setSelected("hair");
                  restart();
                }}
              >
                Reset
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setSharing(true);
                  setError(null);
                }}
              >
                <Share2 className="mr-1 size-3.5" aria-hidden />
                Share look
              </Button>
            </div>
          </div>
          {message && (
            <p role="status" className="mb-3 text-sm">
              {message}
            </p>
          )}
          {stackPieces && (
            <p role="status" className="mb-3 rounded border p-2 text-sm">
              Extra layering is on. New choices keep the pieces already worn.{" "}
              <button
                type="button"
                className="font-medium underline"
                onClick={() => setStackPieces(false)}
              >
                Return to normal dressing
              </button>
            </p>
          )}
          {/* The classic game column is about 650px: 480px leaves a compact stage beside a three-card wardrobe. */}
          <div className="grid items-start gap-5 @[480px]:grid-cols-[16rem_minmax(0,1fr)]">
            <aside
              aria-label="Your character"
              className="sticky top-14 z-10 min-w-0 rounded-lg border bg-background p-3 shadow-sm @[480px]:top-4"
            >
              <fieldset
                className="mb-3 grid grid-cols-2 gap-2"
                aria-label="Character gender"
              >
                {characterBodyStyles.map((body) => (
                  <Button
                    key={body}
                    type="button"
                    size="sm"
                    variant={recipe.body === body ? "default" : "outline"}
                    aria-pressed={recipe.body === body}
                    onClick={() =>
                      update((current) => changePlaygroundBody(current, body))
                    }
                  >
                    {body === "male" ? "Male" : "Female"}
                  </Button>
                ))}
              </fieldset>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 @[480px]:grid-cols-1">
                <CharacterPreview
                  user={{}}
                  appearance={appearance}
                  animation={recipe.animation}
                  inspection={inspection}
                  onAnimationDuration={(seconds) => {
                    // Start when the selected motion loads. Outfit edits keep its clock.
                    if (clip?.animation === recipe.animation && duration === seconds)
                      return;
                    if (!duration) {
                      if (autoPlay) setTime(0);
                      setOrigin(performance.now());
                    }
                    setClip({ animation: recipe.animation, duration: seconds });
                  }}
                  allowHeadZoom
                  className={cn("w-full max-w-64", background)}
                  label="Your character"
                />
                <div className="min-w-0 space-y-3">
                  <Choice
                    label="Animation"
                    value={recipe.animation}
                    options={characterAnimationNames.map((animation) => [
                      animation,
                      characterAnimationLabels[animation],
                    ])}
                    onChange={(animation) => {
                      update((current) => ({
                        ...current,
                        animation: animation as Recipe["animation"],
                      }));
                      restart();
                    }}
                  />
                  <div>
                    <p className="mb-1 text-center text-muted-foreground text-xs">
                      {
                        facings.find(
                          ([direction]) => direction === recipe.direction,
                        )?.[1]
                      }
                    </p>
                    <div className="flex items-center justify-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Rotate left"
                        onClick={() => rotate(-1)}
                      >
                        <ChevronLeft className="size-4" aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={playing ? "Pause animation" : "Play animation"}
                        aria-pressed={!playing}
                        disabled={!canPlay}
                        onClick={togglePlayback}
                      >
                        {playing ? (
                          <Pause className="size-4" aria-hidden />
                        ) : (
                          <Play className="size-4" aria-hidden />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Rotate right"
                        onClick={() => rotate(1)}
                      >
                        <ChevronRight className="size-4" aria-hidden />
                      </Button>
                    </div>
                  </div>
                  <details>
                    <summary className="cursor-pointer text-center text-xs">
                      Preview settings
                    </summary>
                    <div className="mt-3 space-y-3">
                      <Choice
                        label="Background"
                        value={backdrop}
                        options={[
                          ["neutral", "Neutral"],
                          ["light", "Light"],
                          ["dark", "Dark"],
                          ["checker", "Transparency"],
                        ]}
                        onChange={setBackdrop}
                      />
                      <Label htmlFor="playground-time">
                        {playing
                          ? "Inspect animation"
                          : `${Math.min(time, duration).toFixed(2)} / ${duration.toFixed(2)} seconds`}
                      </Label>
                      <input
                        id="playground-time"
                        aria-label="Animation position"
                        aria-valuetext={`${Math.min(time, duration).toFixed(2)} of ${duration.toFixed(2)} seconds`}
                        type="range"
                        min={0}
                        max={duration}
                        step={0.01}
                        value={Math.min(time, duration)}
                        disabled={!duration}
                        className="w-full accent-primary"
                        onChange={(event) => {
                          setAutoPlay(false);
                          setTime(Number(event.target.value));
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="w-full"
                        disabled={!duration}
                        onClick={restart}
                      >
                        Restart animation
                      </Button>
                    </div>
                  </details>
                </div>
              </div>
            </aside>
            <CharacterWardrobe
              designs={designs.data}
              recipe={recipe}
              coveredSlots={coveredSlots}
              selected={selected}
              onSelect={setSelected}
              onWear={(design, hand) =>
                wear(
                  design,
                  hand,
                  stackPieces ? `extra-${crypto.randomUUID().slice(0, 12)}` : undefined,
                )
              }
              onPatch={patch}
              onRemove={remove}
            />
          </div>
          <details className="mt-5 border-t pt-3">
            <summary className="cursor-pointer text-muted-foreground text-sm">
              Advanced composition · {recipe.layers.length} parts
            </summary>
            <p className="my-3 text-muted-foreground text-xs">
              For unusual combinations: show, hide or reorder individual pieces. Normal
              wardrobe choices handle placement automatically.
            </p>
            <label
              className="mb-3 flex items-center gap-2 text-sm"
              htmlFor="playground-stack"
            >
              <Checkbox
                id="playground-stack"
                checked={stackPieces}
                onCheckedChange={(checked) => setStackPieces(checked === true)}
              />
              Add designs without replacing existing pieces
            </label>
            <fieldset className="space-y-1" aria-label="Character layer list">
              {recipe.layers.map((layer, index) => (
                <div
                  key={layer.slot}
                  className={cn(
                    "flex min-w-0 items-center gap-2 rounded border px-2 py-1",
                    selected === layer.slot && "border-primary",
                  )}
                >
                  <Checkbox
                    aria-label={`Show ${layer.profile}`}
                    checked={layer.enabled}
                    onCheckedChange={(checked) =>
                      patch(layer.slot, { enabled: checked === true })
                    }
                  />
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate py-2 text-left text-sm"
                    aria-pressed={selected === layer.slot}
                    onClick={() => setSelected(layer.slot)}
                  >
                    {wardrobeName(
                      designs.data?.find((design) => design.id === layer.profile)
                        ?.name ?? layer.profile,
                    )}
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${layer.profile} earlier`}
                    disabled={index === 0}
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        layers: moveItem(current.layers, index, -1),
                      }))
                    }
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${layer.profile} later`}
                    disabled={index === recipe.layers.length - 1}
                    onClick={() =>
                      update((current) => ({
                        ...current,
                        layers: moveItem(current.layers, index, 1),
                      }))
                    }
                  >
                    ↓
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={recipe.layers.length <= 1}
                    onClick={() => remove(layer.slot)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </fieldset>
            {active && (
              <div className="mt-3 space-y-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={recipe.layers.length >= 32}
                  onClick={() => {
                    const config = configs.get(active.profile);
                    if (config)
                      wear(
                        { id: active.profile, characterConfig: config },
                        active.mirror ? "left" : "right",
                        `extra-${crypto.randomUUID().slice(0, 12)}`,
                      );
                  }}
                >
                  Duplicate selected piece
                </Button>
                <details>
                  <summary className="cursor-pointer text-sm">
                    Selected piece fields
                  </summary>
                  <pre className="mt-2 overflow-x-auto rounded border p-2 text-xs">
                    {JSON.stringify(
                      {
                        characterProfile: active.profile,
                        characterColor: active.color,
                        characterMaterialColors: active.materialColors ?? null,
                      },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              </div>
            )}
            <p className="mt-3 text-muted-foreground text-xs">
              {designs.data.length} library designs.{" "}
              {coveredSlots.length
                ? `Covered base parts: ${coveredSlots.join(", ")}.`
                : ""}
            </p>
          </details>
        </div>
      )}
      <Dialog
        open={sharing}
        onOpenChange={(open) => {
          setSharing(open);
          if (!open) setRecipeFile(null);
        }}
      >
        <DialogContent className="md:max-w-lg">
          <DialogHeader>
            <DialogTitle>Share this look</DialogTitle>
            <DialogDescription>
              Save the appearance and colors so the team can load the same character.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(serialized).then(
                  () => {
                    setMessage("Look copied");
                    setError(null);
                  },
                  () => setError("Could not copy. Download the look instead."),
                );
              }}
            >
              Copy look
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                downloadBlob(
                  new Blob([serialized], { type: "application/json" }),
                  "character-recipe.json",
                )
              }
            >
              Download look
            </Button>
          </div>
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
          <details>
            <summary className="cursor-pointer text-sm">Import a saved look</summary>
            <div className="mt-3 space-y-2">
              <Label htmlFor="recipe-file">Open a JSON look</Label>
              <Input
                ref={recipeInput}
                id="recipe-file"
                type="file"
                accept="application/json,.json"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (!file) return;
                  setRecipeText("");
                  setMessage(null);
                  if (file.size > characterRecipeByteLimit) {
                    event.currentTarget.value = "";
                    setRecipeFile(null);
                    setError("Character recipes must be at most 64 KB.");
                    return;
                  }
                  setError(null);
                  setRecipeFile(file);
                }}
              />
              <Label htmlFor="character-recipe">
                Paste or review a character recipe
              </Label>
              <Textarea
                id="character-recipe"
                className="min-h-32 font-mono text-xs"
                placeholder="Paste the exported JSON"
                maxLength={characterRecipeByteLimit}
                disabled={!!recipeFile}
                value={recipeText}
                onChange={(event) => {
                  if (recipeInput.current) recipeInput.current.value = "";
                  setRecipeText(event.target.value);
                  setError(null);
                }}
              />
              <Button
                type="button"
                disabled={!!recipeFile || !designs.data || !recipeText.trim()}
                onClick={applyRecipe}
              >
                {recipeFile ? "Reading file…" : "Load look"}
              </Button>
            </div>
          </details>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </ContentBox>
  );
}

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {!options.some(([key]) => key === value) && (
            <SelectItem value={value} disabled>
              {value} (unavailable)
            </SelectItem>
          )}
          {options.map(([key, name]) => (
            <SelectItem key={key} value={key}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
const facings = [
  [0, "Back"],
  [5, "Back right"],
  [3, "Front right"],
  [2, "Front"],
  [1, "Front left"],
  [4, "Back left"],
] as const;
