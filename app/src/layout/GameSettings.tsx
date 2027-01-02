"use client";

import { Loader2, RefreshCw, Settings, Volume2, VolumeX } from "lucide-react";
import { useId, useState } from "react";
import { api } from "@/app/_trpc/client";
import { WorldShortcutEditor } from "@/components/layout/WorldShortcuts";
import { NativeSettingsEntry } from "@/components/native/NativeSettingsEntry";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLocalStorage } from "@/hooks/localstorage";
import { useActivityDock } from "@/hooks/useActivityDock";
import { useSelectGameLayout } from "@/hooks/useGameLayout";
import { useIframeMute } from "@/hooks/useIframeMute";
import {
  useRenderQuality,
  useVisualEffects,
  useWorldDetails,
} from "@/hooks/visual-effects";
import { useDialoguePreference } from "@/layout/DialogueVoice";
import { GameLayoutPicker } from "@/layout/GameLayoutPicker";
import { useGlobalAudio } from "@/layout/GlobalAudioProvider";
import Link from "@/layout/Link";
import { UncontrolledSliderField } from "@/layout/SliderField";
import { isLocalAudioSession, setLocalAudioPreference } from "@/libs/audioPreferences";
import {
  LIGHT_LAYOUT_STORAGE_KEY,
  SWAP_SIDEBARS_STORAGE_KEY,
} from "@/libs/layoutPreference";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import {
  RENDER_QUALITIES,
  type RenderQuality,
  setWorldDetail,
  type VisualEffect,
  WORLD_DETAIL_OPTIONS,
  type WorldDetailKey,
  type WorldDetails,
  worldDetails,
} from "@/libs/visualEffects";
import type { UserWithRelations } from "@/routers/profile";
import { useActiveLayout } from "@/utils/LayoutContext";
import { clamp } from "@/utils/math";
import { safeLocalStorageSetItem } from "@/utils/storage";

/** Audio and preference fields consumed by settings and playback. */
export type GameSettingsUser = Pick<
  NonNullable<UserWithRelations>,
  | "musicOn"
  | "buttonSfxOn"
  | "sfxOn"
  | "village"
  | "isOutlaw"
  | "bloodlineId"
  | "status"
>;

/** The profile page that contains game, profile and account settings. */
export const SETTINGS_HREF = "/profile?tab=edit";

type GameSettingsSection = "all" | "audio" | "display" | "effects";

interface GameSettingsProps {
  onNavigate?: () => void;
  section?: GameSettingsSection;
  userData?: GameSettingsUser | null;
  updateUser?: (data: Partial<UserWithRelations>) => Promise<unknown>;
  trigger?: "audio" | "settings";
  triggerClassName?: string;
}

/**
 * Manage settings through the global audio instance and persisted preferences.
 */
export const useGameSettings = (
  userData?: GameSettingsUser | null,
  updateUser?: GameSettingsProps["updateUser"],
) => {
  // Use the global audio instance
  const {
    audioEnabled,
    setAudioEnabled,
    sfxOn,
    setSfxEnabled: applySfxEnabled,
    buttonSfxOn,
    setButtonSfxOn,
    musicVolume,
    setMusicVolume,
    sfxVolume,
    setSfxVolume,
    requiresInteraction,
  } = useGlobalAudio();

  // Light layout preference state
  const [lightLayout, setLightLayout] = useLocalStorage<boolean>(
    LIGHT_LAYOUT_STORAGE_KEY,
    false,
  );

  // Embedded iframe mute state
  const { isIframesMuted, setIframesMuted } = useIframeMute();

  // Update preferences mutation
  const { mutate: updatePreferences } = api.profile.updatePreferences.useMutation({
    onSuccess: async (result) => {
      if (!result.success) {
        showMutationToast(result);
      }
    },
  });

  const setSfxEnabled = (enabled: boolean) => {
    applySfxEnabled(enabled);
    if (userData && !isLocalAudioSession()) {
      updatePreferences({ sfxOn: enabled });
      if (updateUser) {
        void updateUser({ sfxOn: enabled });
      }
    }
  };

  const setMusicEnabled = async (checked: boolean) => {
    // iOS can leave audio.play() pending; preference saving must not wait for it.
    void setAudioEnabled(checked);
    if (isLocalAudioSession()) return;
    if (userData) {
      updatePreferences({ musicOn: checked });
      if (updateUser) {
        await updateUser({ musicOn: checked });
      }
    } else {
      safeLocalStorageSetItem("musicOn", JSON.stringify(checked));
    }
  };

  return {
    audioEnabled,
    setMusicEnabled,
    sfxOn,
    setSfxEnabled,
    buttonSfxOn,
    setButtonSfxOn,
    musicVolume,
    setMusicVolume,
    sfxVolume,
    setSfxVolume,
    lightLayout,
    setLightLayout,
    isIframesMuted,
    setIframesMuted,
    requiresInteraction,
    updatePreferences,
  };
};

