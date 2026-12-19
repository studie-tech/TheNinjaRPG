"use client";

import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CharacterPreview } from "@/layout/CharacterPreview";
import type { SpriteUser } from "@/libs/characterSprites/appearance";

/** Load artwork on demand and use the inventory snapshot refreshed by equipment actions. */
export const EquipmentPreview = ({
  user,
  items,
  label,
}: {
  user: SpriteUser;
  label?: string;
  items: SpriteUser["items"];
}) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 shrink-0 gap-1.5 px-2"
        aria-label={`Preview ${label ?? "equipped appearance"}`}
        disabled={!items}
      >
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        Preview
      </Button>
    </PopoverTrigger>
    <PopoverContent
      align={label ? "center" : "start"}
      side={label ? "bottom" : "right"}
      collisionPadding={8}
      className="max-h-[var(--radix-popover-content-available-height)] w-88 max-w-[calc(100vw-1rem)] overflow-y-auto p-3"
      aria-label={label ?? "Equipped appearance"}
    >
      <CharacterPreview
        allowHeadZoom
        className="w-full"
        label={label ?? "Equipped appearance"}
        user={{ ...user, items }}
      />
    </PopoverContent>
  </Popover>
);
