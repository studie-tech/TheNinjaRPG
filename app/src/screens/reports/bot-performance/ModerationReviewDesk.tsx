"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useModerationReviewDesk } from "@/hooks/useModerationReviewDesk";
import ContentBox from "@/layout/ContentBox";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { canBanUsers } from "@/utils/permissions";
import { humanizeConstant } from "@/utils/string";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import {
  MODERATION_REVIEW_OUTCOMES,
  MODERATION_REVIEW_RULES,
  MODERATION_SHADOW_POLICY,
} from "@/validators/moderationReview";
import type { ModBotPerformanceInput } from "@/validators/reports";

/** Independent case evaluation stays separate from the live report/sanction workflow. */
export function ModerationReviewDesk({ filters }: { filters: ModBotPerformanceInput }) {
  const { data: user } = useRequiredUserDataSelector((profile) => ({
    role: profile.role,
  }));
  const [category, setCategory] = useState<"all" | "disagreements" | "unlabeled">(
    "disagreements",
  );
  const [selectedId, setSelectedId] = useState("");
  const [ruleFilter, setRuleFilter] = useState<
    "all" | (typeof MODERATION_REVIEW_RULES)[number]
  >("all");
  const canView = !!user && canBanUsers(user);
  const queryFilters = {
    days: filters.days,
    surface: filters.surface,
    category,
    rule: ruleFilter,
  };
  const query = api.reports.getModerationReviewCases.useQuery(queryFilters, {
    enabled: canView,
    retry: false,
  });
  const counts = query.data?.evaluation;
  if (!canView) return null;
  return (
    <ContentBox
      id="moderation-review-desk"
      title="Independent case evaluation"
      subtitle="Review disagreements before expanding automation"
      initialBreak
    >
      <p className="text-sm">
        These are reported cases, not a random sample of all posts. Labels distinguish
        violations, cleared cases, matters handled elsewhere and missing evidence. Staff
        sanctions are separate from these labels.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="review-cohort" className="text-sm">
            Cases to inspect
          </label>
          <Select
            value={category}
            onValueChange={(value) => setCategory(value as typeof category)}
          >
            <SelectTrigger id="review-cohort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="disagreements">Prediction disagreements</SelectItem>
              <SelectItem value="unlabeled">No independent label</SelectItem>
              <SelectItem value="all">All reported cases</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label htmlFor="review-rule-filter" className="text-sm">
            Rule category
          </label>
          <Select
            value={ruleFilter}
            onValueChange={(value) => setRuleFilter(value as typeof ruleFilter)}
          >
            <SelectTrigger id="review-rule-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All rule categories</SelectItem>
              {MODERATION_REVIEW_RULES.map((value) => (
                <SelectItem key={value} value={value}>
                  {humanizeConstant(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Refresh cases
        </Button>
      </div>
      {counts && (
        <div className="my-4 rounded-md border p-3 text-sm">
          <h3 className="font-semibold">
            Shadow evaluation on this submission window and surface
          </h3>
          <p>
            {counts.evaluated} evaluated cases; {counts.supportedReview} supported
            review, {counts.unsupportedReview} unsupported review,{" "}
            {counts.missedViolation} missed violation, {counts.supportedClear} supported
            clear.
          </p>
          <p>
            {counts.labeled} labeled; {counts.conflicted} conflicting labels or rule
            categories; {counts.abstained} abstentions; {counts.stale} missing or stale
            shadow results; {counts.excluded} without a comparable binary outcome.
          </p>
          <p className="text-muted-foreground mt-2">
            Unanimous independent labels are required for comparison. These counts do
            not measure site-wide accuracy or recall. Policy:{" "}
            {query.data?.policyVersion}. Shadow evaluation{" "}
            {query.data?.enabled ? "enabled" : "disabled by the operator"}; no player
            sanctions are automated.
          </p>
        </div>
      )}
      {query.data?.truncated && (
        <p role="status" className="mb-3 text-sm">
          Showing the latest 200 reported cases. Narrow the submission window to inspect
          older cases.
        </p>
      )}
      {query.isPending ? (
        <Loader explanation="Loading evaluation cases" />
      ) : query.isError ? (
        <p role="alert">
          Could not load cases.{" "}
          <Button variant="outline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </p>
      ) : (
        <div className="divide-y">
          {!query.data?.cases.length && <p>No cases match this selection.</p>}
          {query.data?.cases.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="text-sm">
                <p className="font-semibold">
                  {humanizeConstant(entry.system)} ·{" "}
                  {entry.createdAt.toISOString().slice(0, 10)}
                </p>
                <p>
                  AI: {humanizeConstant(entry.predictedStatus ?? "NO_PREDICTION")} ·
                  Staff: {humanizeConstant(entry.status)}
                </p>
                <p>
                  {entry.labelCount} independent labels · Shadow:{" "}
                  {humanizeConstant(entry.shadow?.state ?? "NOT_RUN")}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => setSelectedId(entry.id)}
                aria-pressed={selectedId === entry.id}
              >
                Inspect case
              </Button>
            </div>
          ))}
        </div>
      )}
      {selectedId && (
        <CaseReview key={selectedId} id={selectedId} filters={queryFilters} />
      )}
    </ContentBox>
  );
}

function CaseReview({
  id,
  filters,
}: {
  id: string;
  filters: Parameters<typeof useModerationReviewDesk>[0];
}) {
  const query = api.reports.getModerationReviewCase.useQuery({ id }, { retry: false });
  const { label, shadow, feedback } = useModerationReviewDesk(filters, id);
  const [outcome, setOutcome] = useState<(typeof MODERATION_REVIEW_OUTCOMES)[number]>(
    "INSUFFICIENT_EVIDENCE",
  );
  const [rule, setRule] = useState<(typeof MODERATION_REVIEW_RULES)[number]>("OTHER");
  const [rationale, setRationale] = useState("");
  const data = query.data;
  const currentShadow = data?.shadows.find(
    (row) =>
      row.policyVersion === MODERATION_SHADOW_POLICY && row.model === data?.shadowModel,
  );
  const busy = label.isPending || shadow.isPending;
  return (
    <section className="mt-5 border-t pt-4" aria-label="Selected evaluation case">
      <h3 className="font-semibold">Case evidence</h3>
      {feedback && <FeedbackAlert feedback={feedback} />}
      {query.isPending ? (
        <Loader explanation="Loading case evidence" />
      ) : query.isError ? (
        <p role="alert">
          Could not load this case.{" "}
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </p>
      ) : !data ? (
        <p>This case is unavailable.</p>
      ) : (
        <>
          <p className="my-2 text-sm break-all">
            Case {id} ·{" "}
            <Link href={`/reports/${encodeURIComponent(id)}`} className="underline">
              Open report
            </Link>
          </p>
          <p className="text-sm">
            Review the attributed evidence before opening the AI result. Missing
            account, image or battle evidence requires human verification.
          </p>
          <pre className="my-3 max-h-96 overflow-auto rounded-md border p-3 text-xs break-words whitespace-pre-wrap">
            {JSON.stringify(data.evidence, null, 2)}
          </pre>
          <details className="my-3 text-sm">
            <summary className="cursor-pointer font-semibold">
              Original prediction and shadow result
            </summary>
            <p className="mt-2">
              Original:{" "}
              {humanizeConstant(data.originalPrediction.status ?? "NO_PREDICTION")} ·{" "}
              {data.originalPrediction.model ?? "Unknown model"} ·{" "}
              {data.originalPrediction.promptVersion ?? "Unknown prompt"}
            </p>
            {currentShadow ? (
              <>
                <p>
                  Shadow: {humanizeConstant(currentShadow.state)} /{" "}
                  {humanizeConstant(currentShadow.disposition ?? "NO_RESULT")} /{" "}
                  {humanizeConstant(currentShadow.rule ?? "NONE")}
                </p>
                <p className="whitespace-pre-wrap">{currentShadow.reasoning}</p>
                <p>
                  {currentShadow.model} · {currentShadow.policyVersion}
                </p>
                {currentShadow.state === "PENDING" && (
                  <p>
                    This attempt is pending. Refresh to check its result; an interrupted
                    attempt is retained to avoid duplicate charges.
                  </p>
                )}
              </>
            ) : (
              <p>No shadow attempt for this evidence and policy.</p>
            )}
          </details>
          <Button
            variant="outline"
            disabled={busy || !data.enabled || !!currentShadow}
            onClick={() => shadow.mutate({ id, evidenceHash: data.evidenceHash })}
          >
            {shadow.isPending ? "Evaluating…" : "Run shadow evaluation"}
          </Button>
          {!data.enabled && (
            <p className="mt-2 text-sm">
              The operator can enable this pilot with MODERATION_SHADOW_ENABLED=true.
              Staff labeling remains available.
            </p>
          )}
          <h4 className="mt-5 font-semibold">Independent label</h4>
          {!data.eligible ? (
            <p className="mt-2 text-sm">
              The reporter, subject and prior decision makers must recuse themselves.
              Escalated cases require the appropriate moderation role.
            </p>
          ) : data.alreadyReviewed ? (
            <p className="mt-2 text-sm">
              Your immutable label is recorded for this evidence version.
            </p>
          ) : (
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                label.mutate({
                  id,
                  evidenceHash: data.evidenceHash,
                  outcome,
                  rule,
                  rationale,
                });
              }}
            >
              <div>
                <label htmlFor="review-outcome">Independent outcome</label>
                <Select
                  value={outcome}
                  onValueChange={(value) => setOutcome(value as typeof outcome)}
                >
                  <SelectTrigger id="review-outcome">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODERATION_REVIEW_OUTCOMES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {humanizeConstant(value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="review-rule">Rule category</label>
                <Select
                  value={rule}
                  onValueChange={(value) => setRule(value as typeof rule)}
                >
                  <SelectTrigger id="review-rule">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODERATION_REVIEW_RULES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {humanizeConstant(value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="review-rationale">Evidence and rationale</label>
                <Textarea
                  id="review-rationale"
                  value={rationale}
                  onChange={(event) => setRationale(event.target.value)}
                  minLength={20}
                  maxLength={4000}
                  required
                  placeholder="Cite the attributable behavior, rule and missing evidence. Do not copy private account identifiers."
                />
              </div>
              <Button
                type="submit"
                disabled={
                  busy ||
                  rationale.trim().length < 20 ||
                  (outcome === "VIOLATION" && rule === "NONE")
                }
              >
                {label.isPending ? "Saving…" : "Record independent label"}
              </Button>
            </form>
          )}
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer">
              Independent reviews ({data.labels.length})
            </summary>
            {data.labels.map((entry) => (
              <div key={entry.id} className="mt-3 border-l-2 pl-3">
                <p>
                  {humanizeConstant(entry.outcome)} / {humanizeConstant(entry.rule)}
                </p>
                <p className="whitespace-pre-wrap">{entry.rationale}</p>
                <p>
                  {entry.createdAt.toISOString().replace("T", " ").slice(0, 19)} UTC ·{" "}
                  {entry.policyVersion}
                </p>
              </div>
            ))}
          </details>
          <p className="text-muted-foreground mt-3 text-xs break-all">
            Evidence version: {data.evidenceHash}
          </p>
        </>
      )}
    </section>
  );
}