/** Combat adds one tab and remembers its selection separately from the game menu. */
export const GameSettingsContent: React.FC<
  GameSettingsProps & { battle?: React.ReactElement }
> = ({ battle, userData, updateUser, onNavigate, section = "all" }) => {
  const [dialogueOn, setDialogueOn] = useDialoguePreference();
  const {
    audioEnabled,
    setMusicEnabled,
    sfxOn,
    setSfxEnabled,
    buttonSfxOn,
    setButtonSfxOn,
    musicVolume,
    setMusicVolume,
    sfxVolume,
    setSfxVolume,
    lightLayout,
    setLightLayout,
    isIframesMuted,
    setIframesMuted,
    requiresInteraction,
    updatePreferences,
  } = useGameSettings(userData, updateUser);

  const defaultTab = battle ? "battle" : "audio";
  const [settingsTab, setSettingsTab] = useLocalStorage<string>(
    battle ? "combatSettingsTab" : "gameSettingsTab",
    defaultTab,
  );
  const activeSettingsTab = ["audio", "layout", "effects"].includes(settingsTab)
    ? settingsTab
    : defaultTab;

  // Track initial lightLayout value to detect changes
  const [initialLightLayout] = useState<boolean>(lightLayout);
  // Decorative chrome controls follow the rendered shell, including for signed-out visitors.
  const activeLayout = useActiveLayout();
  const isClassicLayout = activeLayout === "default";

  const lightLayoutChanged = isClassicLayout && lightLayout !== initialLightLayout;

  const handleRefreshPage = () => {
    window.location.reload();
  };

  const handleButtonSfxToggle = (checked: boolean) => {
    setButtonSfxOn(checked);
    if (setLocalAudioPreference("buttonSfxOn", checked)) return;
    if (userData) {
      updatePreferences({ buttonSfxOn: checked });
      if (updateUser) {
        void updateUser({ buttonSfxOn: checked });
      }
    } else {
      safeLocalStorageSetItem("buttonSfxOn", JSON.stringify(checked));
    }
  };

  const handleLayoutChange = useSelectGameLayout();

  const sections = {
    audio: (
      <div className="space-y-3 pt-2">
        <div className="divide-border/50 divide-y">
          <SettingsToggle
            label="Music"
            description="Background soundtrack"
            checked={!!audioEnabled}
            onCheckedChange={setMusicEnabled}
          />
          <SettingsToggle
            label="Nindo audio"
            description="Embedded profile audio"
            checked={!isIframesMuted}
            onCheckedChange={(checked) => setIframesMuted(!checked)}
          />
          <SettingsToggle
            label="Game sounds"
            description="Movement, minigames, battles and attack alerts"
            checked={!!sfxOn}
            onCheckedChange={setSfxEnabled}
          />
          {sfxOn && (
            <SettingsToggle
              label="Character voices"
              description="Spoken dialogue in quests and tutorials"
              checked={dialogueOn}
              onCheckedChange={setDialogueOn}
            />
          )}
          <SettingsToggle
            label="Button sounds"
            checked={!!buttonSfxOn}
            onCheckedChange={handleButtonSfxToggle}
          />
        </div>
        <div className="space-y-1">
          <VolumeSlider
            label="Music volume"
            volume={musicVolume}
            onChange={setMusicVolume}
          />
          <VolumeSlider
            label="Effects volume"
            volume={sfxVolume}
            onChange={setSfxVolume}
          />
        </div>
        {requiresInteraction && audioEnabled && (
          <p className="text-muted-foreground text-xs">
            Click anywhere to start audio.
          </p>
        )}
      </div>
    ),
    layout: (
      <div className="space-y-3 pt-2">
        <GameLayoutPicker layout={activeLayout} onLayoutChange={handleLayoutChange} />
        {activeLayout === "sector" ? (
          <WorldShortcutEditor />
        ) : (
          <SidebarSettings>
            {isClassicLayout && (
              <SettingsToggle
                label="Lighter layout"
                checked={!!lightLayout}
                onCheckedChange={setLightLayout}
              />
            )}
          </SidebarSettings>
        )}
        {lightLayoutChanged && (
          <Button
            onClick={handleRefreshPage}
            variant="default"
            size="sm"
            className="w-full"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh to apply
          </Button>
        )}
        <NativeSettingsEntry onNavigate={onNavigate} />
      </div>
    ),
    effects: (
      <div className="space-y-3 pt-2">
        <VisualEffectsSettings />
      </div>
    ),
  };

  if (section !== "all") {
    return sections[section === "display" ? "layout" : section];
  }

  // Scroll each category independently so the tabs stay reachable on short screens.
  const panelClass = battle
    ? "overflow-y-auto overscroll-contain [scrollbar-width:thin]"
    : undefined;
  return (
    <Tabs
      value={activeSettingsTab}
      onValueChange={setSettingsTab}
      className={cn("min-w-0", battle && "flex min-h-0 flex-col")}
    >
      <TabsList
        aria-label={battle ? "Combat settings categories" : "Settings categories"}
        className="shrink-0 flex-nowrap"
      >
        <TabsTrigger value="audio" className="min-h-9 flex-1 px-2 text-xs">
          Audio
        </TabsTrigger>
        <TabsTrigger value="layout" className="min-h-9 flex-1 px-2 text-xs">
          Game layout
        </TabsTrigger>
        {battle && (
          <TabsTrigger value="battle" className="min-h-9 flex-1 px-2 text-xs">
            Battle
          </TabsTrigger>
        )}
        <TabsTrigger value="effects" className="min-h-9 flex-1 px-2 text-xs">
          Visual effects
        </TabsTrigger>
      </TabsList>
      <TabsContent className={panelClass} value="audio">
        {sections.audio}
      </TabsContent>
      <TabsContent className={panelClass} value="layout">
        {sections.layout}
      </TabsContent>
      {battle && (
        <TabsContent className={panelClass} value="battle">
          {battle}
        </TabsContent>
      )}
      <TabsContent className={panelClass} value="effects">
        {sections.effects}
      </TabsContent>
    </Tabs>
  );
};
/** Subscribe to panel placement preferences only for layouts that expose them. */
function SidebarSettings({ children }: { children: React.ReactNode }) {
  const [swapSidebars, setSwapSidebars] = useLocalStorage<boolean>(
    SWAP_SIDEBARS_STORAGE_KEY,
    false,
  );
  const { prefersSwapSides: swapSides, setSwapSides } = useActivityDock();

  return (
    <div className="divide-border/50 divide-y">
      {children}
      <SettingsToggle
        label="Swap sidebars"
        description={
          swapSidebars ? "Player and world panels on opposite sides" : "Layout default"
        }
        checked={!!swapSidebars}
        onCheckedChange={setSwapSidebars}
      />
      <SettingsToggle
        label="Swap Chat and Activity sides"
        description={
          swapSides ? "Chat left · Activity right" : "Chat right · Activity left"
        }
        checked={swapSides}
        onCheckedChange={setSwapSides}
      />
    </div>
  );
}

