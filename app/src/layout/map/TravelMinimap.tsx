import { useAtomValue, useSetAtom } from "jotai";
import {
  Check,
  Compass,
  Diamond,
  Globe,
  Info,
  Map as MapIcon,
  Minimize2,
  X,
} from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
} from "react";
import {
  Popover,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import type { VillageStructure } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import type { LocalHunt } from "@/hooks/useHuntTrails";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { ResourceSite } from "@/libs/fieldResources";
import type { GlobeQuestGoal } from "@/libs/mapLocations";
import {
  type MinimapLayer,
  minimapMarkers,
  minimapSymbols,
} from "@/libs/minimapMarkers";
import {
  missionEncounterAtom,
  missionFocusAtom,
  selectMissionAtom,
} from "@/libs/quest/missionEncounter";
import type { MinimapView } from "@/libs/rendering/world3d/minimap";
import { cn } from "@/libs/shadui";
import {
  type CompassDestination,
  type CompassVillage,
  getCompassTarget,
  getSectorCompassBearing,
  parseCompassDestination,
} from "@/libs/travelCompass";
import { TravelNavigationContext } from "@/screens/travel/TravelNavigationContext";
import type { MapLocation } from "@/validators/mapLocation";

/** The scene draws into the dial directly so walking and orbiting never rerender the HUD. */
export function TravelMinimap({
  userId,
  sector,
  clock,
  goals,
  buildings,
  locations,
  resources,
  trails,
  home,
  villages,
  tutorial,
  guide,
  attach,
  onOpenWorldMap,
}: {
  userId: string;
  sector: number;
  clock?: ReactNode;
  goals: readonly GlobeQuestGoal[];
  buildings?: readonly VillageStructure[];
  locations?: readonly MapLocation[];
  resources?: readonly ResourceSite[];
  trails?: readonly LocalHunt[];
  home?: { name: string; sector: number } | null;
  villages?: readonly CompassVillage[];
  tutorial?: boolean;
  guide?: string;
  attach: (view: MinimapView | null) => void;
  onOpenWorldMap: (sector?: number) => void;
}) {
  const navigation = useContext(TravelNavigationContext);
  const dial = useRef<HTMLElement>(null);
  // Landscape phones have room beside the dial but little space above it.
  const beside = useMediaQuery("(min-width: 560px) and (max-height: 660px)");
  const [collapsed, setCollapsed] = useLocalStorage("travelMinimapCollapsed", false);
  const [northUp, setNorthUp] = useLocalStorage("travelMinimapNorthUp", false);
  const [trackedId, setTrackedId] = useLocalStorage<string | null>(
    `travelMinimapObjective:${userId}`,
    null,
  );
  const [layers, setLayers] = useLocalStorage<LayerSettings>(
    `travelMinimapLayers:${userId}`,
    {},
  );
  const [stored] = useLocalStorage<CompassDestination>(`travelCompass:${userId}`, {
    type: "home",
  });
  const compass = parseCompassDestination(stored);
  const target = getCompassTarget(compass, home, villages);
  const destination = target?.sector;
  const showGoals = !guide && (tutorial || layers?.quests !== false);
  const focus = useAtomValue(missionFocusAtom);
  const encounter = useAtomValue(missionEncounterAtom);
  const selectMission = useSetAtom(selectMissionAtom);
  const canRestore = useRef(true);
  const selected =
    focus && !tutorial
      ? goals.find(
          (goal) =>
            goal.questId === focus.questId &&
            (!focus.objectiveId || goal.objectiveId === focus.objectiveId),
        )
      : goals.find((goal) => goal.id === trackedId);
  // A Logbook choice supersedes the saved filter. Restore it only on entry,
  // never when a mission or a conversation explicitly releases focus.
  useEffect(() => {
    if (tutorial || guide) return;
    if (canRestore.current && !focus && !encounter) {
      if (!selected) return;
      canRestore.current = false;
      selectMission(selected.questId, null, selected.objectiveId);
      return;
    }
    canRestore.current = false;
    const id = focus ? (selected?.id ?? null) : null;
    if (id !== trackedId) setTrackedId(id);
  }, [
    tutorial,
    guide,
    focus,
    encounter,
    selected,
    trackedId,
    setTrackedId,
    selectMission,
  ]);
  const tracked = showGoals ? selected : undefined;
  const track = (goal: GlobeQuestGoal) => {
    const next = tracked === goal ? undefined : goal;
    setTrackedId(next?.id ?? null);
    if (!tutorial) selectMission(next?.questId, null, next?.objectiveId);
  };
  const canvasRef = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      attach(
        canvas
          ? {
              canvas,
              goals: !showGoals ? [] : tracked ? [tracked] : goals,
              markers: guide
                ? []
                : minimapMarkers(
                    sector,
                    buildings ?? [],
                    locations ?? [],
                    destination,
                    resources,
                    trails,
                  ).filter((marker) => layers?.[marker.kind] !== false),
              northUp,
              guiding: !!guide,
            }
          : null,
      );
    },
    [
      attach,
      goals,
      northUp,
      guide,
      tracked,
      showGoals,
      sector,
      buildings,
      locations,
      resources,
      trails,
      destination,
      layers,
    ],
  );
  const worldLabel = tracked
    ? `Show sector ${tracked.sector} on world map`
    : "Open world map";
  const orientationLabel = northUp ? "Switch to camera up" : "Switch to north up";
  const sectorLabel = `Minimap, sector ${sector}`;
  return (
    <aside
      ref={dial}
      aria-label="Local navigation"
      data-travel-minimap={collapsed ? "collapsed" : "expanded"}
      className="pointer-events-none flex flex-col items-center"
    >
      {collapsed ? (
        <button
          type="button"
          className="minimap-control world-glass"
          aria-label="Show minimap"
          title="Show minimap"
          onClick={() => setCollapsed(false)}
        >
          <MapIcon aria-hidden />
        </button>
      ) : (
        <div className="relative mt-[32px] size-(--sector-minimap-size)">
          <button
            type="button"
            aria-label={`${worldLabel} · ${sectorLabel}`}
            aria-description={
              guide ??
              "The white arrow shows your view. Open Minimap markers for the key and filters."
            }
            title={guide ? `${guide} · ${worldLabel}` : worldLabel}
            onClick={() => onOpenWorldMap(tracked?.sector)}
            className="minimap-world pointer-events-auto block size-full cursor-pointer rounded-full border border-amber-950 bg-gradient-to-b from-amber-100 via-amber-600 to-amber-100 p-[3px] shadow-lg ring-1 ring-black/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
          >
            <canvas
              ref={canvasRef}
              width={320}
              height={320}
              className="size-full rounded-full border-2 border-amber-950 bg-slate-800"
            />
            <span
              ref={navigation?.setMinimapGlobe}
              id="tutorial-Global"
              className="minimap-control world-glass minimap-inner left-(--rim-inset)"
            >
              <Globe aria-hidden />
            </span>
          </button>
          <button
            type="button"
            className="minimap-control world-glass left-(--rim-inset)"
            aria-label="North up"
            aria-pressed={northUp}
            title={orientationLabel}
            onClick={() => setNorthUp(!northUp)}
          >
            <Compass aria-hidden />
          </button>
          <MinimapFilters
            dial={dial}
            beside={beside}
            layers={layers}
            setLayers={setLayers}
            guide={guide}
            tutorial={tutorial}
            details={{
              quests: tutorial
                ? "Tutorial guidance"
                : !showGoals
                  ? "Hidden"
                  : goals.length
                    ? `${goals.length} active · Tap sector to track`
                    : "No mapped objectives",
              village: !target
                ? "Town Hall"
                : target.sector !== sector
                  ? `Arrow to ${target.name}`
                  : compass.type === "sector"
                    ? "Destination reached"
                    : `${target.name} · Town Hall`,
            }}
          />
          <button
            type="button"
            className="minimap-control world-glass right-(--rim-inset)"
            aria-label="Hide map"
            title="Hide map"
            onClick={() => setCollapsed(true)}
          >
            <Minimize2 aria-hidden />
          </button>
        </div>
      )}
      {(!collapsed || clock) && (
        <div className="minimap-caption world-glass">
          {collapsed ? null : !showGoals || !goals.length ? (
            <span className="minimap-sector">
              {guide && <Diamond aria-hidden />}
              {sector}
            </span>
          ) : (
            <Popover>
              <PopoverAnchor virtualRef={dial} />
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="minimap-sector"
                  aria-label={`Quest objectives, ${tracked ? `following ${tracked.quest}` : goals.length}`}
                  title={tracked ? `Following ${tracked.quest}` : "Quest objectives"}
                >
                  <Diamond aria-hidden />
                  {sector}
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                side={beside ? "left" : "top"}
                collisionPadding={10}
                sideOffset={10}
                aria-label="Quest objectives"
                data-map-hud=""
                className="world-glass world-preview z-[70] max-h-[var(--radix-popover-content-available-height)] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto p-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-primary font-serif text-lg font-bold">
                    Quest objectives
                  </h2>
                  <PopoverClose
                    aria-label="Close quest objectives"
                    className="grid size-10 place-items-center rounded-full"
                  >
                    <X className="size-5" />
                  </PopoverClose>
                </div>
                <p className="text-sm text-amber-100/80">
                  {tracked
                    ? "Select the same quest again to show all."
                    : "Select a quest to follow it alone."}
                </p>
                <ul className="mt-2 max-h-52 divide-y divide-amber-100/20 overflow-y-auto">
                  {goals.map((goal) => {
                    const bearing = getSectorCompassBearing(sector, goal.sector);
                    return (
                      <li key={goal.id}>
                        <PopoverClose
                          className="flex min-h-[44px] w-full items-center gap-2 rounded-sm p-2 text-left aria-pressed:bg-amber-500/15"
                          aria-pressed={tracked === goal}
                          onClick={() => track(goal)}
                        >
                          <Diamond
                            className="size-4 shrink-0 fill-amber-300 text-amber-100"
                            aria-hidden
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">
                              {goal.quest}
                            </span>
                            <span className="block text-sm text-amber-100/80">
                              {bearing?.arrived
                                ? "This sector"
                                : `Sector ${goal.sector} · ${bearing?.direction}`}
                              {goal.tile && ` · ${goal.tile.col}, ${goal.tile.row}`}
                            </span>
                            <span className="line-clamp-2 text-sm">
                              {goal.details || goal.goal}
                            </span>
                          </span>
                          {tracked === goal && <Check aria-hidden className="size-5" />}
                        </PopoverClose>
                      </li>
                    );
                  })}
                </ul>
              </PopoverContent>
            </Popover>
          )}
          {clock}
        </div>
      )}
    </aside>
  );
}

