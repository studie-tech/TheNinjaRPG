import {
  Check,
  Compass,
  Diamond,
  Globe,
  Map as MapIcon,
  Minimize2,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useContext } from "react";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useLocalStorage } from "@/hooks/localstorage";
import type { GlobeQuestGoal } from "@/libs/mapLocations";
import type { MinimapView } from "@/libs/rendering/world3d/minimap";
import { getSectorCompassBearing } from "@/libs/travelCompass";
import { TravelNavigationContext } from "@/screens/travel/TravelNavigationContext";

/** The scene draws into the dial directly so walking and orbiting never rerender the HUD. */
export function TravelMinimap({
  userId,
  sector,
  clock,
  goals,
  guide,
  attach,
  onOpenWorldMap,
}: {
  userId: string;
  sector: number;
  clock?: ReactNode;
  goals: readonly GlobeQuestGoal[];
  guide?: string;
  attach: (view: MinimapView | null) => void;
  onOpenWorldMap: (sector?: number) => void;
}) {
  const navigation = useContext(TravelNavigationContext);
  const [collapsed, setCollapsed] = useLocalStorage("travelMinimapCollapsed", false);
  const [northUp, setNorthUp] = useLocalStorage("travelMinimapNorthUp", false);
  const [trackedId, setTrackedId] = useLocalStorage<string | null>(
    `travelMinimapObjective:${userId}`,
    null,
  );
  const tracked = guide ? undefined : goals.find((goal) => goal.id === trackedId);
  const canvasRef = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      attach(
        canvas
          ? {
              canvas,
              goals: guide ? [] : tracked ? [tracked] : goals,
              northUp,
              guiding: !!guide,
            }
          : null,
      );
    },
    [attach, goals, northUp, guide, tracked],
  );
  const worldLabel = tracked
    ? `Show sector ${tracked.sector} on world map`
    : "Open world map";
  const orientationLabel = northUp ? "Switch to camera up" : "Switch to north up";
  const sectorLabel = `Minimap, sector ${sector}`;
  return (
    <aside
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
              "The white arrow shows your view. Gold diamonds mark nearby goals and gold arrows point to distant ones."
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
              className="minimap-control world-glass -top-(--rim-gap) left-1/2"
            >
              <Globe aria-hidden />
            </span>
          </button>
          <button
            type="button"
            className="minimap-control world-glass top-(--rim-inset) left-(--rim-inset)"
            aria-label="North up"
            aria-pressed={northUp}
            title={orientationLabel}
            onClick={() => setNorthUp(!northUp)}
          >
            <Compass aria-hidden />
          </button>
          <button
            type="button"
            className="minimap-control world-glass top-(--rim-inset) right-(--rim-inset)"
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
          {collapsed ? null : guide || !goals.length ? (
            <span className="minimap-sector">
              {guide && <Diamond aria-hidden />}
              {sector}
            </span>
          ) : (
            <Popover>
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
                side="top"
                collisionPadding={10}
                sideOffset={10}
                aria-label="Quest objectives"
                className="world-glass z-[70] max-h-[var(--radix-popover-content-available-height)] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto p-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">Quest objectives</h2>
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
                          onClick={() =>
                            setTrackedId(tracked === goal ? null : goal.id)
                          }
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
