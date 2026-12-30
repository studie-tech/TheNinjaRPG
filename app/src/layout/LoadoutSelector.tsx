"use client";

import { Check, ChevronDown, Pencil } from "lucide-react";
import type React from "react";
import { useId, useRef, useState } from "react";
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
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useFocusAfterPending } from "@/hooks/useFocusAfterPending";
import Loader from "@/layout/Loader";
import { cn } from "@/libs/shadui";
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
  // The page can hold the selector up for longer than the selection itself takes.
  const isDisabled = isPending || !!props.disabled;
  const { ref: triggerRef, expect: expectFocus } = useFocusAfterPending(isDisabled);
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
      expectFocus();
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
    const isLarge = props.size === "large";
    const options = (data ?? []).slice(0, maxLoadouts);
    const selectedIndex = options.findIndex((loadout) => loadout.id === selectedId);
    const selected = options[selectedIndex];
    const selectedName = selected ? getDisplayName(selected, selectedIndex) : undefined;
    const canRename = props.renamable && renameMutation && selected && selectedName;
    const isRenaming = canRename && editingId === selected.id;
    const controlClass = isLarge
      ? `${LARGE_CONTROL} bg-card min-w-0 px-[12px] font-semibold`
      : "h-8 w-full min-w-[8rem] rounded-md";
    return (
      <div className="min-w-0 flex-1">
        {props.label && (
          <p id={labelId} className="mb-1 text-sm">
            {props.label}
          </p>
        )}
        <div className={`flex items-center ${isLarge ? "gap-[4px]" : "gap-2"}`}>
          {isRenaming ? (
            <RenameInput
              name={selectedName}
              defaultValue={selected.name ?? ""}
              // The select's own box, so the row keeps its measures.
              className={cn(
                controlClass,
                "border-input focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-inset",
                isLarge &&
                  "pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))]",
              )}
              onSubmit={(value) => submitRename(selected.id, value, selected.name)}
            />
          ) : (
            <Select
              value={selectedId ?? undefined}
              onValueChange={handleSelect}
              disabled={isDisabled}
            >
              <SelectTrigger
                ref={triggerRef}
                className={cn(controlClass, isLarge && "cursor-pointer")}
                aria-label={props.label ? undefined : "Loadout"}
                aria-describedby={props.describedBy}
                aria-labelledby={props.label ? labelId : undefined}
              >
                <SelectValue placeholder="Select loadout" />
              </SelectTrigger>
              <SelectContent>
                {options.map((loadout, index) => (
                  <SelectItem
                    key={loadout.id}
                    value={loadout.id}
                    className={
                      isLarge ? "text-scaled-13 pointer-coarse:min-h-[44px]" : ""
                    }
                  >
                    {getDisplayName(loadout, index)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {canRename && (
            // One button for both, so it keeps the focus when saving turns it back.
            <button
              type="button"
              className={`${isLarge ? "h-[36px] w-[36px] cursor-pointer pointer-coarse:h-[44px] pointer-coarse:w-[44px]" : "h-9 w-9"} ${isRenaming ? "text-foreground" : "text-muted-foreground"} hover:bg-muted hover:text-foreground flex shrink-0 items-center justify-center rounded-md disabled:opacity-50`}
              aria-label={isRenaming ? "Save name" : `Rename ${selectedName}`}
              title={isRenaming ? "Save name" : "Rename loadout"}
              disabled={renameMutation.isPending}
              // Pressing must not blur the field, which would save and turn the check back
              // into the pencil under the pointer.
              onMouseDown={(event) => isRenaming && event.preventDefault()}
              onClick={(event) => {
                // Taking the focus blurs the field, and leaving the field saves.
                if (isRenaming) event.currentTarget.focus();
                else setEditingId(selected.id);
              }}
            >
              {isRenaming ? (
                <Check className="h-4 w-4" />
              ) : (
                <Pencil className="h-4 w-4" />
              )}
            </button>
          )}
        </div>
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
            ref={triggerRef}
            type="button"
            className={`border-input bg-background flex min-w-0 items-center justify-between rounded-md border text-left disabled:cursor-not-allowed ${chipClass} ${isDisabled ? "opacity-50" : ""}`}
            disabled={isDisabled}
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

/** The large dropdown and its rename field: a page's own button height, 44px on touch. */
const LARGE_CONTROL =
  "h-[36px] w-full rounded-[10px] text-scaled-13 pointer-coarse:h-[44px]";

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
  const inputRef = useRef<HTMLInputElement>(null);
  useEscapeKey(() => {
    const input = inputRef.current;
    if (!input || document.activeElement !== input) return false;
    // Cleared first, so the commit on blur does nothing.
    input.value = "";
    input.blur();
    return true;
  });
  return (
    <input
      ref={inputRef}
      // biome-ignore lint/a11y/noAutofocus: Inline rename input must focus immediately on edit activation for usability
      autoFocus
      aria-label={`Rename ${name}`}
      placeholder={name}
      defaultValue={defaultValue}
      maxLength={LOADOUT_NAME_MAX_LENGTH}
      className={cn("bg-background w-full rounded border px-2 py-1 text-sm", className)}
      onBlur={(e) => onSubmit(e.target.value)}
      onKeyDown={(e) => {
        // Commit on Enter via the single onBlur path (no double submit).
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

export interface LoadoutSelectorDisplayProps {
  /** "small" shrinks the sheet chip; "large" gives the dropdown a full button's height. */
  size?: "small" | "large";
  label?: string;
  /** "sheet" uses a chip; "menu" a full-width touch target; "dropdown" a compact select. */
  variant?: "sheet" | "menu" | "dropdown";
  /** Sheet chip sized for a toolbar: icon instead of "Change", shorter name on mobile */
  compact?: boolean;
  /** Dropdown only: a pencil beside it renames the selected loadout in its place */
  renamable?: boolean;
  onSelectOverride?: (loadoutId: string, displayName: string) => void;
  selectedOverrideId?: string | null;
  /** Keep the current loadout, e.g. while the page holds unsaved changes tied to it. */
  disabled?: boolean;
  /** Id of the text that explains the selector, such as why it is disabled. */
  describedBy?: string;
}
