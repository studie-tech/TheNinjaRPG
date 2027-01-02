import { ChevronDown, Footprints, Leaf, Pickaxe, X } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { toast } from "@/components/ui/use-toast";
import { useActivityBonusRefresh } from "@/hooks/useActivityBonusRefresh";
import { type FieldSite, useGathering } from "@/hooks/useGathering";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import Countdown from "@/layout/Countdown";
import { getActivityBonuses } from "@/libs/activityBonuses";
import { formatSecondsToTimeDisplay, reduceActivitySeconds } from "@/utils/time";
import { selectUserWithoutPosition, useUserDataSelector } from "@/utils/UserContext";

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
  const resourceId = useId();
  if (!near) return <LocalResources sites={sites} walk={walk} />;
  const { site, at } = near;
  const { timer, appearance } = site;
  const mine = appearance.kind === "ore" || appearance.kind === "crystal";
  const stop = mine ? "Stop mining" : "Stop gathering";
  const Icon = mine ? Pickaxe : Leaf;
  const action = (verb: "start" | "finish" | "cancel") => {
    if (moving()) {
      toast({ description: "Wait until you finish walking.", duration: 2000 });
      return;
    }
    interact(site, verb);
  };
  return (
    <div className="world-glass bg-background pointer-events-auto rounded-lg p-2 text-white shadow-lg">
      {timer || sites.length === 1 ? (
        <div className="flex items-center gap-2 px-1 pb-1.5 font-semibold">
          <Icon aria-hidden className="size-5" style={{ color: appearance.accent }} />
          <span id={resourceId}>{appearance.name}</span>
        </div>
      ) : (
        <LocalResources
          sites={sites}
          walk={walk}
          nearby={appearance}
          resourceId={resourceId}
        />
      )}
      {!at ? (
        <Button
          size="sm"
          aria-describedby={resourceId}
          className="min-h-10 w-full any-pointer-coarse:min-h-[44px] any-pointer-coarse:text-base"
          onClick={() => walk({ x: site.x, y: site.y })}
        >
          <Footprints className="size-4" aria-hidden /> Approach
        </Button>
      ) : !timer ? (
        <Button
          size="sm"
          aria-describedby={resourceId}
          disabled={pending}
          className="min-h-10 w-full any-pointer-coarse:min-h-[44px] any-pointer-coarse:text-base"
          onClick={() => action("start")}
        >
          {mine ? "Mine" : "Gather"} · <FieldDuration seconds={site.seconds} />
        </Button>
      ) : (
        <div className="flex items-center gap-2">
          <div className="grow px-1 text-center font-medium tabular-nums">
            <Countdown
              key={timer.id}
              targetDate={new Date(timer.deadline)}
              timeDiff={timeDiff}
              format={(ms) => {
                // Clock drift can put the estimated server time just before the start.
                const left = Math.min(ms, timer.deadline - timer.start);
                return `${mine ? "Mining" : "Gathering"} · ${Math.ceil(left / 1000)}s`;
              }}
              onEndShow={
                <Button
                  size="sm"
                  aria-describedby={resourceId}
                  disabled={pending}
                  className="min-h-10 w-full any-pointer-coarse:min-h-[44px] any-pointer-coarse:text-base"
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
            aria-label={stop}
            aria-describedby={resourceId}
            title={stop}
            disabled={pending}
            className="size-10 shrink-0 any-pointer-coarse:size-[44px]"
            onClick={() => action("cancel")}
          >
            <X aria-hidden className="size-5" />
          </Button>
        </div>
      )}
      {timer && at && !issue && (
        <p className="px-1 text-center text-sm text-amber-100">
          Stay until you collect.
        </p>
      )}
      {issue && (
        <p role="alert" className="mt-1 max-w-56 text-sm text-amber-100">
          {issue}
        </p>
      )}
    </div>
  );
}

/** Only preview reductions when standing on a site. Once started, the saved timer wins. */
function FieldDuration({ seconds }: { seconds: number }) {
  const { data: user, timeDiff } = useUserDataSelector(selectUserWithoutPosition);
  // The profile provider owns fetching. A time boundary can change the preview
  // even when a refresh returns identical equipment and meal records.
  const [now, setNow] = useState(Date.now);
  const refresh = () => setNow(Date.now());
  useActivityBonusRefresh(user, refresh);
  const meal = user?.raidBuffs?.find((buff) => buff.itemId);
  useRefreshAt([meal?.createdAt, meal?.expiresAt], refresh, timeDiff);
  const time = new Date(Math.max(now, Date.now()) - timeDiff);
  const reduction = user ? getActivityBonuses(user, time).gatheringReductionPercent : 0;
  return formatSecondsToTimeDisplay(reduceActivitySeconds(seconds, reduction));
}

/** A short route list also works on maps with no minimap or a collapsed compass. */
function LocalResources({
  sites,
  walk,
  nearby,
  resourceId,
}: {
  sites: FieldSite[];
  nearby?: FieldSite["appearance"];
  resourceId?: string;
  walk: (point: { x: number; y: number }) => void;
}) {
  const headingId = useId();
  const Icon = nearby?.kind === "ore" || nearby?.kind === "crystal" ? Pickaxe : Leaf;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={
            nearby
              ? "flex min-h-11 w-full items-center gap-2 rounded-sm px-1 hover:bg-amber-100/10 any-pointer-coarse:min-h-[44px]"
              : "world-glass bg-background pointer-events-auto flex min-h-11 items-center gap-2 rounded-full px-3 text-white shadow any-pointer-coarse:min-h-[44px]"
          }
          aria-label={
            nearby
              ? `${nearby.name} · Find resources in this sector`
              : "Find resources in this sector"
          }
        >
          <Icon
            aria-hidden
            className="size-5 text-lime-300"
            style={{ color: nearby?.accent }}
          />
          <span id={resourceId} className="font-semibold">
            {nearby?.name ?? "Resources"}
          </span>
          {nearby && <ChevronDown aria-hidden className="ml-auto size-4" />}
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-labelledby={headingId}
        align="end"
        side="top"
        collisionPadding={10}
        data-map-hud=""
        className="world-glass world-preview z-[70] max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-3"
      >
        <div className="flex items-center justify-between">
          <h2 id={headingId} className="text-primary font-serif text-lg font-bold">
            In this sector
          </h2>
          <PopoverClose
            aria-label="Close resources"
            className="grid size-10 place-items-center rounded-full any-pointer-coarse:size-[44px]"
          >
            <X className="size-5" />
          </PopoverClose>
        </div>
        <ul className="divide-y divide-amber-100/20">
          {sites.map(({ questId, appearance, x, y }) => {
            const Icon =
              appearance.kind === "ore" || appearance.kind === "crystal"
                ? Pickaxe
                : Leaf;
            return (
              <li key={questId}>
                <PopoverClose
                  className="flex min-h-[44px] w-full items-center gap-2 rounded-sm p-2 text-left hover:bg-amber-100/10"
                  onClick={() => walk({ x, y })}
                >
                  <Icon
                    style={{ color: appearance.accent }}
                    className="size-5 shrink-0"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{appearance.name}</span>
                    <span className="text-sm text-amber-100/80">
                      {x}, {y}
                    </span>
                  </span>
                  <Footprints className="size-4" aria-hidden /> Walk
                </PopoverClose>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
