import Link from "@/layout/Link";
import { cn } from "@/libs/shadui";
import type { FarmStateResponse } from "@/validators/farming";

type FarmStoredFertilizerHintProps = {
  stored: FarmStateResponse["storedFertilizers"];
  className?: string;
};

/** Names fertilizer kept in home storage, which the farm's pickers leave out. */
export function FarmStoredFertilizerHint({
  stored,
  className,
}: FarmStoredFertilizerHintProps) {
  if (stored.length === 0) return null;
  const names = stored.map((row) => `${row.name} ×${row.quantity.toLocaleString()}`);
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const one = stored.length === 1;
  return (
    <p className={cn("text-muted-foreground text-xs", className)}>
      {list} {one ? "is" : "are"} in home storage.{" "}
      <Link
        href="/home?panel=storage"
        className="font-medium text-foreground underline"
      >
        Move {one ? "it" : "them"} to your inventory
      </Link>{" "}
      to use {one ? "it" : "them"} here.
    </p>
  );
}
