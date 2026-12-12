import { redirect } from "next/navigation";

/** Preserve existing investigation links at the canonical Content Log view. */
export default function StaffAudit() {
  redirect("/manual/logs?view=staff");
}
