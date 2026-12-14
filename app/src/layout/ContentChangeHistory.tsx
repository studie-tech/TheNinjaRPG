"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import Loader from "@/layout/Loader";

const History = dynamic(
  () => import("@/layout/ActionLog").then((module) => module.ActionLogEntries),
  { loading: () => <Loader explanation="Loading change history" /> },
);

/** History is fetched only when requested, using the existing content log and exact content identity. */
export function ContentChangeHistory(props: {
  id: string;
  type: "jutsu" | "bloodline" | "item";
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      id="change-history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="mt-4"
    >
      <summary className="cursor-pointer font-semibold">Change history</summary>
      <p className="text-muted-foreground my-2 text-sm">
        Recorded changes and public reasons, newest first. Older entries may have no
        explanation; these records do not reconstruct every past version.
      </p>
      {open && <History state={{ logtype: props.type }} relatedId={props.id} />}
    </details>
  );
}
