"use client";

import { sendGTMEvent } from "@next/third-parties/google";
import { GraduationCap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/components/ui/use-toast";
import { levelUpBlock } from "@/libs/profile";
import { showMutationToast } from "@/libs/toast";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";

/** Observe confirmed XP from any source, including a rank unlock or a resumed session. */
export function AutomaticLevelUp() {
  const { data, userId, isSignedIn } = useUserDataSelector((user) =>
    user.status !== "BATTLE" && !levelUpBlock(user)
      ? { userId: user.userId, level: user.level }
      : null,
  );
  if (!isSignedIn || !data || data.userId !== userId) return null;
  return <ApplyLevels key={`${userId}-${data.level}`} userId={userId} />;
}

/** A snapshot race can leave the same level eligible. Reconcile before retrying,
 * so a second tab or a change of character cancels the pending attempt. */
function ApplyLevels({ userId }: { userId: string }) {
  const { prepareUserUpdate, updateUser, refreshUser } = useUserInfo();
  const utils = api.useUtils();
  const [attempt, setAttempt] = useState(0);
  const [isGranted, setIsGranted] = useState(false);
  const reconcile = useCallback(async () => {
    await refreshUser();
    setAttempt((value) => value + 1);
  }, [refreshUser]);
  const { mutate } = api.profile.levelUp.useMutation({
    meta: { handlesTransportError: true },
    onMutate: () => ({ userRevision: prepareUserUpdate() }),
    onError: reconcile,
    onSuccess: async (data, _, context) => {
      if (!data.success) return reconcile();
      const gain = data.levelGain;
      if (gain) {
        showMutationToast({
          id: "level-up",
          showTitleOnMobile: true,
          success: true,
          title:
            gain.to === gain.from + 1
              ? `Level ${gain.to} reached`
              : `Level ${gain.from} → ${gain.to}`,
          icon: <GraduationCap className="world-reward-icon" aria-hidden />,
          message: <LevelSummary gain={gain} />,
          duration: 8000,
        });
        for (let level = gain.from + 1; level <= gain.to; level++) {
          sendGTMEvent({ event: "level_up", level, character: userId });
        }
      }
      const applied = await updateUser(data.userPatch, {
        revision: context?.userRevision,
        achievementProgress: data.achievementProgress,
      });
      // A refetch can fail with the old level still cached. Retry only the read
      // while this level stays mounted, since the server confirmed the grant.
      if (!applied) {
        // The dashboard derives level eligibility locally. Recovery can also settle quest history.
        await utils.profile.getDashboard.invalidate();
        setIsGranted(true);
        setAttempt((value) => value + 1);
      }
    },
  });
  useEffect(() => {
    const delay = [0, 800, 3000][attempt];
    if (delay === undefined) {
      const retry = () => setAttempt(0);
      const id = "level-up-retry";
      showMutationToast({
        id,
        duration: Infinity,
        success: false,
        message: "XP saved. Your level update is delayed.",
        action: (
          <ToastAction altText="Retry level update" onClick={retry}>
            Retry
          </ToastAction>
        ),
      });
      window.addEventListener("online", retry);
      return () => {
        window.removeEventListener("online", retry);
        toast.dismiss(id);
      };
    }
    const timer = setTimeout(() => {
      if (isGranted) void reconcile();
      else mutate();
    }, delay);
    return () => clearTimeout(timer);
  }, [mutate, attempt, isGranted, reconcile]);
  return null;
}

const poolColors = {
  Health: "bg-red-500",
  Chakra: "bg-sky-500",
  Stamina: "bg-emerald-500",
  Energy: "bg-violet-500",
};

/** Show capacity changes separately from the player's current, spendable pools. */
function LevelSummary({
  gain,
}: {
  gain: NonNullable<RouterOutputs["profile"]["levelUp"]["levelGain"]>;
}) {
  return (
    <div className="space-y-1.5 tabular-nums">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {gain.pools.map(({ label, maximum, gain: increase }) => (
          <div key={label} className="border-t border-current/15 pt-1">
            <dt className="flex items-center gap-1.5 text-sm">
              <span className={`size-2 rounded-full ${poolColors[label]}`} />
              Max {label}
            </dt>
            <dd className="flex flex-wrap items-baseline gap-x-2 font-bold">
              {maximum.toLocaleString()}
              {increase !== 0 && (
                <span className="rounded bg-current/10 px-1.5 text-sm font-medium">
                  {increase > 0 && "+"}
                  {increase.toLocaleString()}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {gain.skillPoints > 0 && (
        <div className="font-semibold">
          +{gain.skillPoints} skill {gain.skillPoints === 1 ? "point" : "points"}
        </div>
      )}
    </div>
  );
}
