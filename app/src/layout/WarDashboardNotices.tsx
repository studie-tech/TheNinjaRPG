"use client";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  WAR_POINT_CONVERSION_DAYS,
  WAR_POINT_PRESTIGE_RATE,
} from "@/drizzle/constants";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import ContentBox from "@/layout/ContentBox";
import Countdown from "@/layout/Countdown";
import { FeedbackAlert, type MutationFeedback } from "@/layout/FeedbackAlert";
import Link from "@/layout/Link";
import { MercenaryOffers } from "@/layout/WarMercenaries";
import { addDays } from "@/utils/time";
import { useRequiredUserInfo } from "@/utils/UserContext";

/** Surface open camps and expiring claims in the dashboard's standard themed container. */
export const WarDashboardNotices = () => {
  const [feedback, setFeedback] = useState<MutationFeedback | null>(null);
  const { timeDiff } = useRequiredUserInfo();
  const utils = api.useUtils();
  const claims = api.war.getWarPointClaims.useQuery(undefined, {
    refetchInterval: 60000,
  });
  const camps = api.war.getWarCampNotices.useQuery(undefined, {
    refetchInterval: 60000,
  });
  const cyphers = api.war.getWarCypherNotices.useQuery(undefined, {
    refetchInterval: 60000,
  });
  const convert = api.war.convertWarPoints.useMutation({
    onMutate: () => {
      setFeedback(null);
    },
    onSuccess: async (result) => {
      setFeedback(result);
      void utils.war.getWarPointClaims.invalidate();
      if (result.success) await utils.profile.getUser.invalidate();
    },
    onError: (error) => setFeedback({ success: false, message: error.message }),
  });
  // Remove expired offers at their server deadline, even between background polls.
  useRefreshAt(
    [
      ...(camps.data?.map((camp) => camp.endsAt) ?? []),
      ...(cyphers.data?.map((hunt) => hunt.endsAt) ?? []),
      ...(claims.data?.map((claim) => claim.endedAt && claimDeadline(claim.endedAt)) ??
        []),
    ],
    () => {
      void claims.refetch();
      void camps.refetch();
      void cyphers.refetch();
    },
    timeDiff,
  );
  const now = Date.now() - timeDiff;
  const activeHunts = cyphers.data?.filter((hunt) => hunt.endsAt.getTime() > now);
  const hasUpdates =
    !!claims.data?.length ||
    !!camps.data?.length ||
    !!activeHunts?.length ||
    !!feedback ||
    !!claims.error ||
    !!camps.error ||
    !!cyphers.error;
  return (
    <>
      <MercenaryOffers />
      {hasUpdates && (
        <div className="mb-4">
          <ContentBox title="War updates" alreadyHasH1>
            <div className="space-y-3">
              {(claims.error || camps.error || cyphers.error) && (
                <Alert variant="destructive">
                  <AlertDescription>
                    Unable to refresh war updates.
                    <Button
                      variant="outline"
                      onClick={() => {
                        void claims.refetch();
                        void camps.refetch();
                        void cyphers.refetch();
                      }}
                    >
                      Try again
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
              {activeHunts?.map((hunt) => (
                <div
                  key={hunt.id}
                  className="bg-popover flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                >
                  <div>
                    <h3 className="font-semibold">
                      {hunt.warType === "WORLD_WAR" ? "World War · " : ""}
                      {hunt.sector !== null
                        ? `Cypher Boss · Sector ${hunt.sector}`
                        : `Cypher Hunt · ${Math.min(100, Math.floor((hunt.ownProgress / Math.max(1, hunt.target)) * 100))}% encrypted`}
                    </h3>
                    <p className="text-muted-foreground text-sm">
                      Closes in{" "}
                      <Countdown
                        targetDate={hunt.endsAt}
                        timeDiff={timeDiff}
                        onEndShow="a moment"
                      />
                    </p>
                  </div>
                  <Button asChild size="sm">
                    <Link
                      href={
                        hunt.sector !== null
                          ? `/travel?sector=${hunt.sector}`
                          : "/townhall#Wars"
                      }
                    >
                      {hunt.sector !== null ? "Travel to boss" : "View Cypher Hunt"}
                    </Link>
                  </Button>
                </div>
              ))}
              {camps.data?.map((camp) => (
                <div
                  key={camp.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-popover p-3"
                >
                  <div>
                    <h3 className="font-semibold">
                      {camp.warType === "WORLD_WAR" ? "World War · " : ""}War camp ·
                      Sector {camp.sector}
                    </h3>
                    <p className="text-muted-foreground text-sm">
                      Closes in{" "}
                      <Countdown
                        targetDate={camp.endsAt}
                        timeDiff={timeDiff}
                        onEndShow="a moment"
                      />
                    </p>
                  </div>
                  <Button asChild size="sm">
                    <Link href={`/travel?sector=${camp.sector}`}>Travel to camp</Link>
                  </Button>
                </div>
              ))}
              {claims.data
                ?.filter(
                  (claim): claim is typeof claim & { endedAt: Date } => !!claim.endedAt,
                )
                .map((claim) => (
                  <div
                    key={claim.warId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-popover p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold">Your war reward is ready</h3>
                      <p className="text-sm">
                        {claim.points.toLocaleString()} war points →{" "}
                        {(claim.points * WAR_POINT_PRESTIGE_RATE).toLocaleString()}{" "}
                        prestige
                      </p>
                      <p className="text-muted-foreground text-sm">
                        Claim within{" "}
                        <Countdown
                          targetDate={claimDeadline(claim.endedAt)}
                          timeDiff={timeDiff}
                          onEndShow="a moment"
                        />
                      </p>
                    </div>
                    <Button
                      disabled={convert.isPending}
                      onClick={() => convert.mutate({ warId: claim.warId })}
                    >
                      {convert.isPending && convert.variables?.warId === claim.warId
                        ? "Converting..."
                        : "Convert all war points"}
                    </Button>
                  </div>
                ))}
              {feedback && <FeedbackAlert feedback={feedback} foreground />}
            </div>
          </ContentBox>
        </div>
      )}
    </>
  );
};

/** Last moment a finished war's points can be converted to prestige. */
const claimDeadline = (endedAt: Date) => addDays(endedAt, WAR_POINT_CONVERSION_DAYS);
