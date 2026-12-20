import { useAtomValue } from "jotai";
import { Link2, Zap } from "lucide-react";
import type React from "react";
import { useCombatInspection } from "@/hooks/useCombatInspection";
import { useEffectivePools } from "@/hooks/useEffectivePools";
import AvatarImage from "@/layout/Avatar";
import { BattleUserTraits } from "@/layout/BattleUserTraits";
import { CombatInspectionPicker } from "@/layout/CombatInspectionPicker";
import { FighterEffects } from "@/layout/FighterEffects";
import Link from "@/layout/Link";
import { PoolStatusBars } from "@/layout/PoolStatusBars";
import { actionPointsAfterAction } from "@/libs/combat/actions";
import {
  combatPresentedBattleAtom,
  userBattleAtom,
  useUserDataSelector,
} from "@/utils/UserContext";

/** Inspect the presented combatant snapshot while preserving masked-player and AI profile restrictions. */
const MenuBoxCombat: React.FC = () => {
  // State
  const { data: userData, timeDiff } = useUserDataSelector((u) => ({
    userId: u.userId,
  }));
  const liveBattle = useAtomValue(userBattleAtom);
  const presentedBattle = useAtomValue(combatPresentedBattleAtom);
  // Follows the field, so a form never appears here before it has risen.
  const isPresentingLive = presentedBattle?.id === liveBattle?.id;
  const battle = isPresentingLive ? (presentedBattle ?? liveBattle) : liveBattle;

  // Character inspection follows the visible snapshot.
  const { selectedUser: battleUser } = useCombatInspection(battle, userData?.userId);

  // Calculate effective pool values with fallbacks
  const pools = useEffectivePools({
    battleUser,
    usersEffects: battle?.usersEffects,
  });

  // Guard
  if (!battle || !battleUser)
    return battle ? (
      <CombatInspectionPicker battle={battle} viewerId={userData?.userId} />
    ) : null;

  const canViewProfile = !battleUser.isAi && !battleUser.isMasked;
  const profile = `/userid/${battleUser.userId}`;
  const avatar = (
    <AvatarImage
      href={battleUser.avatar}
      alt={battleUser.username}
      size={48}
      className="m-0 size-12 w-12 rounded-md"
      hover_effect={canViewProfile}
      priority
    />
  );
  const ap = actionPointsAfterAction(battleUser, battle).availableActionPoints;
  return (
    <>
      <CombatInspectionPicker battle={battle} viewerId={userData?.userId} />
      <div className="my-2 flex items-center gap-2">
        {canViewProfile ? <Link href={profile}>{avatar}</Link> : avatar}
        <div className="min-w-0 flex-1">
          <div className="font-bold wrap-anywhere">
            {canViewProfile ? (
              <Link href={profile} className="hover:text-orange-500">
                {battleUser.username}{" "}
                <Link2 aria-hidden className="inline-block size-4" />
              </Link>
            ) : (
              battleUser.username
            )}
          </div>
          <div className="flex items-center gap-1 text-xs tabular-nums">
            <Zap aria-hidden className="size-3 text-amber-500" />
            {ap.toLocaleString()} AP
          </div>
        </div>
      </div>
      <PoolStatusBars
        pools={pools}
        remountOnChange
        lastRegenAt={battleUser.regenAt}
        regen={0}
        status="AWAKE"
        timeDiff={timeDiff}
      />
      <BattleUserTraits battle={battle} battleUser={battleUser} className="contents" />
      <div className="my-3">
        <FighterEffects key={battleUser.userId} battle={battle} user={battleUser} />
      </div>
    </>
  );
};

export default MenuBoxCombat;