/** Levels stay adjustable while muted, independently of account sound switches. */
const VolumeSlider = ({
  label,
  volume,
  onChange,
}: {
  label: string;
  volume: number;
  onChange: (volume: number) => void;
}) => {
  const id = useId();
  const percent = Math.round(volume * 100);
  return (
    <div>
      <label htmlFor={id} className="flex justify-between text-sm">
        {label} <span className="text-muted-foreground tabular-nums">{percent}%</span>
      </label>
      <UncontrolledSliderField
        id={id}
        value={percent}
        min={0}
        max={100}
        setValue={(value) => onChange(clamp(value, 0, 100) / 100)}
      />
    </div>
  );
};

/** Graphics controls share one device preference across game and combat settings. */
const VisualEffectsSettings = () => {
  const { visualEffects, setVisualEffect } = useVisualEffects();
  const settings = useRenderQuality();
  const { status } = settings;
  const values = useWorldDetails();
  // A switch shows what visible scenes draw; switching an effect Auto lowered on makes it a choice.
  const isLowered = (effect: VisualEffect) => status.disabled.includes(effect);
  const explain = (effect: VisualEffect, description: string) =>
    isLowered(effect)
      ? `${description}. Off for now: Auto quality lowered it`
      : description;
  return (
    <div className="space-y-3">
      <div className="divide-border/50 divide-y">
        <RenderQualitySetting {...settings} values={values} />
        <WorldDetailSettings {...settings} values={values} />
        <SettingsToggle
          label="Sunlight"
          description="Directional light from the sun"
          checked={visualEffects.sunlight}
          onCheckedChange={(enabled) => setVisualEffect("sunlight", enabled)}
        />
        <SettingsToggle
          label="Day/night colors"
          description="Ambient colors change with the world clock"
          checked={visualEffects.dayNight}
          onCheckedChange={(enabled) => setVisualEffect("dayNight", enabled)}
        />
        <SettingsToggle
          label="Local lights"
          description={explain(
            "localLights",
            "Lanterns, windows and nearby light sources",
          )}
          checked={visualEffects.localLights && !isLowered("localLights")}
          onCheckedChange={(enabled) => setVisualEffect("localLights", enabled)}
        />
        <SettingsToggle
          label="Shadows"
          description={explain("shadows", "Shadows from the sun and nearby lights")}
          checked={visualEffects.shadows && !isLowered("shadows")}
          onCheckedChange={(enabled) => setVisualEffect("shadows", enabled)}
        />
        <SettingsToggle
          label="Weather"
          description={explain(
            "weather",
            "Rain, snow, storms, cloud shadows and other weather effects",
          )}
          checked={visualEffects.weather && !isLowered("weather")}
          onCheckedChange={(enabled) => setVisualEffect("weather", enabled)}
        />
        <SettingsToggle
          label="Wind"
          description="Swaying trees, grass and foliage"
          checked={visualEffects.wind}
          onCheckedChange={(enabled) => setVisualEffect("wind", enabled)}
        />
        <SettingsToggle
          label="Wildlife"
          description="Animals roaming the world map"
          checked={visualEffects.wildlife}
          onCheckedChange={(enabled) => setVisualEffect("wildlife", enabled)}
        />
        <SettingsToggle
          label="Animations"
          description="Idle poses, other characters, scenery and speed effects"
          checked={visualEffects.spriteAnimations}
          onCheckedChange={(enabled) => setVisualEffect("spriteAnimations", enabled)}
        />
      </div>
      <p className="text-muted-foreground text-xs">
        Graphics settings are saved on this device.
      </p>
    </div>
  );
};

