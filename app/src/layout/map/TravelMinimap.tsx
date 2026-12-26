import {
  Check,
  Compass,
  Diamond,
  Globe,
  Map as MapIcon,
  Minimize2,
  X,
} from "lucide-react";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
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

/** The scene draws into the dial directly so walking and orbiting never rerender the HUD. */
export function TravelMinimap({
  userId,
  sector,
  goals,
  guide,
  attach,
  onOpenWorldMap,
}: {
  userId: string;
  sector: number;
  goals: readonly GlobeQuestGoal[];
  guide?: string;
  attach: (view: MinimapView | null) => void;
  onOpenWorldMap: (sector?: number) => void;
}) {
  const [collapsed, setCollapsed] = useLocalStorage("travelMinimapCollapsed", false);
  const [northUp, setNorthUp] = useLocalStorage("travelMinimapNorthUp", false);
  const [open, setOpen] = useState(false);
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
  const count = guide ? 1 : goals.length;
  const objectiveLabel = tracked
    ? `following ${tracked.quest}`
    : `${count} quest ${count === 1 ? "objective" : "objectives"}`;
  return (
    <aside
      aria-label="Local navigation"
      data-travel-minimap={collapsed ? "collapsed" : "expanded"}
      className="pointer-events-auto"
    >
      {collapsed ? (
        <Button
          type="button"
          aria-label="Show minimap"
          variant="outline"
          size="icon"
          className="bg-background/90 size-[44px] rounded-full shadow-md"
          onClick={() => setCollapsed(false)}
        >
          <MapIcon className="size-6" />
        </Button>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Minimap, sector ${sector}, ${objectiveLabel}`}
              title="View objectives and map options"
              className="relative block size-(--sector-minimap-size) cursor-pointer rounded-full border border-amber-950 bg-gradient-to-b from-amber-100 via-amber-600 to-amber-100 p-[3px] shadow-lg ring-1 ring-black/40 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
            >
              <canvas
                ref={canvasRef}
                width={320}
                height={320}
                className="size-full rounded-full border-2 border-amber-950 bg-slate-800"
              />
              <span className="absolute bottom-0 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[#d9ac67] bg-[#32231b] px-3 py-0.5 text-xs font-bold text-amber-50 tabular-nums shadow">
                {count > 0 && (
                  <Diamond
                    aria-hidden
                    className="size-3 fill-amber-300 text-amber-200"
                  />
                )}
                {sector}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            side="top"
            collisionPadding={10}
            sideOffset={10}
            aria-label="Minimap options"
            className="z-[70] max-h-[var(--radix-popover-content-available-height)] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto p-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Sector {sector}</h2>
              <PopoverClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close minimap options"
                >
                  <X className="size-5" />
                </Button>
              </PopoverClose>
            </div>
            <p className="text-muted-foreground text-sm">
              The white arrow shows your view. Gold diamonds mark nearby goals and gold
              arrows point to distant ones.
              {!guide &&
                count > 0 &&
                (tracked
                  ? " Select the same quest again to show all."
                  : " Select a quest to follow it alone.")}
            </p>
            {guide ? (
              <p className="mt-2 flex items-center gap-2 font-semibold">
                <Diamond className="size-4 fill-amber-300 text-amber-800" aria-hidden />
                {guide}
              </p>
            ) : (
              count > 0 && (
                <ul className="mt-2 max-h-52 divide-y overflow-y-auto border-y">
                  {goals.map((goal) => {
                    const bearing = getSectorCompassBearing(sector, goal.sector);
                    return (
                      <li key={goal.id}>
                        <button
                          type="button"
                          className="hover:bg-muted flex min-h-[44px] w-full items-center gap-2 rounded-sm p-2 text-left aria-pressed:bg-amber-500/15"
                          aria-pressed={tracked === goal}
                          onClick={() =>
                            setTrackedId(tracked === goal ? null : goal.id)
                          }
                        >
                          <Diamond
                            className="size-4 shrink-0 fill-amber-300 text-amber-800"
                            aria-hidden
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">
                              {goal.quest}
                            </span>
                            <span className="text-muted-foreground block text-sm">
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
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            )}
            <div className="mt-3 flex gap-2">
              <Button
                className="min-h-[40px] flex-1 gap-2"
                variant="outline"
                type="button"
                aria-pressed={northUp}
                onClick={() => setNorthUp(!northUp)}
              >
                <Compass className="size-5" />
                {northUp ? "North up" : "Camera up"}
              </Button>
              <Button
                className="min-h-[40px] flex-1 gap-2"
                type="button"
                variant="outline"
                onClick={() => {
                  setOpen(false);
                  setCollapsed(true);
                }}
              >
                <Minimize2 className="size-5" />
                Hide map
              </Button>
            </div>
            <Button
              type="button"
              className="mt-2 min-h-[40px] w-full gap-2"
              onClick={() => {
                setOpen(false);
                onOpenWorldMap(tracked?.sector);
              }}
            >
              <Globe className="size-5" />
              {tracked
                ? `Show sector ${tracked.sector} on world map`
                : "Open world map"}
            </Button>
          </PopoverContent>
        </Popover>
      )}
    </aside>
  );
}
