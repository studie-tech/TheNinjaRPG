import { cn } from "@/libs/shadui";

/** The short bar at the top of a sheet that says it can be pulled down. */
export function SheetHandle({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "bg-muted-foreground/40 absolute top-[6px] left-1/2 h-[4px] w-[36px] -translate-x-1/2 rounded-full",
        className,
      )}
    />
  );
}
