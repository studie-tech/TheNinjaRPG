import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { getMutationKey } from "@trpc/react-query";
import { useStore } from "jotai";
import { useId, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { REGEN_SECONDS } from "@/drizzle/constants";
import { useConsumeItem } from "@/hooks/useItemActions";
import { useNow } from "@/hooks/useNow";
import type { PreparedHealingStack } from "@/libs/combat/types";
import { getCurrentHealingPools, selectPreparedHealingStack } from "@/libs/itemHealing";
import { getTimedRegenerationGain } from "@/libs/timedBuffs";
import { regenerationBuffs } from "@/libs/titles";
import type { UserWithRelations } from "@/routers/profile";
import {
  liveCombatResultPoolsAtom,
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
    ? getCurrentHealingPools(user, getHealingRegeneration(user, now - timeDiff))
    : undefined;
  const canHeal = !!pools && pools.curHealth < pools.maxHealth;
  const inventory = api.item.getUserItems.useQuery(undefined, {
    enabled: canHeal,
    staleTime: 0,
  });
  const descriptionId = useId();
  const [selectedId, setSelectedId] = useState<string>();
  const [healStatus, setHealStatus] = useState<"current" | "stale" | "refreshing">();
  const selection =
    canHeal && pools && inventory.isFetchedAfterMount && !inventory.isError
      ? selectPreparedHealingStack(prepared, inventory.data ?? [], pools, selectedId)
      : undefined;
  const row = selection?.row;
  // Freeze the displayed stack's identity for this result even if the live inventory changes.
  if (!inventory.isFetching && row && selectedId === undefined) setSelectedId(row.id);

  const store = useStore();
  const queryClient = useQueryClient();
  const mutationFilter = { mutationKey: getMutationKey(api.item.consume) };
  const isConsumingElsewhere = useIsMutating(mutationFilter) > 0;
  const consumingRef = useRef(false);
  const showCurrentPools = () => {
    setHealStatus("current");
    // A late response cannot switch the sidebar away from a newer battle.
    if (store.get(userBattleAtom)?.id === battleId)
      store.set(liveCombatResultPoolsAtom, { battleId, userId });
  };
  const { consume, isConsuming } = useConsumeItem({
    useritem: row,
    inventoryQuery: "getUserItems",
    onProfileReady: showCurrentPools,
    onProfileRefreshFailed: () => setHealStatus("stale"),
    onSettled: () => {
      consumingRef.current = false;
    },
  });

  if (!pools) return null;
  // The item has already been spent. Retry only the read, even if the stack is gone.
  if (healStatus === "stale" || healStatus === "refreshing")
    return (
      <div className="col-span-full flex flex-col gap-1">
        <Button
          className="min-h-[44px] w-full"
          disabled={healStatus === "refreshing"}
          onClick={async () => {
            setHealStatus("refreshing");
            if (await refreshUser()) showCurrentPools();
            else setHealStatus("stale");
          }}
        >
          {healStatus === "refreshing" ? "Refreshing HP…" : "Refresh HP"}
        </Button>
        <span className="text-sm" role="status">
          Item used. Could not load your current HP.
        </span>
      </div>
    );
  const healthStatus = healStatus === "current" && (
    <span className="col-span-full text-sm" role="status">
      Current HP {pools.curHealth.toLocaleString()} / {pools.maxHealth.toLocaleString()}
    </span>
  );
  // A retry without cached items returns to pending until the read settles.
  if (canHeal && inventory.isFetchedAfterMount && !inventory.isSuccess)
    return (
      <div className="col-span-full flex flex-col gap-1">
        <Button
          className="min-h-[44px] w-full"
          disabled={inventory.isFetching}
          onClick={() => void inventory.refetch()}
        >
          {inventory.isFetching
            ? "Loading healing items…"
            : "Retry loading healing items"}
        </Button>
        {healthStatus}
      </div>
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
        disabled={isConsuming || isConsumingElsewhere || inventory.isFetching}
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
  regeneration: user.regenerationWithoutTimedBuffs ?? user.regeneration,
  raidBuffs: user.raidBuffs,
  titles: user.titles,
  userSkills: user.userSkills,
});

/** Count whole ticks even while the Energy queue defers their settlement. */
const getHealingRegeneration = (
  user: ReturnType<typeof selectHealingProfile>,
  now: number,
) => {
  const ticks = Math.max(
    0,
    Math.floor((now - user.regenAt.getTime()) / (REGEN_SECONDS * 1000)),
  );
  return getTimedRegenerationGain(
    user.regeneration,
    regenerationBuffs(user),
    user.regenAt,
    ticks,
    REGEN_SECONDS,
  );
};
