"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { api, type RouterOutputs } from "@/app/_trpc/client";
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
import { useManageSurveys, useSurveys } from "@/hooks/useSurveys";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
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
      title="Anonymized Surveys"
      subtitle="Help shape the game"
      initialBreak
    >
      <div className="space-y-4">
        <p className="italic">
          Your response is anonymous. Only game owners can read your score and message;
          your username and account details are not shown to them. Please avoid
          including details that identify you.
        </p>
        <p>
          Each survey accepts one response per player. Any reputation point reward is
          granted when you submit, regardless of your score.
        </p>
        {isOwner && (
          <Button onClick={() => setIsCreating((value) => !value)}>
            {isCreating ? "Cancel creation" : "Create survey"}
          </Button>
        )}
        {isOwner && isCreating && (
          <CreateSurvey onCreated={() => setIsCreating(false)} />
        )}
        {!user && <p>Sign in to answer surveys.</p>}
        {user && surveys.isPending && <Loader explanation="Loading surveys" />}
        {user && surveys.error && (
          <div role="alert">
            <p>{surveys.error.message}</p>
            <Button variant="outline" onClick={() => void surveys.refetch()}>
              Retry
            </Button>
          </div>
        )}
        {user && !surveys.isPending && !surveys.error && prompts.length === 0 && (
          <p>There are no open surveys right now.</p>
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

const CreateSurvey = ({ onCreated }: { onCreated: () => void }) => {
  const { create } = useManageSurveys();
  const form = useForm<CreateSurveySchema>({
    resolver: zodResolver(createSurveySchema),
    defaultValues: { title: "", description: "", reputationReward: 0 },
  });
  const errors = form.formState.errors;
  return (
    <form
      className="space-y-3 rounded-md border p-3"
      onSubmit={form.handleSubmit((values) =>
        create.mutate(values, {
          onSuccess: (result) => {
            if (result.success) onCreated();
          },
        }),
      )}
    >
      <div>
        <Label htmlFor="survey-title">Survey title</Label>
        <Input id="survey-title" maxLength={255} {...form.register("title")} />
        <FieldError message={errors.title?.message} />
      </div>
      <div>
        <Label htmlFor="survey-prompt">Question / description</Label>
        <Textarea
          id="survey-prompt"
          rows={4}
          maxLength={SURVEY_DESCRIPTION_MAX_LENGTH}
          {...form.register("description")}
        />
        <FieldError message={errors.description?.message} />
      </div>
      <div>
        <Label htmlFor="survey-reward">Reputation point reward</Label>
        <NumberInput
          id="survey-reward"
          min={0}
          max={SURVEY_MAX_REPUTATION_REWARD}
          step={1}
          {...form.register("reputationReward", { valueAsNumber: true })}
        />
        <p className="text-muted-foreground text-sm">
          Set to 0 for no reward. The question and reward are fixed once created.
        </p>
        <FieldError message={errors.reputationReward?.message} />
      </div>
      <FieldError
        message={
          create.error?.message ??
          (create.data?.success === false ? create.data.message : undefined)
        }
      />
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? "Creating survey…" : "Create survey"}
      </Button>
    </form>
  );
};

type SurveyPrompt = RouterOutputs["survey"]["getSurveys"]["data"][number];
type SubmitMutation = ReturnType<typeof useSurveys>["submit"];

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
    <article className="space-y-3 rounded-md border p-3">
      <h3 className="text-lg font-bold break-words">
        {prompt.title}
        {!prompt.isActive && " (closed)"}
      </h3>
      <p className="break-words whitespace-pre-wrap">{prompt.description}</p>
      <p className="font-semibold">
        Reward: {prompt.reputationReward} reputation points
      </p>
      {prompt.answered ? (
        <p role="status">Thank you — your anonymous response has been submitted.</p>
      ) : (
        prompt.isActive && <SurveyAnswer prompt={prompt} submit={submit} />
      )}
      {isOwner && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={setActive.isPending}
            onClick={() =>
              setActive.mutate({ id: prompt.id, isActive: !prompt.isActive })
            }
          >
            {prompt.isActive ? "Close survey" : "Reopen survey"}
          </Button>
          <Button variant="outline" onClick={() => setShowResponses((value) => !value)}>
            {showResponses ? "Hide responses" : "Read anonymous responses"}
          </Button>
        </div>
      )}
      <FieldError
        message={
          setActive.error?.message ??
          (setActive.data?.success === false ? setActive.data.message : undefined)
        }
      />
      {isOwner && showResponses && <SurveyResponses surveyId={prompt.id} />}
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
  const score = useWatch({ control: form.control, name: "score" });
  const isSubmitting = submit.isPending;
  const isThisSubmission = submit.variables?.surveyId === prompt.id;
  return (
    <form
      className="space-y-3"
      onSubmit={form.handleSubmit((values) => submit.mutate(values))}
    >
      <fieldset disabled={isSubmitting} className="space-y-2">
        <legend className="font-semibold">
          Your score ({SURVEY_SCORE_MIN} = lowest, {SURVEY_SCORE_MAX} = highest)
        </legend>
        <div className="flex flex-wrap gap-2">
          {Array.from(
            { length: SURVEY_SCORE_MAX - SURVEY_SCORE_MIN + 1 },
            (_, index) => index + SURVEY_SCORE_MIN,
          ).map((value) => (
            <Button
              key={value}
              type="button"
              variant={score === value ? "default" : "outline"}
              aria-label={`Score ${value} of ${SURVEY_SCORE_MAX}`}
              aria-pressed={score === value}
              onClick={() => form.setValue("score", value, { shouldValidate: true })}
            >
              {value}
            </Button>
          ))}
        </div>
        <FieldError message={form.formState.errors.score?.message} />
        <Label htmlFor={`survey-answer-${prompt.id}`}>Describe your opinion</Label>
        <Textarea
          id={`survey-answer-${prompt.id}`}
          rows={4}
          maxLength={SURVEY_DESCRIPTION_MAX_LENGTH}
          {...form.register("description")}
        />
        <FieldError message={form.formState.errors.description?.message} />
      </fieldset>
      {isThisSubmission && (
        <FieldError
          message={
            submit.error?.message ??
            (submit.data?.success === false ? submit.data.message : undefined)
          }
        />
      )}
      <Button type="submit" disabled={isSubmitting}>
        {isThisSubmission && isSubmitting ? "Submitting…" : "Submit anonymous response"}
      </Button>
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
      <div role="alert">
        <p>{query.error.message}</p>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Retry responses
        </Button>
      </div>
    );
  return (
    <section className="space-y-3" aria-label="Anonymous survey responses">
      <p className="font-semibold">
        {summary?.count ?? 0} response{summary?.count === 1 ? "" : "s"}
        {summary?.average != null &&
          ` · Average score: ${summary.average.toFixed(2)} / ${SURVEY_SCORE_MAX}`}
      </p>
      {query.data?.pages
        .flatMap((page) => page.data)
        .map((response) => (
          <div key={response.id} className="rounded-md border p-3">
            <p className="font-semibold">
              Score: {response.score} / {SURVEY_SCORE_MAX}
            </p>
            <p className="break-words whitespace-pre-wrap">{response.description}</p>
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

const FieldError = ({ message }: { message?: string }) =>
  message ? (
    <p role="alert" className="text-destructive text-sm">
      {message}
    </p>
  ) : null;
