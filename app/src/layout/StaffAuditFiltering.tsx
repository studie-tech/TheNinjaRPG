"use client";

import {
  buildFilter,
  ContentFiltering,
  defineFilteringSchema,
  useContentFiltering,
} from "@/layout/ContentFiltering";
import { AUDIT_CATEGORIES, AUDIT_UNITS } from "@/libs/staffAuditInvestigation";
import { humanizeConstant } from "@/utils/string";
import { STAFF_AUDIT_KINDS } from "@/validators/staffAudit";

const STAFF_AUDIT_FILTERING_SCHEMA = defineFilteringSchema({
  fields: [
    {
      id: "search",
      label: "Record or related ID",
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
    {
      id: "order",
      label: "History order",
      type: "single-select",
      defaultValue: "newest",
      emptyValues: ["newest"],
      options: [
        { value: "newest", label: "Newest first" },
        { value: "oldest", label: "Oldest first" },
      ],
      doubleWidth: true,
    },
    {
      id: "text",
      label: "Search loaded names & changes",
      type: "text",
      defaultValue: "",
      doubleWidth: true,
    },
    {
      id: "category",
      label: "Loaded activity",
      type: "single-select",
      defaultValue: "all",
      includeNone: true,
      noneOption: { value: "all", label: "All activities" },
      emptyValues: ["all"],
      options: Object.entries(AUDIT_CATEGORIES).map(([value, label]) => ({
        value,
        label,
      })),
    },
    {
      id: "relationship",
      label: "Account involvement",
      type: "single-select",
      defaultValue: "all",
      includeNone: true,
      noneOption: { value: "all", label: "Any involvement" },
      emptyValues: ["all"],
      options: [
        { value: "acted", label: "Acted on a record" },
        { value: "received", label: "Named as related account" },
        { value: "self", label: "Explicit self changes" },
        { value: "unknown", label: "Missing an account" },
      ],
    },
    {
      id: "evidence",
      label: "Evidence type",
      type: "single-select",
      defaultValue: "all",
      includeNone: true,
      noneOption: { value: "all", label: "All evidence" },
      emptyValues: ["all"],
      options: [
        { value: "change", label: "Action logs" },
        { value: "transfer", label: "Bank transfer records" },
        { value: "delivery", label: "Granted receipts" },
        { value: "state", label: "Listings, offers & states" },
        { value: "record", label: "Other recorded activity" },
      ],
    },
    {
      id: "unit",
      label: "Recorded amount currency",
      type: "single-select",
      defaultValue: "all",
      includeNone: true,
      noneOption: { value: "all", label: "Any / no amount" },
      emptyValues: ["all"],
      options: AUDIT_UNITS.map((value) => ({ value, label: value })),
    },
    {
      id: "minimum",
      label: "Minimum magnitude (chosen currency)",
      type: "number",
      defaultValue: undefined,
    },
    { id: "startDate", label: "From (UTC)", type: "date", defaultValue: "" },
    { id: "endDate", label: "Through (UTC)", type: "date", defaultValue: "" },
  ] as const,
});

/** Standard header filtering for the selected staff member's retained records. */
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
export const getStaffAuditFilter = (state: StaffAuditFilteringState) => {
  const filter = buildFilter(state, STAFF_AUDIT_FILTERING_SCHEMA);
  // Evidence filters reuse redacted records; only range/order/source IDs reach the database.
  for (const key of ["text", "category", "relationship", "evidence", "unit", "minimum"])
    delete filter[key];
  return filter;
};

/** Keep audit filter controls and debounced endpoint inputs in the shared filtering system. */
export const useStaffAuditFiltering = () =>
  useContentFiltering(STAFF_AUDIT_FILTERING_SCHEMA);

export type StaffAuditFilteringState = ReturnType<typeof useStaffAuditFiltering>;
