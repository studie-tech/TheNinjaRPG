"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type StaffApprovalGroup, StaffApprovalGroups } from "@/drizzle/constants";
import AvatarImage from "@/layout/Avatar";
import ContentBox from "@/layout/ContentBox";
import Conversation from "@/layout/Conversation";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { showMutationToast } from "@/libs/toast";
import {
  canApproveApplications,
  getApprovalGroup,
  isStaffRole,
} from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";

/** Render the manual staff applications screen independently of its route adapter. */
export function ApplicationDetailScreen({
  params,
}: {
  params: { applicationId: string };
}) {
  // State
  const applicationId = params.applicationId;
  const { data: me } = useUserDataSelector((profile) => ({ role: profile.role }));

  const [isDecisionPending, setDecisionPending] = useState(false);
  // Derived
  const isStaff = me?.role ? isStaffRole(me.role) : false;
  const canApprove = me?.role ? canApproveApplications(me.role) : false;

  // Query for application
  const { data: app, isPending } = api.applications.get.useQuery({ id: applicationId });

  // Render
  if (isPending) return <Loader explanation="Loading application" />;
  if (!app)
    return (
      <ContentBox
        title="Application"
        subtitle="Not found"
        defaultBackHref={isStaff ? "/manual/staff/applications" : "/manual/staff"}
      >
        Not found or you do not have access to this application.
      </ContentBox>
    );
  const approvalGroup = me?.role ? getApprovalGroup(me.role) : null;
  const staffVote =
    canApprove && approvalGroup
      ? app?.approvals?.find((a) => a.group === approvalGroup)?.state
      : undefined;

  const isPromotionReady = StaffApprovalGroups.every((group) =>
    app.approvals.some(
      (approval) => approval.group === group && approval.state === "APPROVED",
    ),
  );
  return (
    <>
      <ContentBox
        title={`Application: ${app.targetRole}`}
        subtitle={`Status: ${app.state.toLowerCase()}`}
        defaultBackHref={isStaff ? "/manual/staff/applications" : "/manual/staff"}
        topRightContent={
          canApprove && app.state !== "APPROVED" ? (
            <div className="flex gap-2">
              {(staffVote !== "APPROVED" || isPromotionReady) && (
                <ApproveButton
                  applicationId={app.id}
                  isPromotionRetry={isPromotionReady}
                  disabled={isDecisionPending}
                  setPending={setDecisionPending}
                />
              )}
              {staffVote !== "REJECTED" && (
                <RejectButton
                  applicationId={app.id}
                  disabled={isDecisionPending}
                  setPending={setDecisionPending}
                />
              )}
            </div>
          ) : undefined
        }
      >
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-16">
              <AvatarImage
                href={app.applicant?.avatar || ""}
                alt={app.applicant?.username || "Applicant"}
                hover_effect={true}
                priority={true}
                size={100}
              />
            </div>
            <div>
              <div className="font-semibold">
                <Link
                  href={`/username/${app.applicant?.username || "user"}`}
                  className="hover:text-orange-500"
                >
                  {app.applicant?.username || app.applicantUserId}
                </Link>
              </div>
              <div className="text-muted-foreground text-sm">
                Lvl. {app.applicant?.level || 0} {app.applicant?.rank || "STUDENT"}
                {" • "}
                {app.applicant?.village?.name || "Syndicate"}
              </div>
            </div>
          </div>
          <div className="pt-1">
            <div className="font-semibold">Motivation</div>
            <div className="whitespace-pre-wrap break-words">
              {app.motivation || ""}
            </div>
          </div>
          {isStaff && (
            <div className="pt-1">
              <div className="mb-1 font-semibold">Approvals</div>
              <div className="flex flex-wrap gap-2">
                <ApprovalBadge app={app} group="EVENT-ADMIN" label="Event" />
                <ApprovalBadge app={app} group="CODING-ADMIN" label="Coding" />
                <ApprovalBadge app={app} group="MODERATOR-ADMIN" label="Moderation" />
                <ApprovalBadge app={app} group="CONTENT-ADMIN" label="Content" />
              </div>
            </div>
          )}
        </div>
      </ContentBox>
      <Conversation
        title="Application Conversation"
        subtitle="Discuss this application"
        refreshKey={0}
        convo_id={app.conversationId}
        initialBreak={true}
      />
    </>
  );
}

type AppApproval = { group: string; state?: "APPROVED" | "REJECTED" };

type ApplicationForBadge = { approvals?: AppApproval[] };

const ApprovalBadge: React.FC<{
  app: ApplicationForBadge;
  group: StaffApprovalGroup;
  label: string;
}> = ({ app, group, label }) => {
  const decision = app?.approvals?.find((a) => a.group === group)?.state;
  const approved = decision === "APPROVED";
  const rejected = decision === "REJECTED";
  return (
    <Badge variant={approved ? "default" : rejected ? "destructive" : "secondary"}>
      {label}: {approved ? "Approved" : rejected ? "Rejected" : "Pending"}
    </Badge>
  );
};

const ApproveButton: React.FC<{
  applicationId: string;
  isPromotionRetry?: boolean;
  disabled: boolean;
  setPending: (pending: boolean) => void;
}> = ({ applicationId, isPromotionRetry, disabled, setPending }) => {
  const utils = api.useUtils();
  const { mutate, isPending } = api.applications.approve.useMutation({
    onMutate: () => setPending(true),
    onSettled: () => setPending(false),
    onError: async (_error, variables) => {
      await Promise.all([
        utils.applications.get.invalidate({ id: variables.id }),
        utils.applications.list.invalidate(),
      ]);
    },
    onSuccess: async (data, variables) => {
      showMutationToast(data);
      if (data.success || data.approvalRecorded) {
        await Promise.all([
          utils.applications.get.invalidate({ id: variables.id }),
          utils.applications.list.invalidate(),
        ]);
      }
    },
  });
  return (
    <Button
      disabled={isPending || disabled}
      onClick={() => mutate({ id: applicationId })}
    >
      <ThumbsUp className="mr-2 h-5 w-5" />
      {isPromotionRetry ? "Retry promotion" : "Approve"}
    </Button>
  );
};

const RejectButton: React.FC<{
  applicationId: string;
  disabled: boolean;
  setPending: (pending: boolean) => void;
}> = ({ applicationId, disabled, setPending }) => {
  const utils = api.useUtils();
  const { mutate, isPending } = api.applications.reject.useMutation({
    onMutate: () => setPending(true),
    onSettled: () => setPending(false),
    onSuccess: async (data) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) {
        await Promise.all([
          utils.applications.get.invalidate({ id: applicationId }),
          utils.applications.list.invalidate(),
        ]);
      }
    },
  });
  return (
    <Button
      variant="destructive"
      disabled={isPending || disabled}
      onClick={() => mutate({ id: applicationId })}
    >
      <ThumbsDown className="mr-2 h-5 w-5" />
      Reject
    </Button>
  );
};
