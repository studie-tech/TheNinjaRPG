import type { InfiniteData } from "@tanstack/react-query";
import type { RouterOutputs } from "@/app/_trpc/client";
import type { NavBarDropdownLink } from "@/libs/menus";

/** Apply the confirmed once-only survey reputation grant to the player's balances. */
export const getSurveySubmissionUserUpdate = (reward: number) => ({
  userDelta: { reputationPoints: reward, reputationPointsTotal: reward },
});

/** Mark a confirmed submission in the captured survey list without reloading prompts. */
export const getAnsweredSurveys = (
  current: InfiniteData<
    RouterOutputs["survey"]["getSurveys"],
    number | null | undefined
  >,
  surveyId: string,
) => ({
  ...current,
  pages: current.pages.map((page) => ({
    ...page,
    data: page.data.map((row) =>
      row.id === surveyId ? { ...row, answered: true } : row,
    ),
  })),
});

/** Remove the survey alert only when the server confirms no unanswered survey remains. */
export const getSurveyNotifications = (
  current: NavBarDropdownLink[] | undefined,
  hasUnansweredSurveys: boolean,
) =>
  hasUnansweredSurveys
    ? current
    : current?.filter((notice) => notice.href !== "/manual/opinions#surveys");