type LayerSettings = Partial<Record<MinimapLayer, boolean>>;

/** The key stays open while players adjust multiple layers and watch the dial. */
function MinimapFilters({
  dial,
  ...options
}: {
  dial: RefObject<HTMLElement | null>;
} & MarkerOptionsProps) {
  const { beside } = options;
  return (
    <Popover>
      <PopoverAnchor virtualRef={dial} />
      <PopoverTrigger asChild>
        <button
          type="button"
          className="minimap-control world-glass minimap-inner right-(--rim-inset)"
          aria-label="Minimap markers"
          title="Minimap markers"
        >
          <Info aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={beside ? "left" : "top"}
        align="end"
        collisionPadding={10}
        sideOffset={10}
        aria-label="Minimap markers"
        data-map-hud=""
        className={cn(
          "world-glass world-preview z-[70] max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-2rem)] [scrollbar-width:thin] overflow-y-auto overscroll-contain p-3",
          beside ? "w-[min(36rem,calc(100vw-184px))]" : "w-80",
        )}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-primary font-serif text-lg font-bold">Minimap markers</h2>
          <PopoverClose
            aria-label="Close markers"
            className="grid size-10 place-items-center rounded-full"
          >
            <X className="size-5" />
          </PopoverClose>
        </div>
        <MarkerOptions {...options} />
      </PopoverContent>
    </Popover>
  );
}

