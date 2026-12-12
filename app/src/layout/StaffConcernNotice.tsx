import { Info } from "lucide-react";
import Link from "@/layout/Link";

/** Neutral reporting guidance attached to messages discussing suspected staff misconduct. */
export function StaffConcernNotice() {
  return (
    <aside
      aria-label="Reporting staff concerns"
      className="bg-muted/50 mt-2 flex gap-2 rounded-md border p-2 text-xs"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="space-y-1">
        <p>
          We take indications of staff corruption very seriously. Please{" "}
          <Link href="/support/create" className="text-primary underline">
            report specific incidents
          </Link>{" "}
          with dates, usernames and relevant links so we can investigate.
        </p>
        <p>
          Check the{" "}
          <Link href="/manual/logs" className="text-primary font-semibold underline">
            Content Log
          </Link>{" "}
          for relevant changes to include in your report.
        </p>
        <p>
          See our{" "}
          <Link href="/manual/staff#staff-concerns" className="text-primary underline">
            staff guidelines and reporting process
          </Link>
          . This automated note does not determine whether misconduct occurred.
        </p>
      </div>
    </aside>
  );
}
