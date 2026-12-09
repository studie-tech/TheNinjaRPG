"use client";

import { useRef, useState } from "react";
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
import Modal from "@/layout/Modal";
import type { ModerationEvidence } from "@/libs/moderation/evidence";
import { parseHtml } from "@/utils/parse";
import { canBanUsers } from "@/utils/permissions";
import { sanitizeModerationEvidenceMarkup } from "@/utils/sanitize";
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
  const inspectTrigger = useRef<HTMLElement>(null);
  const cohortTrigger = useRef<HTMLButtonElement>(null);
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
            <SelectTrigger id="review-cohort" ref={cohortTrigger}>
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
          Filters apply to the latest 200 reported cases in this submission window and
          surface. Older cases are outside these results.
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
                <p className="text-muted-foreground break-all">Case {entry.id}</p>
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
                onClick={(event) => {
                  inspectTrigger.current = event.currentTarget;
                  setSelectedId(entry.id);
                }}
                aria-haspopup="dialog"
              >
                Inspect case
              </Button>
            </div>
          ))}
        </div>
      )}
      {selectedId && (
        <Modal
          title="Case evidence"
          isOpen
          setIsOpen={() => {
            if (!inspectTrigger.current?.isConnected)
              inspectTrigger.current = cohortTrigger.current;
            setSelectedId("");
          }}
          returnFocusRef={inspectTrigger}
          className="sm:max-w-3xl"
        >
          <CaseReview key={selectedId} id={selectedId} filters={queryFilters} />
        </Modal>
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
  const query = api.reports.getModerationReviewCase.useQuery(
    { id },
    { retry: false, refetchOnMount: "always" },
  );
  const { label, shadow, feedback } = useModerationReviewDesk(filters, id);
  const [outcome, setOutcome] = useState<(typeof MODERATION_REVIEW_OUTCOMES)[number]>(
    "INSUFFICIENT_EVIDENCE",
  );
  const [rule, setRule] = useState<(typeof MODERATION_REVIEW_RULES)[number]>("OTHER");
  const [rationale, setRationale] = useState("");
  const data = query.data;
  const [draftHash, setDraftHash] = useState(data?.evidenceHash);
  const [evidenceChanged, setEvidenceChanged] = useState(false);
  if (data && draftHash !== data.evidenceHash) {
    setDraftHash(data.evidenceHash);
    setEvidenceChanged(draftHash !== undefined);
    setOutcome("INSUFFICIENT_EVIDENCE");
    setRule("OTHER");
    setRationale("");
  }
  const currentShadow = data?.shadows.find(
    (row) =>
      row.policyVersion === MODERATION_SHADOW_POLICY && row.model === data?.shadowModel,
  );
  const busy = label.isPending || shadow.isPending;
  return (
    <section aria-label="Selected evaluation case">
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
          <CaseEvidence evidence={data.evidence} />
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
                  <div>
                    <p>
                      This attempt is pending. Refresh to check its result; an
                      interrupted attempt is retained to avoid duplicate charges.
                    </p>
                    <Button
                      variant="outline"
                      disabled={query.isFetching}
                      onClick={() => void query.refetch()}
                    >
                      Refresh result
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <p>No shadow attempt for this evidence and policy.</p>
            )}
          </details>
          <Button
            variant="outline"
            disabled={busy || !data.enabled || !data.canRunShadow || !!currentShadow}
            onClick={() => shadow.mutate({ id, evidenceHash: data.evidenceHash })}
          >
            {shadow.isPending ? "Evaluating…" : "Run shadow evaluation"}
          </Button>
          {!data.canRunShadow && (
            <p className="mt-2 text-sm">
              You do not have permission to run shadow evaluation for this case.
            </p>
          )}
          {!data.enabled && (
            <p className="mt-2 text-sm">
              Shadow evaluation is currently unavailable. Staff labeling remains
              available.
            </p>
          )}
          <h4 className="mt-5 font-semibold">Independent label</h4>
          {evidenceChanged && (
            <p role="status" className="mt-2 text-sm">
              Evidence changed. Your draft was cleared; review the new evidence before
              recording a label.
            </p>
          )}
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

function CaseEvidence({ evidence }: { evidence: ModerationEvidence }) {
  return (
    <div className="my-3 space-y-3 text-sm break-words">
      <p className="text-muted-foreground">
        {humanizeConstant(evidence.surface)} · {humanizeConstant(evidence.visibility)}
        {evidence.reportedAuthorId && (
          <span className="block break-all">
            Reported author: {evidence.reportedAuthorId}
          </span>
        )}
      </p>
      <div className="rounded-md border p-3">
        <h4 className="font-semibold">Reported content</h4>
        {Object.keys(evidence.target).length ? (
          Object.entries(evidence.target)
            .filter(([key]) => !key.endsWith("Markup"))
            .map(([key, text]) => (
              <div key={key} className="mt-2">
                <h5 className="font-semibold">{humanizeConstant(key)}</h5>
                <EvidenceText text={text} markup={evidence.target[`${key}Markup`]} />
              </div>
            ))
        ) : (
          <p>No reported text is available.</p>
        )}
        <EvidenceLinks links={evidence.linkDestinations} />
      </div>
      {evidence.reporterAllegation && (
        <div>
          <h4 className="font-semibold">Reporter allegation · unverified</h4>
          <p className="whitespace-pre-wrap">{evidence.reporterAllegation}</p>
        </div>
      )}
      {!!evidence.evidenceLimitations.length && (
        <div className="rounded-md border p-3">
          <h4 className="font-semibold">Evidence limitations</h4>
          <ul className="list-disc pl-5">
            {evidence.evidenceLimitations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h4 className="font-semibold">Conversation context · oldest first</h4>
        <p className="text-muted-foreground">
          Context and quoted accusations do not establish an offense. Quote attribution
          is unverified.
        </p>
        {evidence.conversation.length ? (
          <ol aria-label="Conversation messages" className="mt-2 space-y-2">
            {evidence.conversation.map((message, index) => (
              <li key={`${message.at}-${index}`} className="rounded-md border p-3">
                <p className="font-semibold break-all">
                  {message.authorId === message.displayedSpeakerId
                    ? "Author"
                    : "Displayed speaker"}
                  : {message.authorName} · {message.displayedSpeakerId}
                </p>
                <p className="text-muted-foreground break-all">
                  {message.authorId !== message.displayedSpeakerId && (
                    <>Responsible author: {message.authorId}</>
                  )}
                  <time className="block" dateTime={message.at}>
                    {message.at.replace("T", " ").replace(/\.\d+Z$/, " UTC")}
                  </time>
                </p>
                <EvidenceText text={message.content} markup={message.quotedMarkup} />
                <EvidenceLinks links={message.linkDestinations} />
              </li>
            ))}
          </ol>
        ) : (
          <p>No conversation context was supplied.</p>
        )}
      </div>
    </div>
  );
}

function EvidenceText({ text, markup }: { text: string; markup?: string }) {
  return (
    <div className="whitespace-pre-wrap">
      {markup ? parseHtml(sanitizeModerationEvidenceMarkup(markup)) : text}
    </div>
  );
}

function EvidenceLinks({ links }: { links: string[] }) {
  return links.length ? (
    <div className="mt-2">
      <h5 className="font-semibold">Link destinations</h5>
      <ul className="list-disc pl-5 break-all">
        {links.map((url, index) => (
          <li key={`${url}-${index}`}>{url}</li>
        ))}
      </ul>
    </div>
  ) : null;
}
