import { ChevronRight, Footprints, PawPrint, Swords, X } from "lucide-react";
import { type RefObject, useId, useLayoutEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useHuntingActions } from "@/hooks/useHuntingActions";
import { huntDestination, type LocalHunt } from "@/hooks/useHuntTrails";
import Countdown from "@/layout/Countdown";
import { MapAnchored } from "@/layout/map/MapAnchored";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { huntingAllowanceLabel } from "@/libs/hunting/contracts";
import { type MapAnchors, TILE_HEX_BOX } from "@/libs/mapAnchors";
import type { TravelSnapshot } from "@/libs/rendering/scenes/travel";
import type { SectorCoordinate } from "@/libs/sector-map/types";
import { useUserDataSelector } from "@/utils/UserContext";

/** Follow tracks using normal sector movement. Only a separate deliberate action enters combat. */
export function HuntAction({
  sector,
  trails,
  walk,
  moving,
  signRef,
}: {
  sector: number;
  trails: LocalHunt[];
  walk: (point: SectorCoordinate) => void;
  moving: () => boolean;
  signRef: RefObject<TravelSnapshot["huntSign"]>;
}) {
  const { data: position } = useUserDataSelector((u) =>
    u.sector === sector && canAttemptAwakeAction(u)
      ? { x: u.longitude, y: u.latitude }
      : undefined,
  );
  const quarryId = useId();
  const allowanceId = useId();
  const [selected, select] = useState<{ id: string; from?: string }>();
  const { message, accept, action, start, pending, pusher, timeDiff } =
    useHuntingActions(undefined, sector);
  const underfoot = trails.find((h) => {
    const at = huntDestination(h);
    return at.x === position?.x && at.y === position.y;
  });
  const selectedHunt = trails.find((h) => h.contractId === selected?.id);
  const hunt =
    underfoot && underfoot.contractId !== selected?.from
      ? underfoot
      : (selectedHunt ?? trails[0]);
  const onSite = underfoot === hunt;
  // Only the visible Track prompt can open a view down the first stretch of trail.
  useLayoutEffect(() => {
    if (!onSite || !hunt || hunt.session?.readyAt || !hunt.path[0]) return;
    signRef.current = { sector, track: hunt.track, target: hunt.path[0] };
    return () => {
      signRef.current = undefined;
    };
  }, [signRef, onSite, hunt, sector]);
  if (!hunt || !position) return null;
  const { session, claim, name, remaining, sign, preparationSeconds } = hunt;
  const allowance = huntingAllowanceLabel(hunt.rank, remaining);
  const track = () => {
    if (pending || moving()) return;
    if (!session)
      accept.mutate({
        habitatId: hunt.habitatId,
        contractId: hunt.contractId,
        version: null,
        trail: claim,
      });
    else
      action.mutate({
        id: session.id,
        version: session.version,
        action: "prepare",
        trail: claim,
      });
  };
  const next = trails[(trails.indexOf(hunt) + 1) % trails.length];
  const reaction =
    hunt.behavior === "ambush"
      ? "Watch for an ambush"
      : hunt.behavior === "guard"
        ? "It guards its ground"
        : "Follow the tracks";
  return (
    <div className="world-glass bg-background pointer-events-auto w-full max-w-60 rounded-lg p-2 text-white shadow-lg any-pointer-coarse:w-60 any-pointer-coarse:max-w-full any-pointer-coarse:text-base">
      <div className="flex items-center gap-1 px-1 pb-1 font-semibold max-sm:any-pointer-coarse:-mx-2 max-sm:any-pointer-coarse:gap-0 max-sm:any-pointer-coarse:tracking-tight">
        <PawPrint
          aria-hidden
          className="size-5 shrink-0 text-amber-300 max-sm:any-pointer-coarse:hidden"
        />
        <span id={quarryId} className="min-w-0 grow wrap-anywhere">
          {name}
        </span>
        {session ? (
          <Button
            title="Leave trail"
            aria-label="Leave trail"
            aria-describedby={quarryId}
            size="icon"
            variant="ghost"
            className="size-9 shrink-0 any-pointer-coarse:size-[44px]"
            disabled={pending}
            onClick={() =>
              action.mutate({
                id: session.id,
                version: session.version,
                action: "finish",
              })
            }
          >
            <X aria-hidden className="size-4" />
          </Button>
        ) : next && next !== hunt ? (
          <Button
            aria-label="Next trail"
            aria-description={next.name}
            size="icon"
            variant="ghost"
            className="size-9 shrink-0 any-pointer-coarse:size-[44px]"
            disabled={pending}
            onClick={() => select({ id: next.contractId, from: underfoot?.contractId })}
          >
            <ChevronRight aria-hidden className="size-5" />
          </Button>
        ) : null}
      </div>
      <div
        id={allowanceId}
        className="px-1 pb-2 text-sm wrap-anywhere text-amber-100 any-pointer-coarse:text-base max-sm:any-pointer-coarse:-mx-2 max-sm:any-pointer-coarse:tracking-tight"
      >
        {session?.readyAt && !onSite ? (
          <Countdown
            targetDate={session.readyAt}
            timeDiff={timeDiff}
            format={(ms) => `${reaction} · ${Math.ceil(ms / 1000)}s`}
            onEndShow={allowance}
          />
        ) : session?.readyAt ? (
          allowance
        ) : (
          sign
        )}
      </div>
      {!onSite ? (
        <Button
          size="sm"
          aria-describedby={quarryId}
          className="min-h-10 w-full any-pointer-coarse:min-h-[44px] any-pointer-coarse:text-base"
          disabled={pending}
          onClick={() => walk(huntDestination(hunt))}
        >
          <Footprints className="size-4" aria-hidden />
          {session?.readyAt ? "Approach" : "Find tracks"}
        </Button>
      ) : !session?.readyAt ? (
        <Button
          size="sm"
          aria-describedby={quarryId}
          className="min-h-10 w-full any-pointer-coarse:min-h-[44px] any-pointer-coarse:text-base"
          disabled={pending}
          onClick={track}
        >
          Track · {preparationSeconds}s
        </Button>
      ) : (
        <Countdown
          key={session.id}
          targetDate={session.readyAt}
          timeDiff={timeDiff}
          className="block p-2 text-center font-medium tabular-nums"
          format={(ms) => `Tracking · ${Math.ceil(ms / 1000)}s`}
          onEndShow={
            <Button
              size="sm"
              aria-describedby={`${quarryId} ${allowanceId}`}
              className="min-h-10 w-full any-pointer-coarse:min-h-[44px] any-pointer-coarse:text-base"
              disabled={pending}
              onClick={() => {
                if (!moving())
                  start.mutate({
                    id: session.id,
                    originSocketId: pusher?.connection.socket_id,
                    trail: { ...claim, version: session.version },
                  });
              }}
            >
              <Swords className="size-4" aria-hidden />
              Hunt
            </Button>
          }
        />
      )}
      {message && !pending && (
        <p role="alert" className="mt-1 px-1 text-sm text-amber-100">
          {message}
        </p>
      )}
    </div>
  );
}

/** Signs live on terrain. A reserved trail shows the paw prints up to the hunter's stopping point. */
export function HuntTracks({
  trails,
  anchors,
}: {
  trails: LocalHunt[];
  anchors: MapAnchors;
}) {
  const { data: position } = useUserDataSelector((u) => ({
    x: u.longitude,
    y: u.latitude,
  }));
  return trails.map((hunt) => {
    const path = hunt.session?.readyAt ? hunt.path.slice(0, -1) : [hunt.track];
    const crossed = path.findIndex((p) => p.x === position?.x && p.y === position.y);
    return path.slice(crossed + 1).map((point) => (
      <MapAnchored
        key={`${hunt.contractId}:${point.x},${point.y}`}
        anchors={anchors}
        anchor={{ kind: "tile", sector: hunt.sector, ...point }}
        box={TILE_HEX_BOX}
        className="grid place-items-center"
      >
        <PawPrint
          className="size-[44%] max-h-8 max-w-8 -rotate-12 fill-amber-200 text-amber-950 drop-shadow-md"
          strokeWidth={1.5}
        />
      </MapAnchored>
    ));
  });
}
