import { Footprints, Leaf, Pickaxe, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type FieldSite, useGathering } from "@/hooks/useGathering";
import Countdown from "@/layout/Countdown";
import { formatSecondsToTimeDisplay } from "@/utils/time";

/** The same control walks to a nearby source and offers work once the character stands on it. */
export function FieldAction({
  sites,
  sector,
  walk,
  moving,
}: {
  sites: FieldSite[];
  sector: number;
  walk: (point: { x: number; y: number }) => void;
  moving: () => boolean;
}) {
  const { near, timeDiff, interact, pending, issue } = useGathering(sector, sites);
  if (!near) return null;
  const { site, at } = near;
  const { timer, appearance } = site;
  const mine = appearance.kind === "ore" || appearance.kind === "crystal";
  const Icon = mine ? Pickaxe : Leaf;
  const action = (verb: "start" | "finish" | "cancel") => {
    if (!moving()) interact(site, verb);
  };
  return (
    <div className="world-glass pointer-events-auto rounded-lg p-2 text-white shadow-lg">
      <div className="flex items-center gap-2 px-1 pb-1.5 font-semibold">
        <Icon aria-hidden className="size-5" style={{ color: appearance.accent }} />
        {appearance.name}
      </div>
      {!at ? (
        <Button
          size="sm"
          className="min-h-10 w-full"
          onClick={() => walk({ x: site.x, y: site.y })}
        >
          <Footprints className="size-4" aria-hidden /> Approach
        </Button>
      ) : !timer ? (
        <Button
          size="sm"
          disabled={pending}
          className="min-h-10 w-full"
          onClick={() => action("start")}
        >
          {mine ? "Mine" : "Gather"} · {formatSecondsToTimeDisplay(site.seconds)}
        </Button>
      ) : (
        <div className="flex items-center gap-2">
          <div className="grow px-1 text-center font-medium tabular-nums">
            <Countdown
              key={timer.id}
              targetDate={new Date(timer.deadline)}
              timeDiff={timeDiff}
              format={(ms) =>
                `${mine ? "Mining" : "Gathering"} · ${Math.ceil(ms / 1000)}s`
              }
              onEndShow={
                <Button
                  size="sm"
                  disabled={pending}
                  className="min-h-10 w-full"
                  onClick={() => action("finish")}
                >
                  Collect
                </Button>
              }
            />
          </div>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Stop gathering"
            title="Stop gathering"
            disabled={pending}
            className="size-10"
            onClick={() => action("cancel")}
          >
            <X aria-hidden className="size-5" />
          </Button>
        </div>
      )}
      {issue && (
        <p role="alert" className="mt-1 max-w-56 text-sm text-amber-100">
          {issue}
        </p>
      )}
    </div>
  );
}
