import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import type { OccupationType } from "@/drizzle/constants";

/** The server can leave the sector while the walk to its edge is still animating. */
export const useSectorOccupationCrossing = () => {
  const [departing, setDeparting] = useState<number>();
  const pause = useCancelSectorOccupationRead(setDeparting);
  return { departing, pause, resume: () => setDeparting(undefined) };
};

/** A pending read can report an empty sector once the server commits the departure. */
export const useCancelSectorOccupationRead = (
  onDeparture?: (sector: number) => void,
) => {
  const client = useQueryClient();
  return (sector: number, occupation: OccupationType | null | undefined) => {
    if (occupation !== "GATHERING" && occupation !== "HUNTER") return;
    // Global travel disables the scene. A walk must also block new reads until it settles.
    onDeparture?.(sector);
    const queryKey =
      occupation === "GATHERING"
        ? getQueryKey(api.gathering.sources, { sector }, "query")
        : getQueryKey(api.hunting.getTrails, { sector }, "query");
    const state = client.getQueryState<
      RouterOutputs["gathering"]["sources"] | RouterOutputs["hunting"]["getTrails"]
    >(queryKey);
    if (!state) return;
    // A crossing can unmount FieldAction before it sees the player leave a timed site.
    const hasTimer = Array.isArray(state.data) && state.data.some((site) => site.timer);
    const exact = { queryKey, exact: true };
    if (state.fetchStatus !== "idle") void client.cancelQueries(exact);
    else if (!hasTimer) return;
    // Retry only when this sector is enabled again, including after a rejected crossing.
    void client.invalidateQueries({ ...exact, refetchType: "none" });
  };
};
