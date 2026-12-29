import { Check, ChevronsUpDown, Plus, Search, X } from "lucide-react";
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/libs/shadui";

export type OptionType = {
  label: string;
  value: string;
};

interface MultiSelectProps {
  "aria-label"?: string;
  options: OptionType[];
  selected: string[];
  /** Label saved values missing from options without making them selectable. */
  getSelectedLabel?: (value: string) => string;
  onChange: React.Dispatch<React.SetStateAction<string[]>>;
  className?: string;
  isDirty?: boolean;
  allowAddNew?: boolean;
  onAddNewOption?: (newOption: OptionType) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Show the badges in the selection's own order, where that order has a meaning. */
  isOrdered?: boolean;
  /** A single-line trigger for narrow toolbars. Unselected text also filters the caller's list. */
  compactSearch?: {
    id?: string;
    value: string;
    onChange: (value: string) => void;
  };
}

function MultiSelect({
  "aria-label": ariaLabel,
  options,
  selected,
  getSelectedLabel,
  onChange,
  className,
  isDirty,
  allowAddNew,
  onAddNewOption,
  placeholder,
  disabled = false,
  isOrdered = false,
  compactSearch,
}: MultiSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [newItemInput, setNewItemInput] = React.useState("");

  React.useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const handleUnselect = (item: string) => {
    onChange(selected.filter((i) => i !== item));
  };

  const addNewItem = () => {
    if (
      newItemInput.trim() &&
      !options.find((opt) => opt.value === newItemInput.trim())
    ) {
      const newOption = { label: newItemInput.trim(), value: newItemInput.trim() };
      onAddNewOption?.(newOption);
      onChange([...selected, newItemInput.trim()]);
      setNewItemInput("");
    }
  };

  /** Prefer selectable labels and use the caller's fallback for saved references. */
  const getLabel = (value: string) =>
    options.find((option) => option.value === value)?.label ??
    getSelectedLabel?.(value);
  // Sort badges for display without changing the caller's selection order.
  const sortedSelected =
    isOrdered || compactSearch
      ? selected
      : [...selected].sort(
          (a, b) => getLabel(a)?.localeCompare(getLabel(b) ?? "") ?? 0,
        );

  const singleLabel =
    compactSearch && selected.length === 1 && selected[0]
      ? getLabel(selected[0])
      : undefined;
  const summary = selected.length
    ? (singleLabel ?? `${selected.length} selected`)
    : compactSearch?.value;

  return (
    <Popover
      open={disabled ? false : open}
      onOpenChange={(nextOpen) => {
        if (!disabled) setOpen(nextOpen);
        if (!nextOpen && selected.length) compactSearch?.onChange("");
      }}
    >
      <PopoverTrigger asChild>
        <div
          id={compactSearch?.id}
          role="combobox"
          aria-description={compactSearch ? summary : undefined}
          aria-label={ariaLabel}
          aria-expanded={disabled ? false : open}
          aria-disabled={disabled}
          tabIndex={disabled ? -1 : 0}
          className={cn(
            "flex h-max min-w-0 w-full cursor-pointer items-center justify-between gap-1 rounded-md border bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
            compactSearch && "h-9 flex-1 px-2 pointer-coarse:h-[44px]",
            isDirty ? "border-orange-300" : "border-input",
            disabled && "cursor-not-allowed opacity-50",
          )}
          onKeyDown={(e) => {
            if (disabled) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setOpen(!open);
            }
          }}
        >
          <div className="flex min-w-0 flex-1 flex-wrap gap-1">
            {compactSearch ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <Search
                  className="text-muted-foreground size-4 shrink-0"
                  aria-hidden="true"
                />
                <span className={cn("truncate", !summary && "text-muted-foreground")}>
                  {summary || placeholder}
                </span>
              </span>
            ) : sortedSelected.length > 0 ? (
              sortedSelected.map((item, i) => {
                const label = getLabel(item) ?? item;
                return (
                  <Badge
                    variant="secondary"
                    key={`${item}-${i}`}
                    className="mb-1 min-w-0 max-w-full"
                    onClick={() => {
                      if (!disabled) handleUnselect(item);
                    }}
                  >
                    <span className="truncate" title={label}>
                      {label}
                    </span>
                    <button
                      type="button"
                      disabled={disabled}
                      className="ml-1 shrink-0 rounded-full outline-hidden ring-offset-background focus:ring-2 focus:ring-ring focus:ring-offset-2"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={() => handleUnselect(item)}
                      aria-label={`Remove ${label}`}
                    >
                      <X className="h-3 w-3 text-muted-foreground hover:text-foreground" />
                    </button>
                  </Badge>
                );
              })
            ) : (
              <span className="text-muted-foreground truncate">
                {placeholder || "Select options..."}
              </span>
            )}
          </div>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </div>
      </PopoverTrigger>
      <PopoverContent
        align={compactSearch ? "start" : "center"}
        className={
          compactSearch
            ? "flex max-h-[var(--radix-popover-content-available-height)] w-96 max-w-[calc(100vw-2rem)] flex-col p-0"
            : "w-full p-0"
        }
      >
        <Command label={ariaLabel} className={className}>
          <CommandInput
            placeholder={compactSearch ? "Search items…" : "Search ..."}
            value={compactSearch?.value}
            onValueChange={compactSearch?.onChange}
            className={
              compactSearch &&
              "pointer-coarse:h-[44px] pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))]"
            }
          />
          <CommandList className="max-h-64">
            <CommandEmpty>No items found.</CommandEmpty>
            <CommandGroup>
              {options.map((option, i) => (
                <CommandItem
                  key={`${option.value}-${i}`}
                  className={compactSearch && "pointer-coarse:min-h-[44px]"}
                  aria-label={
                    compactSearch && selected.includes(option.value)
                      ? `${option.label}, selected`
                      : undefined
                  }
                  value={compactSearch ? option.value : option.label}
                  keywords={[option.label]}
                  onSelect={() => {
                    onChange(
                      selected.includes(option.value)
                        ? selected.filter((item) => item !== option.value)
                        : [...selected, option.value],
                    );
                    compactSearch?.onChange("");
                    setOpen(true);
                  }}
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4",
                      selected.includes(option.value) ? "opacity-100" : "opacity-0",
                    )}
                  />
                  {option.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {allowAddNew && (
            <div className="border-t p-2">
              <div className="flex items-center space-x-2">
                <Input
                  placeholder="Add new option..."
                  value={newItemInput}
                  onChange={(e) => setNewItemInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addNewItem();
                    }
                  }}
                  className="h-8"
                />
                <Button
                  size="sm"
                  onClick={addNewItem}
                  disabled={!newItemInput.trim()}
                  className="h-8 w-8 p-0"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </Command>
        {/* Keep footer keystrokes outside Command so Enter activates the focused button. */}
        {compactSearch && (
          <div className="flex items-center justify-between border-t p-1">
            <Button
              type="button"
              variant="ghost"
              className="pointer-coarse:h-[44px]"
              disabled={!selected.length && !compactSearch.value}
              onClick={() => {
                onChange([]);
                compactSearch.onChange("");
              }}
            >
              Clear
            </Button>
            <PopoverClose asChild>
              <Button type="button" className="pointer-coarse:h-[44px]">
                Done{selected.length > 0 && ` (${selected.length})`}
              </Button>
            </PopoverClose>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

export { MultiSelect };
