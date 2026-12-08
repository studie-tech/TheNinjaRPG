import { Filter } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiSelect } from "@/components/ui/multi-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { UserRanks, UserRoles } from "@/drizzle/constants";
import { isStaffRole } from "@/utils/permissions";
import { capitalizeFirstLetter } from "@/utils/string";
import { getUtcDayKey, getUtcDayWindowStart } from "@/utils/time";
import {
  type ReportStatisticsInput,
  reportStatisticsSchema,
} from "@/validators/reports";

/** Keep date edits together until validated, while roster filters apply immediately. */
export function ReportStatisticsFiltering({
  value,
  onChange,
  search,
  onSearchChange,
  ranks,
  onRanksChange,
  roles,
  onRolesChange,
}: Props) {
  const [draft, setDraft] = useState(value);
  const validation = reportStatisticsSchema.safeParse(draft);
  const dateError = !validation.success
    ? validation.error.issues[0]?.message
    : draft.startDate > getUtcDayKey()
      ? "Start date cannot be in the future."
      : undefined;
  const defaults = reportStatisticsPreset(30);
  const count =
    Number(!!search.trim()) +
    Number(ranks.length > 0) +
    Number(roles.length > 0) +
    Number(
      value.startDate !== defaults.startDate || value.endDate !== defaults.endDate,
    ) +
    Number(value.interval !== defaults.interval);
  const choosePreset = (days: number) => {
    const next = { ...reportStatisticsPreset(days), interval: draft.interval };
    setDraft(next);
    onChange(next);
  };

  return (
    <Popover modal>
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant="outline"
          count={count}
          hoverText="Filter"
          aria-label="Filter"
        >
          <Filter className="h-6 w-6 hover:text-orange-500" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Report statistics filters"
        className="max-h-[var(--radix-popover-content-available-height)] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto"
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="report-stats-search">Find staff</Label>
            <Input
              id="report-stats-search"
              placeholder="Search staff name"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
            />
          </div>
          <div>
            <Label>User ranks</Label>
            <MultiSelect
              aria-label="User ranks"
              options={UserRanks.map((rank) => ({ value: rank, label: rank }))}
              selected={ranks}
              onChange={onRanksChange}
              placeholder="All ranks"
            />
          </div>
          <div>
            <Label>User roles</Label>
            <MultiSelect
              aria-label="User roles"
              options={UserRoles.filter(isStaffRole).map((role) => ({
                value: role,
                label: capitalizeFirstLetter(role),
              }))}
              selected={roles}
              onChange={onRolesChange}
              placeholder="All staff roles"
            />
          </div>
          <form
            className="space-y-3 border-t pt-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (validation.success && !dateError) onChange(validation.data);
            }}
          >
            <fieldset>
              <legend className="mb-2 text-xs font-medium">Date range · UTC</legend>
              <div className="flex flex-wrap gap-2">
                {[7, 30, 90, 365].map((days) => (
                  <Button
                    key={days}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => choosePreset(days)}
                  >
                    {days} days
                  </Button>
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="report-stats-start">Start date</Label>
                <Input
                  id="report-stats-start"
                  type="date"
                  value={draft.startDate}
                  max={getUtcDayKey()}
                  onChange={(event) =>
                    setDraft({ ...draft, startDate: event.target.value })
                  }
                />
              </div>
              <div>
                <Label htmlFor="report-stats-end">End date</Label>
                <Input
                  id="report-stats-end"
                  type="date"
                  value={draft.endDate}
                  max={getUtcDayKey()}
                  onChange={(event) =>
                    setDraft({ ...draft, endDate: event.target.value })
                  }
                />
              </div>
              <div>
                <Label htmlFor="report-stats-interval">Group by</Label>
                <select
                  id="report-stats-interval"
                  className="border-input bg-background flex h-10 w-full rounded-md border px-3 py-2 text-sm"
                  value={draft.interval}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      interval: event.target.value as ReportStatisticsInput["interval"],
                    })
                  }
                >
                  <option value="daily">Day</option>
                  <option value="weekly">Week</option>
                </select>
              </div>
              <Button
                className="self-end"
                type="submit"
                size="sm"
                disabled={!!dateError}
              >
                Apply dates
              </Button>
            </div>
            {dateError && (
              <p role="alert" className="text-destructive text-sm">
                {dateError}
              </p>
            )}
          </form>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => {
              setDraft(defaults);
              onChange(defaults);
              onSearchChange("");
              onRanksChange([]);
              onRolesChange([]);
            }}
          >
            Reset filters
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Use one clock snapshot so inclusive UTC presets remain stable across midnight. */
export const reportStatisticsPreset = (
  days: number,
  now = new Date(),
): ReportStatisticsInput => ({
  startDate: getUtcDayKey(getUtcDayWindowStart(days, now)),
  endDate: getUtcDayKey(now),
  interval: "daily",
});

type Props = {
  value: ReportStatisticsInput;
  onChange: (value: ReportStatisticsInput) => void;
  search: string;
  onSearchChange: (value: string) => void;
  ranks: string[];
  onRanksChange: Dispatch<SetStateAction<string[]>>;
  roles: string[];
  onRolesChange: Dispatch<SetStateAction<string[]>>;
};