/** Device quality preference, with what auto is lowering on visible scenes right now. */
const RenderQualitySetting = ({
  quality,
  status,
  setRenderQuality,
  values,
}: GraphicsSettings) => {
  const id = useId();
  const reductions = [
    status.isResolutionReduced ? "resolution" : null,
    ...status.disabled.map((effect) => QUALITY_EFFECT_NAMES[effect] ?? effect),
    status.isModelReduced && !values.models ? "character detail" : null,
    status.isDetailReduced && !values.scenery ? "scenery" : null,
    status.isDetailReduced && !values.materials ? "materials" : null,
    status.isDetailReduced && !values.contacts ? "contact shading" : null,
    status.isDetailReduced && !values.sky ? "sky" : null,
  ].filter((reduction) => reduction !== null);
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 py-2">
      <label htmlFor={id} className="flex-1 text-sm">
        Graphics quality
        <span
          id={`${id}-description`}
          className="text-muted-foreground mt-0.5 block text-xs"
        >
          {RENDER_QUALITY_OPTIONS[quality].description}
          {quality === "auto" && reductions.length > 0 && (
            <span role="status" className="block">
              Lowered now: {reductions.join(", ")}.
            </span>
          )}
        </span>
      </label>
      <Select
        value={quality}
        onValueChange={(value) => {
          const next = RENDER_QUALITIES.find((option) => option === value);
          if (next) setRenderQuality(next);
        }}
      >
        <SelectTrigger
          id={id}
          aria-label="Graphics quality"
          aria-describedby={`${id}-description`}
          className="w-28"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RENDER_QUALITIES.map((option) => (
            <SelectItem key={option} value={option}>
              {RENDER_QUALITY_OPTIONS[option].name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};

const DETAIL_LABELS: Record<WorldDetailKey, string> = {
  frameRate: "Frame rate target",
  models: "Character detail",
  resolution: "Resolution limit",
  scenery: "Scenery density",
  materials: "Surface detail",
  reflections: "Ice reflections",
  bloom: "Light bloom",
  antialias: "Anti-aliasing",
  grading: "Colour grading",
  contacts: "Ground shadows and tracks",
  sky: "Sky detail",
};
const DETAIL_NAMES: Record<WorldDetails[WorldDetailKey], string> = {
  "30": "30 fps",
  "60": "60 fps",
  "120": "120 fps",
  distant: "Distant",
  medium: "Medium",
  full: "Full",
  half: "0.5×",
  threeQuarter: "0.75×",
  standard: "1×",
  sharp: "1.5×",
  native: "2×",
  sparse: "Sparse",
  normal: "Normal",
  dense: "Dense",
  simple: "Simple",
  detailed: "Detailed",
  off: "Off",
  planar: "Mirrored",
  msaa: "Up to 4×",
  neutral: "Neutral",
  cinematic: "Cinematic",
  on: "On",
};

type GraphicsSettings = ReturnType<typeof useRenderQuality> & {
  values: ReturnType<typeof useWorldDetails>;
};

const WorldDetailSettings = ({
  quality,
  status,
  setRenderQuality,
  values,
}: GraphicsSettings) => {
  const defaults = worldDetails(
    quality,
    {},
    status.isDetailReduced,
    status.isModelReduced,
  );
  const id = useId();
  const keys = Object.keys(DETAIL_LABELS) as WorldDetailKey[];
  return (
    <details className="py-2">
      <summary className="cursor-pointer text-sm">Advanced graphics</summary>
      <p className="text-muted-foreground mt-1 text-xs">
        Preset follows graphics quality. Custom values stay fixed.
      </p>
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer">Graphics tips and limits</summary>
        <div className="text-muted-foreground mt-1 space-y-1">
          <p>
            For travel and battles, try 30 fps to save power or 120 fps for smoother
            motion on a high-refresh display.
          </p>
          <p>Distant uses the simplest character model even up close.</p>
          <p>
            In third person, bloom, colour grading and anti-aliasing require device
            support. Anti-aliasing also turns off above 2.4 million pixels.
          </p>
          <p>
            Reopen battles, minigames, your home or farm to apply anti-aliasing changes.
          </p>
        </div>
      </details>
      {keys.map((key) => (
        <div key={key} className="flex items-center justify-between gap-2 py-1">
          <label htmlFor={id + key} className="text-sm">
            {DETAIL_LABELS[key]}
          </label>
          <Select
            value={values[key] ?? "preset"}
            onValueChange={(value) => setWorldDetail(key, value)}
          >
            <SelectTrigger id={id + key} className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="preset">
                {quality === "auto" && key === "resolution"
                  ? "Preset (Auto)"
                  : `Preset (${DETAIL_NAMES[defaults[key]]})`}
              </SelectItem>
              {WORLD_DETAIL_OPTIONS[key].map((value) => (
                <SelectItem key={value} value={value}>
                  {DETAIL_NAMES[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-2"
        onClick={() => {
          for (const key of keys) if (values[key]) setWorldDetail(key, "preset");
          setRenderQuality("auto");
        }}
      >
        Reset detail to Auto
      </Button>
    </details>
  );
};

/** A compact, labelled preference row with a full text target and optional explanation. */
export const SettingsToggle = ({
  label,
  description,
  checked,
  disabled,
  touchTarget = false,
  saving = false,
  onCheckedChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  /** Give both the switch and its label a full touch target. */
  touchTarget?: boolean;
  saving?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) => {
  const id = useId();
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4",
        touchTarget ? "min-h-[48px] py-1" : "min-h-11 py-2",
      )}
    >
      <label
        htmlFor={id}
        className={cn(
          "flex-1 cursor-pointer text-sm",
          touchTarget && "py-2 leading-snug font-semibold",
          disabled && "opacity-50",
        )}
      >
        {label}
        {saving && (
          <span role="status" className="ml-2 inline-flex align-middle">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span className="sr-only">Saving</span>
          </span>
        )}
        {description && (
          <span
            id={`${id}-description`}
            className={cn(
              "text-muted-foreground block font-normal",
              touchTarget ? "mt-1 text-sm leading-snug" : "mt-0.5 text-xs",
            )}
          >
            {description}
          </span>
        )}
      </label>
      <Switch
        id={id}
        aria-label={label}
        touchTarget={touchTarget}
        aria-busy={saving}
        aria-describedby={description ? `${id}-description` : undefined}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
};

/**
 * Game settings panel component (for use in tabs, settings pages, etc.)
 */
export const GameSettingsPanel: React.FC<GameSettingsProps> = ({
  onNavigate,
  userData,
  updateUser,
  section = "all",
}) => {
  return (
    <div className={section === "all" ? "p-4" : undefined}>
      <GameSettingsContent
        userData={userData}
        updateUser={updateUser}
        onNavigate={onNavigate}
        section={section}
      />
    </div>
  );
};

/**
 * Game header settings, with an audio shortcut linking to the settings page.
 */
export const GameSettingsPopover: React.FC<GameSettingsProps> = ({
  userData,
  updateUser,
  trigger = "audio",
  triggerClassName,
  section,
}) => {
  const { audioEnabled } = useGameSettings(userData);
  const isSettingsTrigger = trigger === "settings";
  const [open, setOpen] = useState(false);
  const activeLayout = useActiveLayout();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={isSettingsTrigger ? "Game settings" : "Audio settings"}
          className={
            triggerClassName ??
            `group/audio inline-flex items-center justify-center rounded-full max-md:min-h-[44px] max-md:min-w-[44px] ${activeLayout === "default" ? "text-slate-700" : "text-orange-50"}`
          }
        >
          <span
            className={
              triggerClassName
                ? undefined
                : `relative inline-flex rounded-full ${activeLayout === "default" ? "bg-blue-100 group-hover/audio:bg-blue-300 group-hover/audio:text-black" : "bg-slate-700/80 group-hover/audio:bg-slate-600 group-hover/audio:text-white"}`
            }
          >
            {isSettingsTrigger ? (
              <Settings
                className={triggerClassName ? "h-4 w-4" : "h-6 w-6 p-1 xl:h-7 xl:w-7"}
                suppressHydrationWarning
              />
            ) : audioEnabled ? (
              <Volume2 className="h-6 w-6 p-1 xl:h-7 xl:w-7" suppressHydrationWarning />
            ) : (
              <VolumeX className="h-6 w-6 p-1 xl:h-7 xl:w-7" suppressHydrationWarning />
            )}
            {isSettingsTrigger && !triggerClassName && (
              // Keep both sound states discoverable on the gear without changing hydration markup.
              <span
                aria-hidden="true"
                className="absolute -right-1 -bottom-1 h-3.5 w-3.5 rounded-full bg-white p-[1px] text-slate-700 ring-1 ring-slate-400"
              >
                <Volume2
                  data-audio-mark
                  className={`h-full w-full ${audioEnabled ? "" : "hidden"}`}
                  suppressHydrationWarning
                />
                <VolumeX
                  data-muted-mark
                  className={`h-full w-full ${audioEnabled ? "hidden" : ""}`}
                  suppressHydrationWarning
                />
              </span>
            )}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Game settings"
        className="max-h-[min(80dvh,var(--radix-popover-content-available-height))] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto"
        sideOffset={8}
      >
        {section === "audio" && <p className="text-base font-semibold">Audio</p>}
        <GameSettingsContent
          userData={userData}
          updateUser={updateUser}
          onNavigate={() => setOpen(false)}
          section={section}
        />
        {section === "audio" && (
          <Link
            href={SETTINGS_HREF}
            onClick={() => setOpen(false)}
            className="text-primary mt-3 flex min-h-11 items-center gap-2 border-t pt-3 text-sm font-medium hover:underline"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            All settings
          </Link>
        )}
      </PopoverContent>
    </Popover>
  );
};

/** Names and explanations shown for each quality preference. */
const RENDER_QUALITY_OPTIONS: Record<
  RenderQuality,
  { name: string; description: string }
> = {
  auto: {
    name: "Auto",
    description:
      "Keeps frames smooth by lowering resolution, then any shadows, local lights or weather you have not switched yourself",
  },
  balanced: {
    name: "Balanced",
    description: "Up to 1.5× resolution with full nearby models and moderate scenery",
  },
  high: {
    name: "High",
    description: "Up to 2× resolution, dense scenery and detailed skies",
  },
  low: {
    name: "Low",
    description:
      "Standard resolution, lighter models, simple surfaces and sparse scenery",
  },
};

const QUALITY_EFFECT_NAMES: Partial<Record<VisualEffect, string>> = {
  shadows: "shadows",
  localLights: "local lights",
  weather: "weather",
};
