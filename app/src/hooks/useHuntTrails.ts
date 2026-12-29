import { useLayoutEffect, useMemo, useRef } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { hasHuntTrails } from "@/libs/hunting/trails";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { storyActorUser } from "@/libs/storyActors";

export type LocalHunt = RouterOutputs["hunting"]["getTrails"][number];

/** The track admits preparation. The last footprint is the safe approach to the quarry. */
export const huntDestination = (hunt: LocalHunt) =>
  hunt.session?.readyAt ? hunt.approach : hunt.track;

/** Publish one personal quarry after the story and residents. The frame loop reuses its roster. */
export function useHuntTrails(sector: number, active: boolean, onChange: () => void) {
  const enabled = active && hasHuntTrails(sector);
  const query = api.hunting.getTrails.useQuery(
    { sector },
    { enabled, refetchOnMount: "always" },
  );
  const trails = enabled ? query.data : undefined;
  const prepared = trails?.find((h) => h.session?.readyAt);
  const cast = useMemo(() => {
    const session = prepared?.session;
    if (!prepared || !session?.readyAt || !prepared.art) return;
    // The flight ends by the server's preparation deadline. Reopening the map cannot replay it.
    const steps = prepared.path.length - 1;
    const stepMs = Math.max(
      1,
      Math.min(650, (prepared.preparationSeconds * 1000) / steps),
    );
    const actor = storyActorUser({
      ...prepared.art,
      id: `hunt:${session.id}:${prepared.claim.used}`,
      name: prepared.name,
      sector: prepared.sector,
      at: prepared.target,
      walk: {
        tiles: prepared.path,
        startAt: session.readyAt.getTime() - steps * stepMs,
        stepMs,
      },
    });
    let base: SectorUser[] | undefined;
    let combined: SectorUser[] = [];
    return {
      placement: actor.npcPlacementId,
      sector: prepared.sector,
      approach: prepared.approach,
      withQuarry: (users: SectorUser[]) => {
        if (base !== users) {
          base = users;
          combined = [...users, actor];
        }
        return combined;
      },
    };
  }, [prepared]);
  const current = useRef(cast);
  useLayoutEffect(() => {
    if (current.current === cast) return;
    current.current = cast;
    onChange();
  }, [cast, onChange]);
  return {
    trails,
    cast: current,
    error: enabled && query.error,
    refetch: query.refetch,
  };
}
