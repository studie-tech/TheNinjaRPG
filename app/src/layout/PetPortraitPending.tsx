import { PawPrint } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { IMG_LOADER } from "@/drizzle/constants";
import Image from "@/layout/Image";
import { cn } from "@/libs/shadui";

/**
 * The frame a companion's portrait fills once the Bondkeepers finish painting it: a
 * shimmering canvas with the companion's paw, and the game's spinner in its corner.
 */
export const PetPortraitPending: React.FC<{ className?: string }> = ({ className }) => (
  <div
    aria-hidden="true"
    className={cn(
      "bg-background relative flex shrink-0 items-center justify-center overflow-hidden rounded border",
      className,
    )}
  >
    <Skeleton className="absolute inset-0 rounded-none" />
    <PawPrint className="text-primary/40 relative h-1/2 w-1/2 animate-pulse" />
    <Image
      alt=""
      src={IMG_LOADER}
      className="absolute right-1 bottom-1 animate-spin"
      width={18}
      height={18}
      unoptimized
    />
  </div>
);
