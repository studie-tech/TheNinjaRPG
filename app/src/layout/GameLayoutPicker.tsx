"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAvailableGameLayouts } from "@/hooks/useGameLayout";
import { type GameLayoutId, toGameLayoutId } from "@/libs/gameLayouts";

export function GameLayoutPicker({
  layout,
  onLayoutChange,
  className,
}: {
  layout: GameLayoutId;
  onLayoutChange: (layout: GameLayoutId) => void;
  className?: string;
}) {
  const layouts = useAvailableGameLayouts();
  return (
    <Select
      value={layout}
      onValueChange={(value) => {
        const id = toGameLayoutId(value);
        if (id) onLayoutChange(id);
      }}
    >
      <SelectTrigger aria-label="Game layout" className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        onKeyDown={(event) => {
          // Radix has selected the option. Keep Enter from clicking a newly focused discard button.
          if (event.key === "Enter") event.preventDefault();
        }}
      >
        {layouts.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
