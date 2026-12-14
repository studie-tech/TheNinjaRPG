"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Gift, MessageSquare, Plus, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import {
  SURVEY_DESCRIPTION_MAX_LENGTH,
  SURVEY_MAX_REPUTATION_REWARD,
  SURVEY_SCORE_MAX,
  SURVEY_SCORE_MIN,
} from "@/drizzle/constants";
import { usePlayerDraft } from "@/hooks/usePlayerDraft";
import { useManageSurveys, useSurveys } from "@/hooks/useSurveys";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { EmptyState } from "@/layout/EmptyState";
import Loader from "@/layout/Loader";
import { PlayerDraftNotice } from "@/layout/PlayerDraftNotice";
import { QueryError } from "@/layout/QueryError";
import { canManageSurveys } from "@/utils/permissions";
import { useUserDataSelector } from "@/utils/UserContext";
import {
  type CreateSurveySchema,
  createSurveySchema,
  type SubmitSurveySchema,
  submitSurveySchema,
} from "@/validators/survey";

/** Anonymous owner surveys share the Opinions page with staff reviews. */
export function Surveys() {
  const { data: user } = useUserDataSelector((profile) => ({ role: profile.role }));
  const { surveys, submit } = useSurveys(!!user);
  const [isCreating, setIsCreating] = useState(false);
  const isOwner = !!user && canManageSurveys(user.role);
  const prompts = surveys.data?.pages.flatMap((page) => page.data) ?? [];
  return (
    <ContentBox
      id="surveys"
      title="Anonymous surveys"
      subtitle="Help shape the game"
      initialBreak
      topRightContent={
        isOwner ? (
          <Button
            size="sm"
            variant="outline"
            disabled={isCreating}
            onClick={() => setIsCreating(true)}
          >
            <Plus aria-hidden className="mr-2 h-4 w-4" />
            Create survey
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <div className="bg-muted/40 flex items-start gap-3 rounded-md p-4">
          <ShieldCheck aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">Your feedback is anonymous</p>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Only game owners can read your rating and feedback. Your username and
              account details are hidden. Avoid including details that identify you.
            </p>
          </div>
        </div>
        {isOwner && isCreating && (
          <CreateSurvey
            onCreated={() => setIsCreating(false)}
            onCancel={() => setIsCreating(false)}
          />
        )}
        {!user && <p>Sign in to answer surveys.</p>}
        {user && surveys.isPending && <Loader explanation="Loading surveys" />}
        {user && surveys.error && (
          <QueryError
            message="Surveys could not be loaded. Please try again."
            onRetry={() => void surveys.refetch()}
            isRetrying={surveys.isFetching}
            layout="panel"
          />
        )}
        {user && !surveys.isPending && !surveys.error && prompts.length === 0 && (
          <EmptyState
            icon={MessageSquare}
            title="No open surveys"
            description="Check back here for new opportunities to share your feedback."
          />
        )}
        {prompts.map((prompt) => (
          <SurveyCard
            key={prompt.id}
            prompt={prompt}
            isOwner={isOwner}
            submit={submit}
          />
        ))}
        {surveys.hasNextPage && (
          <Button
            variant="outline"
            disabled={surveys.isFetchingNextPage}
            onClick={() => void surveys.fetchNextPage()}
          >
            Load more surveys
          </Button>
        )}
      </div>
    </ContentBox>
  );
}

const CreateSurvey = ({
  onCreated,
  onCancel,
}: {
  onCreated: () => void;
  onCancel: () => void;
}) => {
  const { create } = useManageSurveys();
  const form = useForm<CreateSurveySchema>({
    resolver: zodResolver(createSurveySchema),
    defaultValues: { title: "", description: "", reputationReward: 0 },
  });
  const [title, description, reputationReward] = useWatch({
    control: form.control,
    name: ["title", "description", "reputationReward"],
  });
  const errors = form.formState.errors;
  return (
    <form
      aria-label="Create survey"
      className="bg-card space-y-5 rounded-lg border p-4 sm:p-6"
      onSubmit={form.handleSubmit((values) => {
        if (create.isPending) return;
        create.mutate(values, {
          onSuccess: (result) => {
            if (result.success) onCreated();
          },
        });
      })}
    >
      <div>
        <h3 className="text-xl font-semibold">Create a survey</h3>
        <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
          Players choose a rating and leave written feedback. The question and reward
          cannot be changed after publishing.
        </p>
      </div>
      <fieldset disabled={create.isPending} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="survey-title">Survey title</Label>
          <Input
            id="survey-title"
            placeholder="What should we focus on next?"
            maxLength={255}
            {...form.register("title")}
            aria-invalid={!!errors.title}
            aria-describedby="survey-title-error"
          />
          <FieldError id="survey-title-error" message={errors.title?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="survey-prompt">Question and context</Label>
          <Textarea
            id="survey-prompt"
            rows={8}
            className="resize-y leading-relaxed"
            placeholder="Explain what you would like feedback on and what the rating should represent."
            maxLength={SURVEY_DESCRIPTION_MAX_LENGTH}
            {...form.register("description")}
            aria-invalid={!!errors.description}
            aria-describedby="survey-prompt-hint survey-prompt-error"
          />
          <p id="survey-prompt-hint" className="text-muted-foreground text-sm">
            Use blank lines to separate paragraphs and a dash for each list item.
          </p>
          <FieldError id="survey-prompt-error" message={errors.description?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="survey-reward">Reputation point reward</Label>
          <NumberInput
            id="survey-reward"
            className="max-w-40"
            min={0}
            max={SURVEY_MAX_REPUTATION_REWARD}
            step={1}
            {...form.register("reputationReward", { valueAsNumber: true })}
            aria-invalid={!!errors.reputationReward}
            aria-describedby="survey-reward-hint survey-reward-error"
          />
          <p id="survey-reward-hint" className="text-muted-foreground text-sm">
            Set to 0 for no reward. Every participant receives the same reward,
            regardless of rating.
          </p>
          <FieldError
            id="survey-reward-error"
            message={errors.reputationReward?.message}
          />
        </div>
      </fieldset>
      <details className="rounded-md border p-4">
        <summary className="cursor-pointer font-medium">Preview survey</summary>
        <div className="mt-4 space-y-4">
          <h4 className="text-xl font-semibold break-words">
            {title.trim() || "Survey title"}
          </h4>
          <SurveyDescription
            description={
              description.trim() || "Your question and context will appear here."
            }
          />
          <SurveyReward amount={reputationReward} />
          <p className="text-muted-foreground text-sm">
            Players will choose a rating from {SURVEY_SCORE_MIN} to {SURVEY_SCORE_MAX}{" "}
            and add written feedback.
          </p>
        </div>
      </details>
      <FieldError
        message={
          create.error?.message ??
          (create.data?.success === false ? create.data.message : undefined)
        }
      />
      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="outline"
          disabled={create.isPending}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button type="submit" loading={create.isPending}>
          Publish survey
        </Button>
      </div>
    </form>
  );
};

const SurveyCard = ({
  prompt,
  isOwner,
  submit,
}: {
  prompt: SurveyPrompt;
  isOwner: boolean;
  submit: SubmitMutation;
}) => {
  const [showResponses, setShowResponses] = useState(false);
  const { setActive } = useManageSurveys();
  return (
    <article
      aria-labelledby={`survey-heading-${prompt.id}`}
      className="bg-card overflow-hidden rounded-lg border"
    >
      <div className="space-y-5 p-4 sm:p-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">
              {!prompt.isActive
                ? "Closed"
                : prompt.answered
                  ? "Answered"
                  : "Open for feedback"}
            </Badge>
            <SurveyReward amount={prompt.reputationReward} />
          </div>
          <h3
            id={`survey-heading-${prompt.id}`}
            className="text-2xl leading-snug font-semibold break-words"
          >
            {prompt.title}
          </h3>
        </div>
        <SurveyDescription description={prompt.description} />
      </div>
      {prompt.answered ? (
        <div
          role="status"
          className="bg-muted/30 flex items-start gap-3 border-t p-4 sm:px-6"
        >
          <CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Thank you for sharing your feedback</p>
            <p className="text-muted-foreground mt-1 text-sm">
              Your anonymous response has been submitted. You can answer each survey
              once.
            </p>
          </div>
        </div>
      ) : prompt.isActive ? (
        <SurveyAnswer prompt={prompt} submit={submit} />
      ) : (
        <p className="text-muted-foreground border-t p-4 sm:px-6">
          This survey is closed and no longer accepts responses.
        </p>
      )}
      {isOwner && (
        <details className="border-t p-4 sm:px-6">
          <summary className="cursor-pointer text-sm font-medium">
            Owner controls
          </summary>
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                aria-expanded={showResponses}
                aria-controls={`survey-responses-${prompt.id}`}
                onClick={() => setShowResponses((value) => !value)}
              >
                <MessageSquare aria-hidden className="mr-2 h-4 w-4" />
                {showResponses ? "Hide responses" : "Read responses"}
              </Button>
              <Confirm
                title={prompt.isActive ? "Close this survey?" : "Reopen this survey?"}
                button={
                  <Button variant="ghost" disabled={setActive.isPending}>
                    {prompt.isActive ? "Close survey" : "Reopen survey"}
                  </Button>
                }
                disabled={setActive.isPending}
                isLoading={setActive.isPending}
                keepOpenOnAccept
                proceed_label={prompt.isActive ? "Close survey" : "Reopen survey"}
                onAccept={(_event, { close }) =>
                  setActive.mutate(
                    { id: prompt.id, isActive: !prompt.isActive },
                    {
                      onSuccess: (result) => {
                        if (result.success) close();
                      },
                    },
                  )
                }
              >
                <p>
                  {prompt.isActive
                    ? "Players will no longer be able to respond. Existing responses are kept, and you can reopen the survey later."
                    : "Players who have not answered can submit a response and receive the survey reward."}
                </p>
                <FieldError
                  message={
                    setActive.error?.message ??
                    (setActive.data?.success === false
                      ? setActive.data.message
                      : undefined)
                  }
                />
              </Confirm>
            </div>
            <FieldError
              message={
                setActive.error?.message ??
                (setActive.data?.success === false ? setActive.data.message : undefined)
              }
            />
            {showResponses && (
              <div id={`survey-responses-${prompt.id}`}>
                <SurveyResponses surveyId={prompt.id} />
              </div>
            )}
          </div>
        </details>
      )}
    </article>
  );
};

const SurveyAnswer = ({
  prompt,
  submit,
}: {
  prompt: SurveyPrompt;
  submit: SubmitMutation;
}) => {
  const form = useForm<SubmitSurveySchema>({
    resolver: zodResolver(submitSurveySchema),
    defaultValues: { surveyId: prompt.id, description: "" },
  });
  const { data: writer } = useUserDataSelector((u) => ({ userId: u.userId }));
  const draft = usePlayerDraft({
    form,
    ownerId: writer?.userId,
    scope: `survey:${prompt.id}`,
    fields: ["description", "score"],
    validate: (values) =>
      values.score == null ||
      (typeof values.score === "number" &&
        Number.isInteger(values.score) &&
        values.score >= SURVEY_SCORE_MIN &&
        values.score <= SURVEY_SCORE_MAX),
  });
  const score = useWatch({ control: form.control, name: "score" });
  const description = useWatch({ control: form.control, name: "description" });
  const isSubmitting = submit.isPending;
  const isThisSubmission = submit.variables?.surveyId === prompt.id;
  return (
    <form
      className="bg-muted/20 space-y-5 border-t p-4 sm:p-6"
      aria-label={`Respond to ${prompt.title}`}
      onSubmit={form.handleSubmit(async (values) => {
        if (!isSubmitting) {
          const snapshot = draft.prepare(values);
          try {
            // The promise acknowledges the captured draft even after this form unmounts.
            const result = await submit.mutateAsync(values);
            if (result.success) draft.complete(snapshot);
          } catch {
            // Mutation state presents transport failures beside the retained feedback.
          }
        }
      })}
    >
      <PlayerDraftNotice draft={draft} disabled={isSubmitting} />
      <fieldset disabled={isSubmitting} className="space-y-5">
        <legend className="sr-only">Your response</legend>
        <fieldset
          aria-describedby={`survey-rating-hint-${prompt.id} survey-score-error-${prompt.id}`}
        >
          <legend className="mb-2 font-semibold">Your rating</legend>
          <p
            id={`survey-rating-hint-${prompt.id}`}
            className="text-muted-foreground mb-3 text-sm"
          >
            Choose one rating. {SURVEY_SCORE_MIN} is the lowest and {SURVEY_SCORE_MAX}{" "}
            is the highest.
          </p>
          <Controller
            control={form.control}
            name="score"
            render={({ field }) => (
              <div className="grid grid-cols-5 gap-2">
                {Array.from(
                  { length: SURVEY_SCORE_MAX - SURVEY_SCORE_MIN + 1 },
                  (_, index) => index + SURVEY_SCORE_MIN,
                ).map((value) => (
                  <label key={value} className="relative min-w-0">
                    <input
                      type="radio"
                      value={value}
                      name={field.name}
                      ref={value === SURVEY_SCORE_MIN ? field.ref : undefined}
                      onBlur={field.onBlur}
                      checked={field.value === value}
                      onChange={() => field.onChange(value)}
                      className="peer sr-only"
                      aria-label={`Rating ${value} of ${SURVEY_SCORE_MAX}`}
                      aria-invalid={!!form.formState.errors.score}
                    />
                    <span className="border-input bg-background hover:bg-accent peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-ring flex min-h-[48px] cursor-pointer items-center justify-center rounded-md border text-xl font-semibold transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
                      {value}
                    </span>
                  </label>
                ))}
              </div>
            )}
          />
          <div
            className="text-muted-foreground mt-2 flex justify-between text-xs"
            aria-hidden
          >
            <span>Lowest</span>
            <span>
              {score ? `${score} / ${SURVEY_SCORE_MAX} selected` : "No rating selected"}
            </span>
            <span>Highest</span>
          </div>
          <FieldError
            id={`survey-score-error-${prompt.id}`}
            message={form.formState.errors.score?.message}
          />
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor={`survey-answer-${prompt.id}`} className="font-semibold">
            Your feedback
          </Label>
          <p
            id={`survey-answer-hint-${prompt.id}`}
            className="text-muted-foreground text-sm"
          >
            What influenced your rating? Specific examples and suggestions help us
            improve.
          </p>
          <Textarea
            id={`survey-answer-${prompt.id}`}
            rows={6}
            className="resize-y leading-relaxed"
            placeholder="Share what works well and what you would change…"
            maxLength={SURVEY_DESCRIPTION_MAX_LENGTH}
            {...form.register("description")}
            aria-invalid={!!form.formState.errors.description}
            aria-describedby={`survey-answer-hint-${prompt.id} survey-answer-error-${prompt.id}`}
          />
          <div className="text-muted-foreground text-right text-xs tabular-nums">
            {description.length.toLocaleString()} /{" "}
            {SURVEY_DESCRIPTION_MAX_LENGTH.toLocaleString()} characters
          </div>
          <FieldError
            id={`survey-answer-error-${prompt.id}`}
            message={form.formState.errors.description?.message}
          />
        </div>
      </fieldset>
      {isThisSubmission && (
        <FieldError
          message={
            (submit.error
              ? "We could not confirm your response was saved. Your feedback is still here; please try again."
              : undefined) ??
            (submit.data?.success === false ? submit.data.message : undefined)
          }
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground max-w-sm text-sm leading-relaxed">
          One response per player. You cannot edit your response after submitting.
        </p>
        <Button
          type="submit"
          className="min-h-[44px] w-full sm:w-auto"
          disabled={isSubmitting}
          loading={isThisSubmission && isSubmitting}
        >
          Submit feedback
        </Button>
      </div>
      {prompt.reputationReward > 0 && (
        <p className="text-muted-foreground text-sm">
          You receive {prompt.reputationReward} reputation points when you submit,
          regardless of your rating.
        </p>
      )}
    </form>
  );
};

const SurveyResponses = ({ surveyId }: { surveyId: string }) => {
  const query = api.survey.getResponses.useInfiniteQuery(
    { surveyId, limit: 20 },
    { getNextPageParam: (page) => page.nextCursor },
  );
  const summary = query.data?.pages[0];
  if (query.isPending) return <Loader explanation="Loading anonymous responses" />;
  if (query.error)
    return (
      <QueryError
        message="Responses could not be loaded. Please try again."
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
        layout="panel"
      />
    );
  return (
    <section className="space-y-3" aria-label="Anonymous survey responses">
      <dl className="bg-muted/40 grid grid-cols-2 gap-4 rounded-md p-4">
        <div>
          <dt className="text-muted-foreground text-sm">Responses</dt>
          <dd className="text-2xl font-semibold tabular-nums">{summary?.count ?? 0}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-sm">Average rating</dt>
          <dd className="text-2xl font-semibold tabular-nums">
            {summary?.average != null
              ? `${summary.average.toFixed(2)} / ${SURVEY_SCORE_MAX}`
              : "—"}
          </dd>
        </div>
      </dl>
      {summary?.count === 0 && (
        <EmptyState
          title="No responses yet"
          description="Anonymous feedback will appear here when players respond."
        />
      )}
      {query.data?.pages
        .flatMap((page) => page.data)
        .map((response) => (
          <div key={response.id} className="space-y-3 border-t pt-4">
            <Badge variant="outline">
              Rating: {response.score} / {SURVEY_SCORE_MAX}
            </Badge>
            <p className="leading-relaxed break-words whitespace-pre-wrap">
              {response.description}
            </p>
          </div>
        ))}
      {query.hasNextPage && (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Load more responses
        </Button>
      )}
    </section>
  );
};

const SurveyReward = ({ amount }: { amount: number }) =>
  amount > 0 && Number.isFinite(amount) ? (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium">
      <Gift aria-hidden className="h-4 w-4" />
      {amount} reputation points
    </span>
  ) : null;

/** Preserve plain-text paragraphs and dash lists without interpreting HTML or links. */
const SurveyDescription = ({ description }: { description: string }) => (
  <div className="max-w-prose space-y-4 leading-relaxed break-words">
    {description.split(/\n\s*\n/).map((paragraph, index) => {
      const lines = paragraph.split("\n");
      const listStart = lines.findIndex((line) => /^\s*-\s+/.test(line));
      const hasList =
        listStart >= 0 && lines.slice(listStart).every((line) => /^\s*-\s+/.test(line));
      return (
        <div key={index} className="space-y-2">
          {(!hasList || listStart > 0) && (
            <p className="whitespace-pre-wrap">
              {hasList ? lines.slice(0, listStart).join("\n") : paragraph}
            </p>
          )}
          {hasList && (
            <ul className="list-disc space-y-1 pl-5">
              {lines.slice(listStart).map((line, lineIndex) => (
                <li key={lineIndex}>{line.replace(/^\s*-\s+/, "")}</li>
              ))}
            </ul>
          )}
        </div>
      );
    })}
  </div>
);

const FieldError = ({ message, id }: { message?: string; id?: string }) =>
  message ? (
    <p id={id} role="alert" className="text-destructive mt-2 text-sm">
      {message}
    </p>
  ) : null;

type SurveyPrompt = RouterOutputs["survey"]["getSurveys"]["data"][number];
type SubmitMutation = ReturnType<typeof useSurveys>["submit"];
