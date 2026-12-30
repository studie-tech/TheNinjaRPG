import type React from "react";
import { Button } from "@/components/ui/button";
import { QueryError } from "@/layout/QueryError";

/** What stands in place of an empty list: words, and below them what helps. */
export function JutsuEmptyList({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="text-muted-foreground text-scaled-13/18 px-[10px] py-[40px] text-center">
      {children}
      {action && (
        <Button
          variant="outline"
          className="bg-card mx-auto mt-[10px] flex pointer-coarse:h-[44px]"
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** A failed read in place of the list. */
export function JutsuListError({
  message,
  onRetry,
  isRetrying,
}: {
  message: string;
  onRetry: () => void;
  isRetrying: boolean;
}) {
  return (
    <JutsuEmptyList>
      <QueryError
        message={message}
        layout="stacked"
        messageClassName="mb-[10px]"
        onRetry={onRetry}
        isRetrying={isRetrying}
      />
    </JutsuEmptyList>
  );
}

/** Nothing passes the category, name and filters. */
export function NoJutsuMatches({ onClear }: { onClear: () => void }) {
  return (
    <JutsuEmptyList action={{ label: "Clear", onClick: onClear }}>
      No jutsu matches.
    </JutsuEmptyList>
  );
}

/** A player without any jutsu is led to those they can learn, where they can train. */
export function NoJutsuOwned({ onLearn }: { onLearn: (() => void) | undefined }) {
  return (
    <JutsuEmptyList
      action={onLearn && { label: "See what you can learn", onClick: onLearn }}
    >
      You have not learned any jutsu yet.
      {!onLearn && " The Training Grounds of your village teach you."}
    </JutsuEmptyList>
  );
}
