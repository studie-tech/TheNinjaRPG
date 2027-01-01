import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import type { OccupationType } from "@/drizzle/constants";

/** The server can leave the sector while the walk to its edge is still animating. */
export const useSectorOccupationCrossing = () => {
  const client = useQueryClient();
  const [departing, setDeparting] = useState<number>();
  const pause = (sector: number, occupation: OccupationType | null | undefined) => {
    if (occupation !== "GATHERING" && occupation !== "HUNTER") return;
    // Block new cooldown and eligibility reads until the profile settles.
    setDeparting(sector);
    const queryKey =
      occupation === "GATHERING"
        ? getQueryKey(api.gathering.sources, { sector }, "query")
        : getQueryKey(api.hunting.getTrails, { sector }, "query");
    const state = client.getQueryState(queryKey);
    if (!state || state.fetchStatus === "idle") return;
    const exact = { queryKey, exact: true };
    void client.cancelQueries(exact);
    // A cancelled refresh may have an older result. Retry when this sector is
    // enabled again, including immediately if the crossing was rejected.
    void client.invalidateQueries({ ...exact, refetchType: "none" });
  };
  return { departing, pause, resume: () => setDeparting(undefined) };
};
