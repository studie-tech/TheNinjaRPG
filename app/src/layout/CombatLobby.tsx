import { useSetAtom } from "jotai";
import { Check, HelpCircle, Loader2 } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  IMG_ARENA_MODE_ARENA,
  IMG_INITIATIVE_D20,
  LobbyLoadoutBattleTypes,
  PvpBattleTypes,
} from "@/drizzle/constants";
import { useBattleCacheUpdate } from "@/hooks/useBattleCacheUpdate";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import ItemLoadoutSelector from "@/layout/ItemLoadoutSelector";
import JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import Link from "@/layout/Link";
import { isDefendedWhileAway } from "@/libs/combat/awayTakeover";
import { AWAY_TAKEOVER_SECONDS } from "@/libs/combat/constants";
import { stillInBattle } from "@/libs/combat/inBattle";
import type { BattleState, ReturnedBattle } from "@/libs/combat/types";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserDataSelector, userBattleAtom } from "@/utils/UserContext";

interface CombatLobbyProps {
  /** The rendered battle snapshot. */
  battle: ReturnedBattle | null | undefined;
  /** The latest battle for handlers, ahead of the next render after a response. */
  battleRef: React.RefObject<ReturnedBattle | null | undefined>;
  isInLobby: boolean;
  setBattleState: React.Dispatch<React.SetStateAction<BattleState | undefined>>;
}

/**
 * The PvP lobby before a battle starts: initiative, readiness and loadout choices.
 * Rendered with the battle so its requests outlive the countdown.
 */