/** The marker list is only needed while the popover is mounted. */
function MarkerOptions({
  beside,
  layers,
  setLayers,
  guide,
  tutorial,
  details,
}: MarkerOptionsProps) {
  const prefix = useId();
  return (
    <>
      {guide && (
        <p className="text-muted-foreground text-sm">
          Following {guide}. Your filters resume after this step.
        </p>
      )}
      <div
        className={beside ? "grid grid-cols-2 gap-x-4" : "divide-y divide-amber-100/10"}
      >
        {(Object.keys(minimapSymbols) as MinimapLayer[]).map((kind) => {
          const { label, color, path } = minimapSymbols[kind];
          const required = kind === "quests" && tutorial;
          return (
            <label
              key={kind}
              htmlFor={`${prefix}-${kind}`}
              className="flex min-h-[44px] cursor-pointer items-center gap-3 px-1 hover:bg-amber-100/5"
            >
              <svg
                aria-hidden="true"
                viewBox="-10 -10 20 20"
                className="size-7 shrink-0"
              >
                <circle r="9" fill="#121c2c" stroke={color} />
                <path d={path} fill={color} />
              </svg>
              <span className="flex-1 font-semibold">
                {label}
                {details[kind] && (
                  <span className="text-muted-foreground block text-xs font-normal">
                    {details[kind]}
                  </span>
                )}
              </span>
              <Switch
                id={`${prefix}-${kind}`}
                aria-label={label}
                disabled={required}
                checked={required || layers?.[kind] !== false}
                onCheckedChange={(checked) => setLayers({ ...layers, [kind]: checked })}
              />
            </label>
          );
        })}
      </div>
    </>
  );
}

type MarkerOptionsProps = {
  layers: LayerSettings;
  beside: boolean;
  setLayers: (layers: LayerSettings) => void;
  guide?: string;
  tutorial?: boolean;
  details: Partial<Record<MinimapLayer, string>>;
};
