"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/** The head of a `WINDOW`: its title and the button that closes it. */
export function WindowHead({
  title,
  description,
}: {
  title: string;
  /** What the window is for, read out only. */
  description: string;
}) {
  return (
    <>
      <div className="flex h-[32px] shrink-0 items-center">
        <DialogTitle className="text-scaled-18/22 font-bold tracking-normal">
          {title}
        </DialogTitle>
        <DialogClose asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close"
            className="text-foreground -mr-[12px] ml-auto h-[44px] w-[44px] rounded-[12px]"
          >
            <X className="h-[20px] w-[20px]" aria-hidden />
          </Button>
        </DialogClose>
      </div>
      <DialogDescription className="sr-only">{description}</DialogDescription>
    </>
  );
}