export const CombatLobby: React.FC<CombatLobbyProps> = ({
  battle,
  battleRef,
  isInLobby,
  setBattleState,
}) => {
  const utils = api.useUtils();
  const [readySettledBattleId, setReadySettledBattleId] = useState<string | null>(null);
  const [pendingLoadoutSelection, setPendingLoadoutSelection] = useState<{
    battleId: string;
    kind: "item" | "jutsu";
    loadoutId: string;
    displayName: string;
  } | null>(null);

  const readyInFlightBattleIdRef = useRef<string | null>(null);
  const loadoutInFlightRef = useRef<{
    battleId: string;
    kind: "item" | "jutsu";
    loadoutId: string;
  } | null>(null);
  const battleId = battle?.id;
  const setBattleAtom = useSetAtom(userBattleAtom);
  const {
    data: userData,
    timeDiff,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
  }));
  const suid = userData?.userId;
  const { prepareBattleUpdate, updateBattle } = useBattleCacheUpdate(battleId, suid);

  // Session battle user state (the human's own account — used for lobby/ready
  // UI and loadout selection, NOT the actor it pilots).
  const battleSessionUser = battle?.usersState.find(
    (u) => u.userId === userData?.userId,
  );
  // Once this participant's readiness has been proven by the mutation response,
  // do not let an older query snapshot expose the action again. Battle IDs are
  // immutable, so a genuinely new lobby resets this local settlement naturally.
  const hasSettledReady =
    !!battleId &&
    (battleSessionUser?.iAmHere === true || readySettledBattleId === battleId);
  const activePendingLoadout =
    pendingLoadoutSelection?.battleId === battleId ? pendingLoadoutSelection : null;

  // I am here call
  const { mutate: iAmHere, isPending: isMarkingReady } = api.combat.iAmHere.useMutation(
    {
      onMutate: prepareBattleUpdate,
      onSuccess: (data, variables, snapshot) => {
        const updated =
          data.success && "battle" in data && data.battle?.id === variables.battleId
            ? data.battle
            : undefined;
        const player = updated?.usersState.find((user) => user.userId === suid);
        if (updated && (player?.iAmHere || player?.isPresent)) {
          setReadySettledBattleId(variables.battleId);

          // A push can advance the fight or settle this version while Ready is in flight.
          const current = battleRef.current;
          if (
            current?.id === updated.id &&
            current.version < updated.version &&
            !player.leftBattle &&
            stillInBattle(player)
          ) {
            battleRef.current = updated;
            setBattleAtom(updated);
            const next = { battle: updated, result: null, isPending: false };
            setBattleState(next);
            // Ready can start the fight. A late press only confirms presence.
            if (player.iAmHere || !snapshot)
              void utils.combat.getBattle.invalidate(variables);
            else void updateBattle(updated.id, next, snapshot);
          }
          if (data.message) showMutationToast({ success: true, message: data.message });
        } else {
          showMutationToast({
            success: data.success && !!data.message,
            message:
              data.message ||
              "The combat lobby has expired. Refresh to see the current battle.",
          });
        }
      },
      onSettled: (_data, _error, variables) => {
        if (readyInFlightBattleIdRef.current === variables.battleId) {
          readyInFlightBattleIdRef.current = null;
        }
      },
    },
  );

  const handleMarkReady = () => {
    const currentBattleId = battleRef.current?.id;
    const sessionUser = battleRef.current?.usersState.find(
      (user) => user.userId === suid,
    );
    // Spectators watching the lobby have no readiness to confirm
    if (
      !currentBattleId ||
      !suid ||
      !sessionUser ||
      isMarkingReady ||
      loadoutInFlightRef.current?.battleId === currentBattleId ||
      readyInFlightBattleIdRef.current === currentBattleId ||
      sessionUser?.iAmHere ||
      readySettledBattleId === currentBattleId
    ) {
      return;
    }

    readyInFlightBattleIdRef.current = currentBattleId;
    iAmHere({ battleId: currentBattleId });
  };

  // Mutation for selecting loadouts
  const { mutate: selectLoadout } = api.combat.updateCombatLoadout.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: (data, variables, revision) => {
      // The profile follows a new jutsu loadout and the AI rules it fights with.
      if ("userPatch" in data && data.userPatch) void updateUser(data, { revision });
      if (
        "battle" in data &&
        data.success &&
        data.battle &&
        data.battle.id === variables.battleId
      ) {
        // The response belongs to an immutable lobby ID. Never allow a slow
        // response from a lobby the player has left to replace the new battle.
        if (battleRef.current?.id === variables.battleId) {
          battleRef.current = data.battle;
          setBattleAtom(data.battle);
          setBattleState({ battle: data.battle, result: null, isPending: false });
          if (data.message) {
            showMutationToast({
              success: true,
              title: "Loadout updated",
              message: data.message,
            });
          }
          void utils.combat.getBattle.invalidate();
        }
      } else {
        showMutationToast({
          success: false,
          message:
            data.message ||
            "The combat lobby changed before this loadout could be saved.",
        });
      }
    },
    onSettled: (_data, _error, variables) => {
      const kind = variables.itemLoadoutId ? "item" : "jutsu";
      const loadoutId = variables.itemLoadoutId ?? variables.jutsuLoadoutId;
      const currentRequest = loadoutInFlightRef.current;
      if (
        loadoutId &&
        currentRequest?.battleId === variables.battleId &&
        currentRequest.kind === kind &&
        currentRequest.loadoutId === loadoutId
      ) {
        loadoutInFlightRef.current = null;
        setPendingLoadoutSelection((pending) =>
          pending?.battleId === variables.battleId &&
          pending.kind === kind &&
          pending.loadoutId === loadoutId
            ? null
            : pending,
        );
      }
    },
  });

  const handleSelectLoadout = (
    kind: "item" | "jutsu",
    loadoutId: string,
    displayName: string,
  ) => {
    const currentBattle = battleRef.current;
    const currentUser = currentBattle?.usersState.find((user) => user.userId === suid);
    if (
      !currentBattle ||
      !currentUser ||
      currentUser.iAmHere ||
      readySettledBattleId === currentBattle.id ||
      readyInFlightBattleIdRef.current === currentBattle.id ||
      loadoutInFlightRef.current?.battleId === currentBattle.id
    ) {
      return;
    }

    const selectedId =
      kind === "item" ? currentUser.itemLoadout : currentUser.jutsuLoadout;
    if (selectedId === loadoutId) return;

    const pending = { battleId: currentBattle.id, kind, loadoutId, displayName };
    loadoutInFlightRef.current = pending;
    setPendingLoadoutSelection(pending);
    selectLoadout({
      battleId: currentBattle.id,
      ...(kind === "item"
        ? { itemLoadoutId: loadoutId }
        : { jutsuLoadoutId: loadoutId }),
    });
  };

  const initiativeWinner = battle?.usersState.find(
    (u) => u.userId === battle.activeUserId,
  );

  return (
    <>
      {isInLobby && battle && PvpBattleTypes.includes(battle.battleType) && (
        <div className="combat-lobby absolute inset-0 isolate z-30 overflow-y-auto bg-[#0c1726]">
          <Image
            src={IMG_ARENA_MODE_ARENA}
            alt=""
            width={960}
            height={540}
            className="absolute inset-0 -z-10 size-full object-cover opacity-30"
          />
          {/* Compact two-player lobbies fit the mobile field; larger groups can still scroll. */}
          <div className="flex min-h-full flex-col items-center justify-center bg-gradient-to-t from-[#091422] via-[#091422]/60 to-transparent p-1.5 text-center text-[#fff6e8] sm:p-4">
            <div className="mb-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <p className="font-serif text-xl font-bold sm:text-3xl">
                Waiting for opponent
              </p>
              <p className="rounded-full border border-amber-200/50 bg-slate-950/75 px-3 py-0.5 font-bold text-amber-200 tabular-nums">
                <span className="sr-only">Time left </span>
                <Countdown targetDate={battle.createdAt} timeDiff={timeDiff} />
              </p>
            </div>
            <p className="mb-1 flex max-w-full flex-row items-center text-sm text-[#edcb94] sm:mb-4 sm:text-lg">
              <span className="truncate" title={initiativeWinner?.username}>
                Initiative Winner: {initiativeWinner?.username}
              </span>
              <Link
                href="/manual/combat"
                aria-label="Combat guide"
                className="shrink-0"
              >
                <HelpCircle className="ml-1 size-4 hover:text-orange-500 sm:ml-2 sm:size-6" />
              </Link>
            </p>
            <div className="grid w-full max-w-sm grid-cols-2 gap-2 sm:flex sm:w-auto sm:max-w-none sm:flex-wrap sm:justify-center sm:gap-4">
              {battle.usersState
                .filter((u) => u.isOriginal && !u.isAi)
                .map((u) => {
                  return (
                    <div
                      key={`${u.userId}-initiative-${u.initiative}`}
                      className="relative flex min-w-0 flex-col items-center rounded-xl border border-amber-200/30 bg-[#17273c]/95 px-2 pb-1.5 font-bold shadow-lg sm:w-48 sm:py-2"
                    >
                      <Image
                        alt={`roll-${u.userId}`}
                        src={IMG_INITIATIVE_D20}
                        height={60}
                        width={60}
                        className="size-12 sm:size-[60px]"
                      ></Image>
                      <p className="absolute top-4 text-sm sm:top-8 sm:text-base">
                        {Math.floor(u.initiative)}
                      </p>
                      {/* Keep readiness visible when a long name is ellipsized. */}
                      <p className="flex max-w-full items-center gap-1 text-xs sm:text-base">
                        <span className="truncate" title={u.username}>
                          {u.username}
                        </span>
                        {(u.iAmHere ||
                          (u.userId === suid && readySettledBattleId === battleId)) && (
                          <span
                            className="shrink-0 text-emerald-300"
                            role="img"
                            aria-label={`${u.username} is ready`}
                          >
                            <Check className="size-4" aria-hidden />
                          </span>
                        )}
                      </p>
                    </div>
                  );
                })}
            </div>
            {battleSessionUser && (
              <fieldset
                className="mt-2 grid w-full max-w-sm grid-cols-2 items-end gap-2 sm:mt-3 sm:flex sm:w-auto sm:max-w-none sm:gap-3"
                disabled={isMarkingReady || hasSettledReady || !!activePendingLoadout}
                aria-busy={isMarkingReady || !!activePendingLoadout}
              >
                {LobbyLoadoutBattleTypes.includes(battle.battleType) && (
                  <>
                    <div className="min-w-0 rounded-lg bg-slate-950/70 px-1 text-left sm:w-44">
                      <ItemLoadoutSelector
                        variant="dropdown"
                        label="Item Loadout"
                        onSelectOverride={(loadoutId, displayName) =>
                          handleSelectLoadout("item", loadoutId, displayName)
                        }
                        selectedOverrideId={battleSessionUser.itemLoadout}
                      />
                    </div>
                    <div className="min-w-0 rounded-lg bg-slate-950/70 px-1 text-left sm:w-44">
                      <JutsuLoadoutSelector
                        variant="dropdown"
                        label="Jutsu Loadout"
                        onSelectOverride={(loadoutId, displayName) =>
                          handleSelectLoadout("jutsu", loadoutId, displayName)
                        }
                        selectedOverrideId={battleSessionUser.jutsuLoadout}
                      />
                    </div>
                  </>
                )}
                <Button
                  className="col-span-2 shrink-0 bg-[#f3ce8e] font-bold text-slate-950 hover:bg-amber-100"
                  disabled={isMarkingReady || hasSettledReady || !!activePendingLoadout}
                  aria-busy={isMarkingReady || !!activePendingLoadout}
                  onClick={handleMarkReady}
                >
                  {isMarkingReady || activePendingLoadout ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                      {isMarkingReady ? "Confirming" : "Saving loadout"}
                    </>
                  ) : hasSettledReady ? (
                    <>
                      <Check className="mr-2 h-4 w-4" aria-hidden />
                      Ready
                    </>
                  ) : (
                    "I'm Ready"
                  )}
                </Button>
              </fieldset>
            )}
            {battleSessionUser &&
              !hasSettledReady &&
              isDefendedWhileAway(battle, battleSessionUser) && (
                <p className="mt-2 text-xs text-white/80">
                  Your AI defends you after {AWAY_TAKEOVER_SECONDS} seconds idle on your
                  turn.
                </p>
              )}
            {battleSessionUser && activePendingLoadout && (
              <p className="sr-only" role="status" aria-live="polite">
                Saving
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
};
