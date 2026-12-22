"use client";

import { Check, Search } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useCharacterDesigns } from "@/hooks/characterModels";
import { CharacterThumbnail } from "@/layout/CharacterThumbnail";
import Loader from "@/layout/Loader";
import {
  characterDesignColors,
  characterDesignName,
} from "@/libs/characterSprites/designs";
import { fitsItemHand } from "@/libs/characterSprites/equipment";
import { characterWardrobeCategory } from "@/libs/characterSprites/playground";
import { cn } from "@/libs/shadui";
import type { CharacterBody } from "@/validators/characterSprites";

/** Search body-specific equipment thumbnails; the full staff library loads only while browsing. */
export const CharacterDesignBrowser = ({
  selected,
  slot,
  body,
  onSelect,
}: {
  selected: string;
  slot?: string;
  body: CharacterBody;
  onSelect: (id: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [group, setGroup] = useState("all");
  const designs = useCharacterDesigns({ enabled: open });
  const isHand = slot === "HAND";
  const filtered = (designs.data ?? [])
    .filter((design) => {
      const config = design.characterConfig;
      if (
        !config ||
        !["equipment", "headgear", "accessory"].includes(config.category) ||
        (design.hidden && selected !== design.id) ||
        (isHand && !fitsItemHand(design.id))
      )
        return false;
      const category = characterWardrobeCategory(config);
      return (
        `${design.name} ${design.id}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()) &&
        (group === "all" ||
          group === category ||
          (group === "clothing" && clothingCategories.includes(category)))
      );
    })
    .sort((a, b) =>
      characterDesignName(a.name).localeCompare(characterDesignName(b.name)),
    );
  const pages = Math.max(1, Math.ceil(filtered.length / 12));
  const currentPage = Math.min(page, pages - 1);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          <Search className="mr-1.5 size-4" aria-hidden />
          {selected === "NONE" ? "Choose design" : "Change design"}
        </Button>
      </DialogTrigger>
      <DialogContent className="gap-3">
        <DialogHeader>
          <DialogTitle>Choose equipment design</DialogTitle>
          <DialogDescription>
            Showing {body === "male" ? "male" : "female"} artwork. Select a design to
            try it on your item.
          </DialogDescription>
        </DialogHeader>
        <Input
          aria-label="Search equipment designs"
          placeholder={
            isHand ? "Search hand designs…" : "Search armour, swords, headwear…"
          }
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(0);
          }}
        />
        {!isHand && (
          <fieldset className="flex flex-wrap gap-1.5" aria-label="Design category">
            {[
              ["all", "All designs"],
              ["clothing", "Clothing"],
              ["weapons", "Weapons"],
              ["headwear", "Headwear"],
              ["accessories", "Accessories"],
            ].map(([value, label]) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={group === value ? "default" : "outline"}
                aria-pressed={group === value}
                onClick={() => {
                  setGroup(value!);
                  setSearch("");
                  setPage(0);
                }}
              >
                {label}
              </Button>
            ))}
          </fieldset>
        )}
        {(designs.error || designs.unavailable > 0) && (
          <div role="alert" className="space-y-2 text-sm">
            <p>
              {designs.error
                ? "Could not load equipment designs."
                : "Some equipment designs are unavailable."}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void designs.refetch()}
            >
              Retry designs
            </Button>
          </div>
        )}
        {designs.isPending && <Loader explanation="Loading equipment designs" />}
        {designs.data && (
          <>
            <p className="text-muted-foreground text-xs" role="status">
              {filtered.length} {filtered.length === 1 ? "design" : "designs"} · Select
              to preview
            </p>
            <div className="grid max-h-[45dvh] grid-cols-3 gap-2 overflow-y-auto">
              {filtered
                .slice(currentPage * 12, (currentPage + 1) * 12)
                .map((design) => (
                  <button
                    key={design.id}
                    type="button"
                    aria-label={`Choose ${characterDesignName(design.name)}`}
                    aria-pressed={selected === design.id}
                    className={cn(
                      "relative flex min-w-0 flex-col items-center gap-1 rounded-md border p-2 text-center hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      selected === design.id &&
                        "border-primary bg-accent ring-1 ring-primary",
                    )}
                    onClick={() => {
                      onSelect(design.id);
                      setOpen(false);
                    }}
                  >
                    {selected === design.id && (
                      <Check
                        className="absolute top-1 right-1 size-4 text-primary"
                        aria-hidden
                      />
                    )}
                    <CharacterThumbnail
                      config={design.characterConfig!}
                      body={body}
                      label={`${design.name}, ${body}`}
                      className="h-20 w-full"
                    />
                    <span className="line-clamp-2 font-medium text-xs">
                      {characterDesignName(design.name)}
                      {design.hidden ? " (hidden)" : ""}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {characterDesignColors(design.characterConfig!).length} colours
                    </span>
                  </button>
                ))}
            </div>
            {!filtered.length && (
              <p className="py-4 text-center text-sm">
                {isHand
                  ? "No designs match. Try another name."
                  : "No designs match. Try another name or category."}
              </p>
            )}
            {pages > 1 && (
              <nav
                className="flex items-center justify-between gap-2"
                aria-label="Design pages"
              >
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Previous
                </Button>
                <span className="text-muted-foreground text-xs">
                  {currentPage + 1} / {pages}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={currentPage + 1 >= pages}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Next
                </Button>
              </nav>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

const clothingCategories = ["tops", "bottoms", "footwear", "outfits", "arms"];
