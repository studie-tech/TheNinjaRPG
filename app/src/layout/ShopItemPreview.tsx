"use client";

import { Eye } from "lucide-react";
import { useId, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { Item } from "@/drizzle/schema";
import { CharacterPreview } from "@/layout/CharacterPreview";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import { resolveItemSprite } from "@/libs/characterSprites/appearance";
import { cosmeticSlotsForItem, findFreeEquipSlot } from "@/libs/item";
import { characterSlotName, itemPlaceName } from "@/libs/itemsPage";

/** Try on the listed design without a purchase, unlock or change to the saved outfit. */
export function ShopItemPreview({ item }: { item: PreviewItem }) {
  if (!cosmeticSlotsForItem(item).length || resolveItemSprite(item).profile === "NONE")
    return null;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 shrink-0 gap-1.5 px-2"
          aria-label={`Try on ${item.name}`}
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          Try on
        </Button>
      </DialogTrigger>
      <DialogContent data-enter-ignore className="w-96 md:max-w-96">
        <DialogHeader className="min-w-0 pr-5">
          <DialogTitle className="wrap-anywhere">{item.name}</DialogTitle>
          <DialogDescription>
            {item.itemType === "COSMETIC"
              ? "Cosmetics appear over equipped gear in the matching slot."
              : "See how this item looks on your ninja."}
          </DialogDescription>
        </DialogHeader>
        <TryOnOutfit item={item} />
      </DialogContent>
    </Dialog>
  );
}

/** Equipment actions can change the outfit without refreshing the profile. Read it on open. */
function TryOnOutfit({ item }: { item: PreviewItem }) {
  const hideGearId = useId();
  const [hideGear, setHideGear] = useState(false);
  const outfit = api.cosmetic.getPreviewOutfit.useQuery(undefined, {
    refetchOnMount: "always",
    gcTime: 0,
  });
  const user = outfit.data;
  if (outfit.isPending) return <Loader explanation="Loading your outfit" />;
  if (outfit.isError || !user)
    return (
      <QueryError
        message="Could not load your outfit."
        onRetry={() => void outfit.refetch()}
        isRetrying={outfit.isFetching}
      />
    );

  // Cosmetics cover worn gear. Ordinary purchases fill a free slot first.
  const slots = cosmeticSlotsForItem(item);
  const preferred =
    item.itemType === "COSMETIC"
      ? slots.find((slot) => user.items.some((entry) => entry.equipped === slot))
      : findFreeEquipSlot(item.slot, user.items);
  const equipped = preferred ?? slots.at(-1);
  if (!equipped) return null;
  const otherGear = user.items.filter((entry) => entry.equipped !== equipped);
  return (
    <>
      <CharacterPreview
        className="w-full"
        label={item.slot === "ITEM" ? itemPlaceName(item) : characterSlotName(equipped)}
        user={{
          ...user,
          items: [...(hideGear ? [] : otherGear), { equipped, item }],
          cosmeticSlots: user.cosmeticSlots.filter((entry) => entry.slot !== equipped),
        }}
      />
      {otherGear.length > 0 && (
        <label
          htmlFor={hideGearId}
          className="flex items-center justify-center gap-2 text-sm"
        >
          <Checkbox
            id={hideGearId}
            checked={hideGear}
            onCheckedChange={(checked) => setHideGear(checked === true)}
          />
          Hide other gear
        </label>
      )}
    </>
  );
}

type PreviewItem = Pick<
  Item,
  | "name"
  | "slot"
  | "itemType"
  | "characterProfile"
  | "characterColor"
  | "characterMaterialColors"
>;
