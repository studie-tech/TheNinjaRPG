"use client";

import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import type { UserWithRelations } from "@/routers/profile";
import { useUserDataRef } from "@/utils/UserContext";

/** Only the scene fetches presence. The subtitle follows its cached village without waking a hidden map. */
export const TravelSectorLabel = ({ sector }: { sector: number }) => {
  const { data: name } = api.travel.getSectorData.useQuery(
    { sector },
    {
      enabled: false,
      select: (data) => data?.sectorData?.village?.name ?? null,
      notifyOnChangeProps: ["data"],
    },
  );
  return (
    <>
      Sector {sector}
      {name ? ` (${name})` : ""}
    </>
  );
};

/**
 * Confirmed coordinates update one subtitle text node without reconciling the travel controls.
 * A fixed minimum width keeps movement from shifting the header around them, and
 * `translate="no"` keeps page translation from re-translating the numbers after every step.
 */
export const TravelPositionLabel = () => {
  const label = useRef<HTMLSpanElement>(null);
  const user = useUserDataRef((next) => {
    if (label.current) label.current.textContent = positionText(next);
  });
  useEffect(() => {
    if (label.current) label.current.textContent = positionText(user.current);
  }, [user]);
  return (
    <span ref={label} translate="no" className="inline-block min-w-[6ch] tabular-nums">
      {positionText(user.current)}
    </span>
  );
};

const positionText = (user: UserWithRelations) =>
  user ? `${user.longitude}, ${user.latitude}` : "";
