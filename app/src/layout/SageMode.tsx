import { Scissors } from "lucide-react";
import type React from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { REMOVAL_COST } from "@/drizzle/constants";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import ItemWithEffects from "@/layout/ItemWithEffects";
import Loader from "@/layout/Loader";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { isAvailableUserQuests } from "@/libs/quest/availability";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

interface CurrentSageModeProps {
  sageModeId: string;
  initialBreak?: boolean;
  /** Render without ContentBox chrome (e.g. inside a titled accordion). */
  embedded?: boolean;
}

/**
 * Equipped sage mode card plus reputation-paid removal. Hidden modes still load via
 * `sageMode.get`. Set `embedded` when the parent already provides a titled box
 * (profile edit accordion) so this does not wrap a second `ContentBox`.
 */
export const CurrentSageMode: React.FC<CurrentSageModeProps> = (props) => {
  const {
    data: userData,
    achievementProgress,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    reputationPoints: u.reputationPoints,
    status: u.status,
    autoWakeUp: u.autoWakeUp,
  }));
  const utils = api.useUtils();
  const { data, isFetching } = api.sageMode.get.useQuery({ id: props.sageModeId }, {});

  const { mutate: remove, isPending: isRemoving } =
    api.sageMode.removeSageMode.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (result, _variables, revision) => {
        showMutationToast(result, { hideSuccess: true });
        if (!result.success && result.userRecovery)
          await updateUser(result, { revision });
        if (result.success) {
          await updateUser(
            // Patch locally only when removal leaves every quest's availability unchanged.
            (current) => {
              const patch = { sageModeId: null, sageMode: null };
              const afterRemoval = { ...current, ...patch };
              const catalogue = utils.quests.getAchievementCatalogue.getData();
              // Published achievements leave userQuests; their eligibility still
              // determines which progress rows the full profile contains.
              if (achievementProgress?.length && !catalogue) return undefined;
              if (
                achievementProgress?.some(
                  (entry) => !catalogue?.some((quest) => quest.id === entry.questId),
                )
              ) {
                return undefined;
              }
              const quests = [
                ...current.userQuests.map((entry) => ({ ...entry.quest, ...entry })),
                ...(achievementProgress ?? []).flatMap((entry) => {
                  const quest = catalogue?.find((quest) => quest.id === entry.questId);
                  return quest ? [{ ...quest, ...entry }] : [];
                }),
              ];
              if (
                quests.some(
                  (quest) =>
                    isAvailableUserQuests(quest, current, true).check !==
                    isAvailableUserQuests(quest, afterRemoval, true).check,
                )
              ) {
                return undefined;
              }
              return patch;
            },
            { revision, delta: result.userDelta, userRecovery: result.userRecovery },
          );
        }
      },
    });

  const canAfford = (userData?.reputationPoints ?? 0) >= REMOVAL_COST;
  const canRemove = canAttemptAwakeAction(userData);
  const canProceed = canAfford && canRemove;
  const repsNeeded = Math.max(0, REMOVAL_COST - (userData?.reputationPoints ?? 0));

  const body = (
    <>
      {(isFetching || isRemoving) && <Loader explanation="Loading sage mode" />}
      {!isFetching && data && userData && (
        <>
          <ItemWithEffects item={data} key={data.id} />
          <Confirm
            title="Sage Mode Removal"
            proceed_label={
              canAfford
                ? `Remove for ${REMOVAL_COST} reps`
                : `Need ${repsNeeded} more reps`
            }
            isValid={!isFetching && canProceed}
            disabled={!canProceed}
            button={
              <Button id="check" className="w-full" disabled={!canProceed}>
                <Scissors className="mr-2 h-6 w-6" />
                Remove Sage Mode
              </Button>
            }
            onAccept={(e) => {
              e.preventDefault();
              if (canProceed) remove();
            }}
          >
            <p>
              {!canRemove ? (
                <>You cannot remove sage mode while {userData.status.toLowerCase()}.</>
              ) : canAfford ? (
                <>
                  Abandon your current sage mode. This costs{" "}
                  <b>{REMOVAL_COST} reputation points</b>.
                </>
              ) : (
                <>
                  You need <b>{repsNeeded} more reputation points</b> to abandon your
                  sage mode ({REMOVAL_COST} required).
                </>
              )}
            </p>
          </Confirm>
        </>
      )}
    </>
  );

  if (props.embedded) {
    return body;
  }

  return (
    <ContentBox
      title="Sage Mode"
      subtitle="Your awakened sage mode"
      initialBreak={props.initialBreak}
    >
      {body}
    </ContentBox>
  );
};
