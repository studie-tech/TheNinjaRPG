"use client";

import {
  buildFilter,
  ContentFiltering,
  defineFilteringSchema,
  useContentFiltering,
} from "@/layout/ContentFiltering";
import { humanizeConstant } from "@/utils/string";
import { STAFF_AUDIT_KINDS } from "@/validators/staffAudit";

const STAFF_AUDIT_FILTERING_SCHEMA = defineFilteringSchema({
  fields: [
    {
      id: "search",
      label: "Player, source, correlation or copy ID",
      type: "text",
      defaultValue: "",
      doubleWidth: true,
      normalizeForFilter: (value: string) => value.trim().slice(0, 191) || undefined,
    },
    {
      id: "kind",
      label: "Event type",
      type: "single-select",
      defaultValue: "all",
      includeNone: true,
      noneOption: { value: "all", label: "All event types" },
      emptyValues: ["all"],
      doubleWidth: true,
      options: STAFF_AUDIT_KINDS.map((value) => ({
        value,
        label: humanizeConstant(value),
      })),
    },
    { id: "startDate", label: "From (UTC)", type: "date", defaultValue: "" },
    { id: "endDate", label: "Through (UTC)", type: "date", defaultValue: "" },
  ] as const,
});

/** Standard header filtering for the selected staff member's public receipts. */
export default function StaffAuditFiltering({
  state,
}: {
  state: StaffAuditFilteringState;
}) {
  return (
    <ContentFiltering
      schema={STAFF_AUDIT_FILTERING_SCHEMA}
      state={state}
      triggerButtonId="filter-staff-audit"
    />
  );
}

/** Build the endpoint filters without changing the selected audit subject. */
export const getStaffAuditFilter = (state: StaffAuditFilteringState) =>
  buildFilter(state, STAFF_AUDIT_FILTERING_SCHEMA);

/** Keep audit filter controls and debounced endpoint inputs in the shared filtering system. */
export const useStaffAuditFiltering = () =>
  useContentFiltering(STAFF_AUDIT_FILTERING_SCHEMA);

export type StaffAuditFilteringState = ReturnType<typeof useStaffAuditFiltering>;
