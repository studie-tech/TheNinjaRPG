import { ChevronRight, Footprints, PawPrint, Swords, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useHuntingActions } from "@/hooks/useHuntingActions";
import { huntDestination, type LocalHunt } from "@/hooks/useHuntTrails";
import Countdown from "@/layout/Countdown";
import { MapAnchored } from "@/layout/map/MapAnchored";
import { type MapAnchors, TILE_HEX_BOX } from "@/libs/mapAnchors";
import type { SectorCoordinate } from "@/libs/sector-map/types";
import { useUserDataSelector } from "@/utils/UserContext";

/** Follow tracks using normal sector movement. Only a separate deliberate action enters combat. */
export function HuntAction({
  sector,
  trails,
  walk,
  moving,
}: {
  sector: number;
  trails: LocalHunt[];
  walk: (point: SectorCoordinate) => void;
  moving: () => boolean;
}) {
  const { data: position } = useUserDataSelector((u) =>
    u.sector === sector && u.status === "AWAKE"
      ? { x: u.longitude, y: u.latitude }
      : undefined,
  );
  const [selected, select] = useState(0);
  const { message, accept, action, start, pending, pusher, timeDiff } =
    useHuntingActions(undefined, sector);
  const onSite = trails.find((h) => {
    const at = huntDestination(h);
    return at.x === position?.x && at.y === position.y;
  });
  const hunt = onSite ?? trails[selected] ?? trails[0];
  if (!hunt || !position) return null;
  const { session, claim, name, remaining, sign, preparationSeconds } = hunt;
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
  const issue =
    accept.isError ||
    action.isError ||
    start.isError ||
    accept.data?.success === false ||
    action.data?.success === false ||
    start.data?.success === false;
  return (
    <div className="world-glass pointer-events-auto w-full max-w-60 rounded-lg p-2 text-white shadow-lg">
      <div className="flex items-center gap-1 px-1 pb-1 font-semibold">
        <PawPrint aria-hidden className="size-5 shrink-0 text-amber-300" />
        <span className="grow">{name}</span>
        {session ? (
          <Button
            title="Leave trail"
            aria-label="Leave trail"
            size="icon"
            variant="ghost"
            className="size-9 shrink-0"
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
        ) : !onSite && trails.length > 1 ? (
          <Button
            aria-label="Next trail"
            size="icon"
            variant="ghost"
            className="size-9 shrink-0"
            onClick={() => select((selected + 1) % trails.length)}
          >
            <ChevronRight aria-hidden className="size-5" />
          </Button>
        ) : null}
      </div>
      <div className="px-1 pb-2 text-sm text-amber-100">
        {session?.readyAt ? `${remaining} hunts left` : sign}
      </div>
      {!onSite ? (
        <Button
          size="sm"
          className="min-h-10 w-full"
          disabled={pending}
          onClick={() => walk(huntDestination(hunt))}
        >
          <Footprints className="size-4" aria-hidden />
          {session?.readyAt ? "Approach" : "Find tracks"}
        </Button>
      ) : !session?.readyAt ? (
        <Button
          size="sm"
          className="min-h-10 w-full"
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
              className="min-h-10 w-full"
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
      {issue && (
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
  return trails.map((hunt) =>
    (hunt.session?.readyAt ? hunt.path.slice(0, -1) : [hunt.track]).map((point) => (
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
    )),
  );
}
