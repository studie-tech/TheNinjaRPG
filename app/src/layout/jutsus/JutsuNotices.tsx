import type { JutsuActions } from "@/hooks/useJutsuActions";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { cn } from "@/libs/shadui";

/** What the open details tell of the last action, above their buttons or on the Train bar. */
export function JutsuNotices({
  messages,
  feedback,
  isOnDark = false,
}: {
  /** Why something was refused. */
  messages: (string | false | null | undefined)[];
  /** The outcome of a transfer or evolution. */
  feedback: JutsuActions["feedback"];
  isOnDark?: boolean;
}) {
  const told = messages.filter((message) => !!message);
  if (told.length === 0 && !feedback) return null;
  return (
    <div className="flex flex-col gap-[6px]">
      {told.map((message) => (
        <p
          key={message || ""}
          role="alert"
          className={cn(
            "text-scaled-13/17 font-semibold",
            !isOnDark && "text-destructive dark:text-red-400",
          )}
        >
          {message}
        </p>
      ))}
      {feedback && (
        <div className="bg-card text-card-foreground rounded-[10px]">
          <FeedbackAlert feedback={feedback} foreground />
        </div>
      )}
    </div>
  );
}
