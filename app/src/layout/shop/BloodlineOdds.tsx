import type { RouterOutputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import Loader from "@/layout/Loader";
import { cn } from "@/libs/shadui";

/** The bloodlines a roll item can give with the player's current village and roll history. */
export function BloodlineOdds({
  rollOdds,
  inInspector = false,
}: {
  inInspector?: boolean;
  rollOdds: {
    data?: RouterOutputs["item"]["getBloodlineRollOdds"];
    isFetching: boolean;
    isError: boolean;
    refetch: () => unknown;
  };
}) {
  const Heading = inInspector ? "h3" : "h4";
  return (
    <div
      className={cn(
        "rounded-lg border p-3 text-sm",
        inInspector ? "bg-card" : "bg-background",
      )}
      aria-live="polite"
    >
      <Heading className="font-semibold">Bloodline odds</Heading>
      {rollOdds.isFetching ? (
        <Loader explanation="Loading your possible bloodlines" />
      ) : rollOdds.isError || !rollOdds.data?.length ? (
        <div className="space-y-2">
          <p>Could not load the odds. Please retry before buying.</p>
          <Button
            variant="outline"
            className={inInspector ? "pointer-coarse:h-[44px]" : undefined}
            onClick={() => void rollOdds.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-muted-foreground">
            Odds per use with your current village and roll history. Each use rolls
            again; changing villages or rolling bloodlines can change the pool. A
            successful roll replaces your equipped bloodline.
          </p>
          {rollOdds.data.length > 1 && (
            <p>
              Rolls run in order; the last successful roll determines your bloodline.
            </p>
          )}
          {rollOdds.data.map((roll, index) => (
            <div key={`${roll.rank}-${index}`}>
              <p className="font-medium">
                {roll.rank}-rank roll
                {roll.outcomes.length > 0 && `: ${roll.successChance}% success`}
              </p>
              {roll.outcomes.length === 0 ? (
                <p role="alert">No bloodlines are currently available for this roll.</p>
              ) : (
                <ul>
                  {roll.outcomes.map((outcome) => (
                    <li key={outcome.id} className="flex justify-between gap-3">
                      <span className="min-w-0 break-words">{outcome.name}</span>
                      <span className="shrink-0 tabular-nums">
                        {outcome.chance.toLocaleString(undefined, {
                          maximumFractionDigits: 4,
                        })}
                        %
                      </span>
                    </li>
                  ))}
                  {roll.successChance < 100 && (
                    <li>No new bloodline: {100 - roll.successChance}%</li>
                  )}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
