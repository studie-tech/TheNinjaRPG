"use client";

import { ChevronDown, Pencil } from "lucide-react";
import type React from "react";
import { useId, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LOADOUT_NAME_MAX_LENGTH } from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import Loader from "@/layout/Loader";
import { useUserDataSelector } from "@/utils/UserContext";

interface LoadoutData {
  id: string;
  name?: string;
}

interface LoadoutSelectorConfig<T extends LoadoutData> {
  query: {
    data: T[] | undefined;
    isFetching: boolean;
  };
  selectMutation: {
    mutate: (variables: { id: string }) => void;
    isPending: boolean;
  };
  renameMutation?: {
    mutate: (variables: { id: string; name: string }) => void;
    isPending: boolean;
  };
  maxLoadoutsFn: (userData: UserData) => number;
  getSelectedId: (userData: UserData) => string | null;
}

interface LoadoutSelectorProps<T extends LoadoutData>
  extends LoadoutSelectorDisplayProps {
  config: LoadoutSelectorConfig<T>;
}

const LoadoutSelector = <T extends LoadoutData>(
  props: LoadoutSelectorProps<T>,
): React.ReactElement | null => {
  // All hooks MUST be called before any early returns
  const { data: selection } = useUserDataSelector((user) => ({
    maxLoadouts: props.config.maxLoadoutsFn(user),
    selectedId: props.config.getSelectedId(user),
  }));
  const { data, isFetching } = props.config.query;
  const { mutate: selectLoadout, isPending } = props.config.selectMutation;
  const labelId = useId();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const renameMutation = props.config.renameMutation;
  const variant = props.variant ?? "sheet";

  // Derived values (calculated after all hooks)
  const maxLoadouts = selection?.maxLoadouts ?? 0;
  const selectedId =
    props.selectedOverrideId !== undefined && props.selectedOverrideId !== null
      ? props.selectedOverrideId
      : (selection?.selectedId ?? null);

  // Early returns AFTER all hooks
  if (!selection) return <Loader />;
  if (!data && isFetching) return <Loader />;

  if (maxLoadouts <= 1) return null;

  // Handle select
  const handleSelect = (id: string) => {
    if (props.onSelectOverride) {
      const selectedIndex = data?.findIndex((loadout) => loadout.id === id) ?? -1;
      const selectedLoadout = selectedIndex >= 0 ? data?.[selectedIndex] : undefined;
      props.onSelectOverride(
        id,
        selectedLoadout
          ? getDisplayName(selectedLoadout, selectedIndex)
          : props.label || "Loadout",
      );
    } else {
      selectLoadout({ id });
    }
  };

  const getDisplayName = (loadout: LoadoutData, index: number) =>
    loadout.name || `${props.label || "Loadout"} ${index + 1}`;

  const submitRename = (id: string, value: string, currentName?: string) => {
    const trimmed = value.trim();
    setEditingId(null);
    // Skip the mutation on a no-op rename so it does not round-trip or toast.
    if (trimmed.length > 0 && trimmed !== (currentName ?? "").trim()) {
      renameMutation?.mutate({ id, name: trimmed });
    }
  };

  if (variant === "dropdown") {
    const selectedIndex = data?.findIndex((loadout) => loadout.id === selectedId) ?? -1;
    const selected = selectedIndex >= 0 ? data?.[selectedIndex] : undefined;
    const selectedName = selected ? getDisplayName(selected, selectedIndex) : undefined;
    const canRename = props.renamable && renameMutation && selected && selectedName;
    return (
      <div className="min-w-0 flex-1">
        {props.label && (
          <p id={labelId} className="mb-1 text-sm">
            {props.label}
          </p>
        )}
        {canRename && editingId === selected.id ? (
          <RenameInput
            name={selectedName}
            defaultValue={selected.name ?? ""}
            className="h-8"
            onSubmit={(value) => submitRename(selected.id, value, selected.name)}
          />
        ) : (
          <div className="flex items-center gap-2">
            <Select
              value={selectedId ?? undefined}
              onValueChange={handleSelect}
              disabled={isPending || props.disabled}
            >
              <SelectTrigger
                className={
                  props.size === "large"
                    ? "min-h-[44px] w-full min-w-[8rem]"
                    : "h-8 w-full min-w-[8rem]"
                }
                aria-describedby={props.describedBy}
                aria-labelledby={props.label ? labelId : undefined}
              >
                <SelectValue placeholder="Select loadout" />
              </SelectTrigger>
              <SelectContent>
                {data?.map((loadout, index) => (
                  <SelectItem key={loadout.id} value={loadout.id}>
                    {getDisplayName(loadout, index)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {canRename && (
              <button
                type="button"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                aria-label={`Rename ${selectedName}`}
                title="Rename loadout"
                disabled={renameMutation.isPending}
                onClick={() => setEditingId(selected.id)}
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const slots = (data ?? []).slice(0, maxLoadouts);
  const selectedIndex = slots.findIndex((loadout) => loadout.id === selectedId);
  const selected = selectedIndex >= 0 ? slots[selectedIndex] : undefined;
  const selectedName = selected ? getDisplayName(selected, selectedIndex) : "Loadout";
  // getDisplayName already starts unnamed slots with the label ("Jutsu 1").
  // Prefix only names that do not, so the chip does not read "Jutsu · Jutsu 1".
  const chipText =
    props.label &&
    selectedName !== props.label &&
    !selectedName.startsWith(`${props.label} `)
      ? `${props.label} · ${selectedName}`
      : selectedName;
  const isMenu = variant === "menu";
  const hasCompactTrigger = props.compact || isMenu;
  const chipClass = isMenu
    ? "min-h-[44px] w-full gap-3 px-3 text-sm"
    : props.size === "small"
      ? "h-8 gap-2 px-2 text-xs"
      : props.compact
        ? "h-9 gap-1 px-2 text-sm"
        : "h-9 gap-3 px-3 text-sm";

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setEditingId(null);
      }}
    >
      <div
        className={`inline-flex min-w-0 max-w-full self-start ${isMenu ? "w-full" : ""}`}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`flex min-w-0 items-center justify-between rounded-md border border-input bg-background text-left disabled:cursor-not-allowed ${chipClass} ${isPending || props.disabled ? "opacity-50" : ""}`}
            disabled={isPending || props.disabled}
            aria-describedby={props.describedBy}
            aria-label={hasCompactTrigger ? `Change loadout (${chipText})` : undefined}
            title={hasCompactTrigger ? "Change loadout" : undefined}
          >
            <span
              className={`min-w-0 truncate ${props.compact ? "max-w-[5.5rem] sm:max-w-[10rem]" : ""}`}
            >
              {chipText}
            </span>
            {hasCompactTrigger ? (
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
              />
            ) : (
              <span className="shrink-0 text-muted-foreground text-xs">
                {open ? "Close" : "Change"}
              </span>
            )}
          </button>
        </PopoverTrigger>
      </div>
      <PopoverContent
        align={hasCompactTrigger ? "end" : "start"}
        side="bottom"
        sideOffset={8}
        collisionPadding={{ top: 72, right: 8, bottom: 88, left: 8 }}
        className="w-auto min-w-56 p-2"
      >
        <p className="mb-1 font-medium text-sm">Loadouts</p>
        {slots.map((loadout, index) => {
          const isSelected = selectedId === loadout.id;
          const displayName = getDisplayName(loadout, index);
          const isEditing = editingId === loadout.id;
          if (isEditing) {
            return (
              <RenameInput
                key={loadout.id}
                name={displayName}
                defaultValue={loadout.name ?? ""}
                onSubmit={(value) => submitRename(loadout.id, value, loadout.name)}
              />
            );
          }
          return (
            <div
              key={loadout.id}
              className="flex items-center justify-between gap-3 border-border border-t py-1.5"
            >
              <button
                type="button"
                className={`min-w-0 flex-1 truncate text-left text-sm ${isSelected ? "font-medium" : ""}`}
                aria-current={isSelected ? "true" : undefined}
                onClick={() => {
                  if (!isSelected) handleSelect(loadout.id);
                  setOpen(false);
                }}
              >
                {displayName}
              </button>
              <span className="flex shrink-0 items-center gap-2">
                {isSelected && (
                  <span className="text-muted-foreground text-xs">Active</span>
                )}
                {renameMutation && (
                  <button
                    type="button"
                    className="text-muted-foreground text-xs hover:text-foreground disabled:opacity-50"
                    aria-label={`Rename ${displayName}`}
                    disabled={renameMutation.isPending}
                    onClick={() => setEditingId(loadout.id)}
                  >
                    Rename
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
};

export default LoadoutSelector;

/** Inline name field: Enter or leaving the field saves, Escape keeps the old name. */
function RenameInput({
  name,
  defaultValue,
  className,
  onSubmit,
}: {
  name: string;
  defaultValue: string;
  className?: string;
  onSubmit: (value: string) => void;
}) {
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: Inline rename input must focus immediately on edit activation for usability
      autoFocus
      aria-label={`Rename ${name}`}
      placeholder={name}
      defaultValue={defaultValue}
      maxLength={LOADOUT_NAME_MAX_LENGTH}
      className={`w-full rounded border bg-background px-2 py-1 text-sm ${className ?? ""}`}
      onBlur={(e) => onSubmit(e.target.value)}
      onKeyDown={(e) => {
        // Commit on Enter via the single onBlur path (no double
        // submit); Escape clears first so the blur-commit no-ops.
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.value = "";
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export interface LoadoutSelectorDisplayProps {
  /** "large" gives the dropdown a touch-sized trigger beside other touch-sized controls. */
  size?: "small" | "large";
  label?: string;
  /** "sheet" uses a chip; "menu" a full-width touch target; "dropdown" a compact select. */
  variant?: "sheet" | "menu" | "dropdown";
  /** Sheet chip sized for a toolbar: icon instead of "Change", shorter name on mobile */
  compact?: boolean;
  /** Dropdown only: a pencil beside it renames the selected loadout */
  renamable?: boolean;
  onSelectOverride?: (loadoutId: string, displayName: string) => void;
  selectedOverrideId?: string | null;
  /** Keep the current loadout, e.g. while the page holds unsaved changes tied to it. */
  disabled?: boolean;
  /** Id of the text that explains the selector, such as why it is disabled. */
  describedBy?: string;
}
