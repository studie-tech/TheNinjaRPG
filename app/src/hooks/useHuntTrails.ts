import { useLayoutEffect, useMemo, useRef } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { hasHuntTrails } from "@/libs/hunting/quarry";
import { getNeighborCoordinates } from "@/libs/sector-map/validation";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { facingApproach, storyActorUser } from "@/libs/storyActors";
import { useUserInfo } from "@/utils/UserContext";

export type LocalHunt = RouterOutputs["hunting"]["getTrails"]["trails"][number];

/** The track admits preparation. The last footprint is the safe approach to the quarry. */
export const huntDestination = (hunt: LocalHunt) =>
  hunt.session?.readyAt ? hunt.approach : hunt.track;

/** Publish one personal quarry after the story and residents. The frame loop reuses its roster. */
export function useHuntTrails(
  sector: number,
  active: boolean,
  anchors: readonly { key: string }[] | undefined,
  onChange: () => void,
) {
  const enabled = active && hasHuntTrails(sector, anchors);
  const query = api.hunting.getTrails.useQuery(
    { sector },
    // A read that outlives a border crossing can report the abandoned sector as empty.
    { enabled, refetchOnMount: "always", trpc: { abortOnUnmount: true } },
  );
  const { timeDiff } = useUserInfo();
  useRefreshAt(
    query.data?.cooldowns ?? [],
    () => void query.refetch(),
    timeDiff,
    enabled,
    query.data?.serverTime,
    sector,
  );
  const trails = enabled ? query.data?.trails : undefined;
  const prepared = trails?.find((h) => h.session?.readyAt);
  const cast = useMemo(() => {
    const session = prepared?.session;
    if (!prepared || !session?.readyAt || !prepared.art) return;
    // The flight ends by the server's preparation deadline. Reopening the map cannot replay it.
    const steps = prepared.motion.length - 1;
    const side = getNeighborCoordinates(prepared.approach).findIndex(
      (p) => p.x === prepared.target.x && p.y === prepared.target.y,
    );
    const stepMs = Math.max(
      1,
      Math.min(
        prepared.behavior === "ambush" ? 450 : 650,
        (prepared.preparationSeconds * 1000) / Math.max(1, steps),
      ),
    );
    const actor = storyActorUser({
      avatar: prepared.art.avatar,
      appearance: prepared.art.spriteAppearance,
      id: `hunt:${session.id}:${prepared.claim.used}`,
      name: prepared.name,
      sector: prepared.sector,
      at: prepared.target,
      walk: {
        tiles: prepared.motion,
        facing: facingApproach[side],
        startAt: session.readyAt.getTime() - steps * stepMs,
        stepMs,
      },
    });
    let base: SectorUser[] | undefined;
    let combined: SectorUser[] = [];
    return {
      placement: actor.npcPlacementId,
      focus: {
        placementId: actor.npcPlacementId,
        track: prepared.track,
        approach: prepared.approach,
        target: prepared.target,
      },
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
    // A failed cooldown refresh can leave other trails visible while the renewed one is missing.
    retry:
      enabled && query.isError && !query.isFetching
        ? () => void query.refetch()
        : undefined,
  };
}
