import type { ReactNode } from "react";
import { SIGN_IN_REQUIRED_MUTATION_MESSAGE } from "@/app/_trpc/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SESSION_CHANGED_MESSAGE, SESSION_EXPIRED_MESSAGE } from "@/libs/trpcSession";
import { formatTrpcErrorMessage } from "@/utils/error";

/**
 * Announces a mutation result as a status or an alert. `foreground` lifts the message to
 * full foreground colour for panels where the muted alert text would sit too low. `children`
 * continue the message, such as a link out of the failure.
 */
export const FeedbackAlert = ({
  feedback,
  foreground = false,
  children,
}: {
  feedback: MutationFeedback;
  foreground?: boolean;
  children?: ReactNode;
}) => (
  <Alert
    variant={feedback.success ? "default" : "destructive"}
    role={feedback.success ? "status" : "alert"}
  >
    <AlertDescription>
      {foreground ? (
        <p className="text-foreground">
          {feedback.message}
          {children}
        </p>
      ) : (
        <>
          {feedback.message}
          {children}
        </>
      )}
    </AlertDescription>
  </Alert>
);

/** Result of a mutation, shown next to the controls that sent it. */
export type MutationFeedback = { success: boolean; message: string };

/** Refusals of the client itself, which say what the player has to do. */
const ACCOUNT_MESSAGES: readonly string[] = [
  SESSION_CHANGED_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  SIGN_IN_REQUIRED_MUTATION_MESSAGE,
];

/**
 * Why a save failed. Without an answer from the server the cause is technical and says
 * nothing to a player, so `unconfirmed` stands for it.
 */
export const saveErrorMessage = (
  error: { message: string; data?: unknown },
  unconfirmed = "Could not confirm the save. Check your connection and try again.",
) =>
  error.data || ACCOUNT_MESSAGES.includes(error.message)
    ? formatTrpcErrorMessage(error)
    : unconfirmed;
