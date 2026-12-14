import type { InfiniteData } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getAnsweredSurveys, getSurveyNotifications } from "@/deltas/survey";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import {
  captureStoredPlayerDraft,
  clearStoredPlayerDraft,
  playerDraftKey,
} from "@/libs/playerDrafts";
import { showMutationToast } from "@/libs/toast";
import { useUserDataSelector, useUserInfo } from "@/utils/UserContext";

const surveyListInput = { limit: 20 };

/** Share the survey listing and bind submissions to its exact query key and profile revision. */
export const useSurveys = (enabled: boolean) => {
  const { data: writer } = useUserDataSelector((u) => ({ userId: u.userId }));
  const utils = api.useUtils();
  const { prepareUserUpdate, updateUser, updateNotifications } = useUserInfo();
  const listCache = useQueryCacheUpdate<
    InfiniteData<RouterOutputs["survey"]["getSurveys"], number | null | undefined>
  >(getQueryKey(api.survey.getSurveys, surveyListInput, "infinite"));
  const surveys = api.survey.getSurveys.useInfiniteQuery(surveyListInput, {
    enabled,
    getNextPageParam: (page) => page.nextCursor,
  });
  const submit = api.survey.submit.useMutation({
    // Keep an offline response in the form with an inline retry message.
    networkMode: "always",
    meta: { handlesTransportError: true },
    onMutate: (input) => ({
      draft: captureStoredPlayerDraft(
        writer?.userId
          ? playerDraftKey(writer.userId, `survey:${input.surveyId}`)
          : null,
        input,
        ["description", "score"],
      ),
      list: listCache.prepareUpdate(),
      userRevision: prepareUserUpdate(),
    }),
    onSuccess: async (result, input, snapshot) => {
      showMutationToast(result, { hideSuccess: true });
      if (!result.success) {
        await utils.survey.getSurveys.invalidate();
        return;
      }
      clearStoredPlayerDraft(snapshot.draft);
      await Promise.all([
        listCache.updateCache(
          (current) => getAnsweredSurveys(current, input.surveyId),
          snapshot.list,
        ),
        updateUser(result, { revision: snapshot.userRevision }),
        updateNotifications((current) =>
          getSurveyNotifications(current, result.hasUnansweredSurveys ?? true),
        ),
        utils.survey.getResponses.invalidate({ surveyId: input.surveyId }),
      ]);
    },
  });
  return { surveys, submit };
};

/** Refresh survey availability after owner management actions. */
export const useManageSurveys = () => {
  const utils = api.useUtils();
  const refresh = async (result: { success: boolean; message: string }) => {
    showMutationToast(result, { hideSuccess: true });
    if (result.success) await utils.survey.getSurveys.invalidate();
  };
  const create = api.survey.create.useMutation({ onSuccess: refresh });
  const setActive = api.survey.setActive.useMutation({ onSuccess: refresh });
  return { create, setActive };
};
