import { api } from "@/app/_trpc/client";

/** Refresh the affected case and its discussion after a confirmed moderation action. */
export const useReportCacheUpdate = () => {
  const utils = api.useUtils();
  return {
    refreshAfterMutation: (reportId: string, refreshUser: boolean) =>
      Promise.all([
        utils.reports.getAll.invalidate(),
        // Related-case previews embed status, so other open details need reconciliation too.
        utils.reports.get.invalidate(refreshUser ? undefined : { id: reportId }),
        utils.comments.getReportComments.invalidate({ id: reportId }),
        ...(refreshUser ? [utils.profile.getUser.invalidate()] : []),
      ]),
  };
};
