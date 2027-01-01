import type { GameAsset, UserData } from "@/drizzle/schema";
import type { AggroDisplay } from "@/libs/combat/aggroDisplay";
import type { CombatAction, LoggedHealth, ReturnedBattle } from "@/libs/combat/types";
import type { TerrainHex } from "@/libs/hexgrid";
import type { MapAnchors } from "@/libs/mapAnchors";
import type { CombatPresentationAction } from "@/libs/rendering/combatPresentation";
import type { ReplayFighters } from "@/libs/rendering/world3d/fittedFighters";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type { TravelSound } from "@/libs/rendering/world3d/travelSounds";
import type { WorldSky, WorldWeather } from "@/libs/rendering/worldWeatherState";

export type CombatSceneOptions = {
  sources?: CharacterModelSources;
  fittedFighters?: ReplayFighters | "live";
  mount: HTMLElement;
  /** Follow the host height when the field owns the viewport. */
  fillViewport?: boolean;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  getSnapshot: () => CombatSceneSnapshot;
  onTap: (tile: TerrainHex | undefined, character?: CombatHover) => void;
  onHover: (hover: CombatHover | null) => void;
  /** Immediate view state for camera controls. */
  onCameraChange?: (view: CombatCameraView) => void;
  /** Artwork can invalidate a paused field before its initial readiness promise resolves. */
  onInvalidateReady?: (invalidate: () => void) => void;
  /** The field reached another step of a replay, or caught up with the live battle. */
  onPresent?: (presented: CombatPresented) => void;
  play: (url: string, volume: number, clip?: TravelSound) => void;
  /** A null preference frames the live formation until the player takes control. */
  initialZoom: number | null;
  interactive?: boolean;
  /** Editor previews keep display density; combat playback follows the player quality policy. */
  surface?: "combat" | "battlefield-preview";
  lightLayout: boolean;
  seed?: string;
  viewport?: { width: number; magnify?: number };
  focus?: { x: number; y: number };
  showInitialAppearance?: boolean;
  staticActors?: boolean;
  /** Preview clock: consumes delta milliseconds and returns absolute scene milliseconds. */
  advance?: (deltaMs: number) => number;
  /** What overlays hold on to; the field reports where its tiles lie as the camera moves. */
  anchors?: MapAnchors;
};

export type CombatCameraView = {
  zoom: number;
  minimumZoom: number;
  maximumZoom: number;
};

/** The battle on the field and the newest log version it has reached while replaying. */
export type CombatPresented = { battle: ReturnedBattle; logVersion?: number };
export type CombatHover = {
  tileKey: string;
  userId?: string;
  /** Client pixels for positioning DOM tooltips. */
  position: { x: number; y: number };
};
export type CombatSceneSnapshot = {
  battle: ReturnedBattle;
  userId: string;
  viewer?: Pick<UserData, "userId" | "avatar" | "avatarLight" | "username">;
  action?: CombatAction;
  /** The highlighted lesson hex takes precedence over a fighter leaning across it. */
  guidedTile?: { col: number; row: number } | null;
  /** The battle is decided and holding its result on the field; a tap skips the replay. */
  settled?: boolean;
  /** Public performed-action details, bound to the exact cue the scene presents. */
  presentationAction?: CombatPresentationAction;
  /** Saved action version for recordings without live playback steps. */
  recordedVersion?: number;
  /** Full recording available for grip selection on a replay seek. */
  completedFighters?: ReplayFighters;
  /** Look back from the seek destination, including in an incomplete recording. */
  recordedPrevious?: (steps: number) => ReturnedBattle | undefined;
  recordedHits?: LoggedHealth[];
  /** Camera subject only. Spectators never inherit the recorded fighter's controls. */
  replayActorId?: string;
  /** Keep action announcements below screen-space battlefield controls. */
  presentationTopInset?: number;
  presentationBottomInset?: number;
  actions: CombatAction[];
  timeDiff: number;
  /** Public/static previews stay at noon unless the world cycle is explicitly enabled. */
  cycleEnabled?: boolean;
  /** Authorized local previews affect scenery without advancing battle time. */
  lightDate?: Date | null;
  weather?: WorldWeather | null;
  /** The sky a player in the tutorial sees in place of the world's. */
  sky?: WorldSky | null;
  /** Live weather is independent of the day/night preference; static previews omit this clock. */
  weatherTime?: number;
  assets: GameAsset[];
  requestedIds: ReadonlySet<string>;
  /** Failed metadata releases readiness without creating artwork-less effect records. */
  assetsFailed?: boolean;
  aggro?: AggroDisplay;
  active: boolean;
  sound: boolean;
  volume: number;
  showGridNumbers: boolean;
  showHexOutlines: boolean;
  inspect: boolean;
  /** Change for in-place preview edits that preserve battle identity/version. */
  revision?: number;
  targetTiles?: TerrainHex[];
};

export type CombatActorSnapshot = Pick<
  CombatSceneSnapshot,
  | "battle"
  | "viewer"
  | "aggro"
  | "recordedVersion"
  | "completedFighters"
  | "recordedPrevious"
>;
