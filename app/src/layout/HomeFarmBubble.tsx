import { Droplet, type LucideIcon, Wheat } from "lucide-react";
import { COUNTER_SCALE } from "@/layout/HomeLife";
import type { FarmTasks } from "@/libs/farming";
import type { HomeWalkRect } from "@/libs/homeWalk";
import { cn } from "@/libs/shadui";

/**
 * What waits at a garden, floating over its bed at one size while the home is zoomed. It
 * belongs to the garden for the pointer, and stays silent because the garden's name says it.
 */
export const HomeFarmBubble = ({
  pieceId,
  art,
  tasks,
  isYielding,
  onPress,
}: {
  pieceId: string;
  /** The garden's art in the property's coordinates. */
  art: HomeWalkRect;
  tasks: FarmTasks;
  /** The use tag shows in its place; it stays pressable for a second tap during a run. */
  isYielding: boolean;
  onPress: () => void;
}) => (
  <button
    type="button"
    tabIndex={-1}
    aria-hidden
    data-home-piece={pieceId}
    data-home-bubble
    className={cn(
      "absolute flex cursor-pointer gap-[4px] pb-[6px] transition-opacity motion-reduce:transition-none",
      isYielding && "opacity-0",
    )}
    style={{
      left: `${art.x + art.width / 2}%`,
      top: `${art.y}%`,
      // Over everything that stands in the home, under the tag with its name.
      zIndex: 8000,
      transform: `translate(-50%, -100%) ${COUNTER_SCALE}`,
      transformOrigin: "50% 100%",
    }}
    // The garden keeps the focus, for the keyboard and for the window that opens.
    onMouseDown={(event) => event.preventDefault()}
    onClick={onPress}
  >
    {/* As easy to hit with a finger as any button. */}
    <span className="absolute top-1/2 left-1/2 hidden h-[max(100%,44px)] w-[max(100%,44px)] -translate-x-1/2 -translate-y-1/2 pointer-coarse:block" />
    {tasks.ripe > 0 && (
      <Bubble
        icon={Wheat}
        count={tasks.ripe}
        className="border-amber-100 bg-amber-400 text-stone-950"
      />
    )}
    {tasks.thirsty > 0 && (
      <Bubble
        icon={Droplet}
        count={tasks.thirsty}
        className="border-sky-100 bg-sky-700 text-white"
      />
    )}
  </button>
);

const Bubble = ({
  icon: Icon,
  count,
  className,
}: {
  icon: LucideIcon;
  count: number;
  className: string;
}) => (
  <span
    data-farm-tasks
    className={cn(
      "text-scaled-14/16 motion-safe:animate-home-bob relative flex min-w-[2em] items-center justify-center gap-[3px] rounded-full border-2 px-[6px] py-[4px] font-bold shadow-md",
      "after:absolute after:top-full after:left-1/2 after:-mt-[3px] after:h-[7px] after:w-[7px] after:-translate-x-1/2 after:rotate-45 after:border-r-2 after:border-b-2 after:border-inherit after:bg-inherit",
      className,
    )}
  >
    <Icon className="h-[1.15em] w-[1.15em]" aria-hidden />
    {count > 1 && count}
  </span>
);
