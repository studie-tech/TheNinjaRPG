import { BattleTeams } from "@/layout/BattleFocusView";
import type { ReturnedBattle } from "@/libs/combat/types";
import {
  ReplayFighterDetails,
  type ReplayFighterOutcomes,
  ReplayFighters,
  ReplayNextRound,
} from "@/screens/battlelog/ReplayFighters";

/** Expanded replays use combat's team HUD, with recorded outcomes and delayed effects on demand. */
export const ReplayDetails = ({
  battle,
  outcomes,
  isFinished,
  isFullscreen,
}: {
  battle: ReturnedBattle;
  outcomes?: ReplayFighterOutcomes;
  isFinished: boolean;
  isFullscreen: boolean;
}) =>
  isFullscreen ? (
    <BattleTeams
      battle={battle}
      fighters={battle.usersState.filter((user) => !user.hidden)}
      renderDetails={(user) => (
        <ReplayFighterDetails
          battle={battle}
          user={user}
          outcomes={outcomes}
          isFinished={isFinished}
        />
      )}
    />
  ) : (
    <>
      <section aria-label="Fighter details">
        <ReplayFighters battle={battle} outcomes={outcomes} isFinished={isFinished} />
        <p className="text-muted-foreground mt-2 text-xs">
          Modifier bars total active percentage points, including gear and keystones.
          Conditions are listed with each effect; these bars do not predict damage.
          Replays expire with their battle logs.
        </p>
      </section>
      <section aria-label="Pending effects">
        <ReplayNextRound battle={battle} isFinished={isFinished} />
      </section>
    </>
  );
