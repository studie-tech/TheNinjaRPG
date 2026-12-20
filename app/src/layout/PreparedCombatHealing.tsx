import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { getMutationKey } from "@trpc/react-query";
import { useAtomValue, useStore } from "jotai";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { useConsumeItem } from "@/hooks/useItemActions";
import { useNow } from "@/hooks/useNow";
import type { PreparedHealingStack } from "@/libs/combat/types";
import {
  getCurrentHealingPools,
  hasVisibleHealingDefinition,
  selectPreparedHealingStack,
} from "@/libs/itemHealing";
import { getUserRegenerationGain } from "@/libs/regeneration";
import type { UserWithRelations } from "@/routers/profile";
import {
  combatResultHealingAtom,
  userBattleAtom,
  useUserDataSelector,
} from "@/utils/UserContext";

/** Use the exact prepared stack from this fight while displaying live quantities and pools. */
export const PreparedCombatHealing = ({
  battleId,
  userId,
  settlement,
  prepared,
}: {
  battleId: string;
  userId: string;
  settlement: Date;
  prepared: PreparedHealingStack[];
}) => {
  const {
    data: user,
    status: profileStatus,
    timeDiff,
    refreshUser,
  } = useUserDataSelector(selectHealingProfile);
  const isCurrentResult =
    user?.status === "AWAKE" &&
    !user.battleId &&
    user.stealthCooldownAt?.getTime() === settlement.getTime();
  const now = useNow(1000, {
    enabled: isCurrentResult && user.curHealth < user.maxHealth,
  });
  const pools = isCurrentResult
    ? getCurrentHealingPools(
        user,
        getUserRegenerationGain(user, new Date(now - timeDiff)),
      )
    : undefined;
  const descriptionId = useId();
  const store = useStore();
  const healing = useAtomValue(combatResultHealingAtom);
  const held =
    healing?.battleId === battleId && healing.userId === userId ? healing : undefined;
  const selectedId = held?.selectedId;
  const healStatus = held?.status;
  const selection =
    pools && pools.curHealth < pools.maxHealth
      ? selectPreparedHealingStack(prepared, pools.items, pools, selectedId)
      : undefined;
  const row = selection?.row;
  // Freeze the displayed stack's identity for this result even if the live inventory changes.
  useEffect(() => {
    if (row && !selectedId)
      store.set(combatResultHealingAtom, {
        battleId,
        userId,
        selectedId: row.id,
        status: "ready",
      });
  }, [store, battleId, userId, row, selectedId]);

  const queryClient = useQueryClient();
  const mutationFilter = { mutationKey: getMutationKey(api.item.consume) };
  const isConsumingElsewhere = useIsMutating(mutationFilter) > 0;
  const consumingRef = useRef(false);
  const setHealStatus = (status: "current" | "stale" | "refreshing") => {
    // A late response cannot switch the sidebar away from a newer battle.
    if (held && store.get(userBattleAtom)?.id === battleId)
      store.set(combatResultHealingAtom, { ...held, status });
  };
  const onHealingProfile = (isCurrent: boolean) =>
    setHealStatus(isCurrent ? "current" : "stale");
  const { consume, isConsuming } = useConsumeItem({
    useritem: row,
    inventoryQuery: "getUserItems",
    onHealingProfile,
    onSettled: () => {
      consumingRef.current = false;
    },
  });

  const [isRetryingSettlement, setIsRetryingSettlement] = useState(false);
  const isRefreshing = isRetryingSettlement || healStatus === "refreshing";
  // A failed settlement read leaves the profile in this battle before a stack is selected.
  const settlementFailed = profileStatus === "error" && user?.battleId === battleId;
  if (!pools && !settlementFailed) return null;
  // A rejected spend can leave the settled profile showing a stale quantity.
  const staleStack = profileStatus === "error" && !!selection;
  if (!pools || staleStack || healStatus === "stale" || isRefreshing)
    return (
      <div className="col-span-full flex flex-col gap-1">
        <Button
          className="min-h-[44px] w-full"
          disabled={isRefreshing}
          onClick={async () => {
            if (!held) {
              setIsRetryingSettlement(true);
              await refreshUser();
              setIsRetryingSettlement(false);
              return;
            }
            setHealStatus("refreshing");
            onHealingProfile(await refreshUser());
          }}
        >
          {isRefreshing ? "Refreshing HP…" : "Refresh HP"}
        </Button>
        <span className="text-sm" role="status">
          Could not load your current HP.
        </span>
      </div>
    );
  const healthStatus = healStatus === "current" && (
    <span className="col-span-full text-sm" role="status">
      Current HP {pools.curHealth.toLocaleString()} / {pools.maxHealth.toLocaleString()}
    </span>
  );
  if (!selection || selection.row.id !== selectedId) return healthStatus || null;
  const restores = Object.entries(selection.restoration)
    .filter(([, gain]) => gain > 0)
    .map(([pool, gain]) => `+${gain} ${pool}`)
    .join(" · ");

  return (
    <div className="col-span-full flex flex-col gap-1">
      <Button
        className="h-auto min-h-[44px] w-full wrap-anywhere whitespace-normal"
        aria-describedby={descriptionId}
        disabled={isConsuming || isConsumingElsewhere}
        onClick={() => {
          if (consumingRef.current || queryClient.isMutating(mutationFilter)) return;
          consumingRef.current = true;
          consume({
            userItemId: selection.row.id,
            preparedHealing: {
              settlement,
              slot: selection.row.equipped,
              quantity: selection.row.quantity,
              itemUpdatedAt: selection.row.item.updatedAt,
            },
          });
        }}
      >
        {isConsuming ? "Using item…" : `Use ${selection.row.item.name}`}
      </Button>
      <span id={descriptionId} className="text-sm">
        {restores} · {selection.row.quantity} remaining
      </span>
      {healthStatus}
    </div>
  );
};

const selectHealingProfile = (user: NonNullable<UserWithRelations>) => ({
  status: user.status,
  battleId: user.battleId,
  stealthCooldownAt: user.stealthCooldownAt,
  curHealth: user.curHealth,
  maxHealth: user.maxHealth,
  curChakra: user.curChakra,
  maxChakra: user.maxChakra,
  curStamina: user.curStamina,
  maxStamina: user.maxStamina,
  regenAt: user.regenAt,
  regeneration: user.regeneration,
  regenerationWithoutTimedBuffs: user.regenerationWithoutTimedBuffs,
  raidBuffs: user.raidBuffs,
  titles: user.titles,
  userSkills: user.userSkills,
  items: user.items.filter(hasVisibleHealingDefinition),
});
