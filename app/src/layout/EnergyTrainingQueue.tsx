"use client";

import { CircleHelp, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useEnergyQueueRefresh } from "@/hooks/useEnergyQueueRefresh";
import ContentBox from "@/layout/ContentBox";
import { EnergyMeter } from "@/layout/EnergyMeter";
import { TrainingPushPrompt } from "@/layout/TrainingPushPrompt";
import { getEnergyQueue, isTrainableEnergyEntry } from "@/libs/queue";
import { showMutationToast } from "@/libs/toast";
import { statTrainingBlockMessage } from "@/libs/train";
import type { UserWithRelations } from "@/routers/profile";
import { getQueueTotalCapacity } from "@/utils/paypal";
import { useRequiredUserInfo } from "@/utils/UserContext";

export const EnergyTrainingQueue = ({
  user,
  availableEnergy,
  refreshCaptcha,
}: {
  user: NonNullable<UserWithRelations>;
  availableEnergy: number;
  refreshCaptcha: () => Promise<void>;
}) => {
  const { saveQueue, isPending, error } = useEnergyTrainingQueue(refreshCaptcha);
  const entries = getEnergyQueue(user);
  useEnergyQueueRefresh(entries.length > 0);
  const capacity = getQueueTotalCapacity(user);
  const block = statTrainingBlockMessage({
    ...user,
    status: user.status === "ASLEEP" ? "AWAKE" : user.status,
  });
  return (
    <ContentBox
      title="Energy queue"
      subtitle="Train automatically as Energy recovers"
      initialBreak
      topRightContent={
        <div className="ml-2 flex items-center gap-2 text-xs">
          <span className="whitespace-nowrap">
            {entries.length} / {capacity} slots
          </span>
          <Popover>
            <PopoverTrigger aria-label="About the Energy queue" className="p-1">
              <CircleHelp className="h-4 w-4" />
            </PopoverTrigger>
            <PopoverContent className="max-w-72 text-sm">
              Select Queue beside the Energy amount, then choose a stat image below to
              add it to the queue. Each entry trains once when its Energy threshold is
              reached. Entries run in order, including while sleeping. Offline progress
              is collected on your next account refresh. Capped stats are skipped, and
              unused Energy is kept.
            </PopoverContent>
          </Popover>
        </div>
      }
    >
      <div className="space-y-3">
        {entries.length > 0 && (
          <ol
            id="tutorial-energy-queue"
            className="divide-y divide-orange-900/20 rounded border border-orange-900/30"
          >
            {entries.map((entry, index) => (
              <li
                key={`${index}-${entry.stat}-${entry.energy}`}
                className="flex items-center gap-2 px-3 py-2 text-sm"
              >
                <span className="w-9 text-muted-foreground text-xs">
                  {index === 0 ? "Next" : `${index + 1}.`}
                </span>
                <span className="flex-1 capitalize">
                  {entry.stat}{" "}
                  <span className="text-muted-foreground">
                    · {entry.energy.toLocaleString()} Energy
                  </span>
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove queue entry ${index + 1}`}
                  disabled={isPending}
                  onClick={() =>
                    saveQueue({
                      expectedEntries: entries,
                      entries: entries.filter((_, i) => i !== index),
                    })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ol>
        )}
        {entries[0] && (
          <EnergyMeter
            id="tutorial-training-energy"
            available={availableEnergy}
            total={entries[0].energy}
            label="Energy toward the next queue entry"
          />
        )}
        <div className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
          <span>One time per entry · Works offline and asleep</span>
          {entries.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              disabled={isPending}
              onClick={() => saveQueue({ expectedEntries: entries, entries: [] })}
            >
              Clear queue
            </Button>
          )}
        </div>
        {block && (
          <p className="text-muted-foreground text-xs">Queue paused: {block}</p>
        )}
        {entries.length > 0 && <TrainingPushPrompt />}
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
      </div>
    </ContentBox>
  );
};

/** Keep account and captcha state in sync after any Energy queue edit. */
export const useEnergyTrainingQueue = (
  refreshCaptcha: () => Promise<void>,
  onSaved?: () => void,
) => {
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const [error, setError] = useState<string | null>(null);
  const { mutate, isPending } = api.train.updateEnergyTrainingQueue.useMutation({
    onMutate: () => {
      setError(null);
      return { revision: prepareUserUpdate() };
    },
    onSuccess: (result, variables) => {
      showMutationToast(result, { hideSuccess: true });
      setError(result.success ? null : result.message);
      if (result.success && !variables.away) onSaved?.();
    },
    onError: (cause) => setError(cause.message),
    onSettled: async (result, _error, variables, context) => {
      // Validation consumes a captcha even when the guess or a later write fails, and a
      // rejected edit without a guess may need the challenge the page is not showing yet.
      await Promise.all([
        updateUser(result, {
          revision: context?.revision,
          achievementProgress: result?.achievementProgress,
        }),
        ...((variables.entries.length || variables.away) &&
        (variables.guess || !result?.success)
          ? [refreshCaptcha()]
          : []),
      ]);
    },
  });
  // The server rejects an entry without a positive Energy amount outright, so explain it
  // here instead of sending a request that can only fail validation.
  const saveQueue = (variables: Parameters<typeof mutate>[0]) => {
    if (!variables.entries.every(isTrainableEnergyEntry)) {
      setError("Enter a whole Energy amount between 1 and your capacity.");
      return;
    }
    mutate(variables);
  };
  return { saveQueue, isPending, error, clearError: () => setError(null) };
};
