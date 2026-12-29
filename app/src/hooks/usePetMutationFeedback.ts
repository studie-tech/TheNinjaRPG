import { api } from "@/app/_trpc/client";
import { showMutationToast } from "@/libs/toast";
import type { useUserInfo } from "@/utils/UserContext";
import type { UserDeltaResponse } from "@/validators/userCache";

/** Inline feedback and cache recovery for pet mutations that answer with a user update. */
export const usePetMutationFeedback = ({
  setMessage,
  updateUser,
  onOwnerUpdate,
}: {
  setMessage: (message: string | null) => void;
  updateUser: ReturnType<typeof useUserInfo>["updateUser"];
  /** Receives each owner update before it reaches the profile cache; pet views reload here. */
  onOwnerUpdate?: (result: UserDeltaResponse) => void;
}) => {
  const utils = api.useUtils();
  /** Reconcile pet views after a committed or uncertain mutation. */
  const invalidatePetData = async () => {
    await Promise.all([
      utils.pets.getPet.invalidate(),
      utils.pets.getCollection.invalidate(),
    ]);
  };
  const finish = async (
    result: UserDeltaResponse,
    _variables: unknown,
    revision: number | undefined,
    hideSuccess: boolean,
  ) => {
    setMessage(result.success ? null : result.message);
    showMutationToast(result, { hideSuccess, hideError: true });
    onOwnerUpdate?.(result);
    await Promise.all([invalidatePetData(), updateUser(result, { revision })]);
  };
  /**
   * Finish a pet action whose confirmed result patches the views it captured; a rejection
   * may follow a changed snapshot, so it reloads them.
   */
  const finishPetAction = async (
    result: UserDeltaResponse,
    revision: number | undefined,
    reconcile: () => Promise<void>,
    hideSuccess = true,
  ) => {
    setMessage(result.success ? null : result.message);
    showMutationToast(result, { hideSuccess, hideError: true });
    onOwnerUpdate?.(result);
    await Promise.all([
      result.success ? reconcile() : invalidatePetData(),
      updateUser(result, { revision }),
    ]);
  };
  // A failed response can follow a committed write. Reload before offering it again.
  const recoverMutation = async () => {
    await Promise.all([invalidatePetData(), utils.profile.getUser.invalidate()]);
  };
  const failMutation = (cause: { message: string }) => {
    setMessage(cause.message);
    return recoverMutation();
  };
  const finishMutation = (
    result: UserDeltaResponse,
    variables: unknown,
    revision: number | undefined,
  ) => finish(result, variables, revision, false);
  const finishQuietMutation = (
    result: UserDeltaResponse,
    variables: unknown,
    revision: number | undefined,
  ) => finish(result, variables, revision, true);
  return {
    invalidatePetData,
    finishMutation,
    finishQuietMutation,
    finishPetAction,
    recoverMutation,
    failMutation,
  };
};
