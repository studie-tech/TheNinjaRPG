import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { useArenaWakeConfirmationSetting } from "@/hooks/sleep";
import { SettingsToggle } from "@/layout/GameSettings";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Persist how awake-only actions handle a sleeping character. */
export const ActionSettings = () => {
  const [confirmArenaWake, setConfirmArenaWake] = useArenaWakeConfirmationSetting();
  const { data: user, actionPreferences } = useRequiredUserDataSelector((u) => ({
    autoWakeUp: u.autoWakeUp,
  }));
  const [error, setError] = useState<string>();
  const { mutate, isPending } = api.profile.updatePreferences.useMutation({
    onMutate: (input) => {
      setError(undefined);
      return actionPreferences.prepareUpdate(input);
    },
    onSuccess: async (result, _input, snapshot) => {
      if (!result.success) {
        setError(result.message);
        return;
      }
      if (await actionPreferences.updateCache(result, snapshot))
        showMutationToast(result, { hideSuccess: true });
      else
        setError(
          "Saved, but this page is out of sync. Check the setting and try again.",
        );
    },
    onError: (error) => setError(error.message),
    onSettled: (_result, _error, _input, snapshot) => snapshot?.release(),
  });
  return (
    <>
      <SettingsToggle
        touchTarget
        label="Wake automatically"
        description="Wake up for actions that require it, such as fighting."
        saving={isPending}
        checked={user?.autoWakeUp ?? true}
        disabled={isPending}
        onCheckedChange={(autoWakeUp) => mutate({ autoWakeUp })}
      />
      <SettingsToggle
        touchTarget
        label="Confirm waking in the Arena"
        description={
          user?.autoWakeUp === false
            ? "Turn on automatic waking to use this prompt."
            : "Ask before waking you for an Arena fight in this browser."
        }
        checked={confirmArenaWake}
        disabled={isPending || user?.autoWakeUp === false}
        onCheckedChange={setConfirmArenaWake}
      />
      {error && (
        <p role="alert" className="text-destructive pt-1 text-sm">
          {error}
        </p>
      )}
    </>
  );
};
