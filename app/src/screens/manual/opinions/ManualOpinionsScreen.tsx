"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { BarChart3, Check, ChevronLeft, ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useStaffReviewCacheUpdate } from "@/hooks/useStaffReviewCacheUpdate";
import AvatarImage from "@/layout/Avatar";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { Surveys } from "@/screens/manual/opinions/Surveys";
import { canViewStaffReviews } from "@/utils/permissions";
import { humanizeConstant } from "@/utils/string";
import { useUserDataSelector } from "@/utils/UserContext";
import { type UserReviewSchema, userReviewSchema } from "@/validators/reports";

/** Collect anonymous surveys and staff feedback; owners can open the private review desk. */
export function ManualOpinionsScreen() {
  const { data: userData } = useUserDataSelector((profile) => ({
    userId: profile.userId,
    role: profile.role,
  }));
  const {
    data,
    isPending: isLoadingUsers,
    isError: usersError,
    refetch: retryUsers,
  } = api.profile.getPublicUsers.useQuery({ orderBy: "Staff", isAi: false, limit: 50 });
  const {
    data: userReviews,
    isPending: reviewsPending,
    isError: reviewsError,
    fetchStatus: reviewsFetchStatus,
    refetch: retryReviews,
  } = api.reports.getUserStaffReviews.useQuery(undefined, { enabled: !!userData });

  return (
    <>
      <ContentBox
        title="Opinions"
        subtitle="Help shape a better community"
        defaultBackHref="/manual"
        topRightContent={
          canViewStaffReviews(userData?.role) ? (
            <Link href="/manual/opinions/reviews">
              <Button size="sm">
                <BarChart3 className="mr-2 h-4 w-4" />
                Staff reviews
              </Button>
            </Link>
          ) : undefined
        }
      >
        Your experience matters. Share your thoughts on the game through anonymous
        surveys, or leave feedback for individual staff members below.
      </ContentBox>
      <Surveys />
      <ContentBox
        title="Review Staff"
        subtitle="Choose a rating, then add a comment if you like"
        initialBreak
      >
        <p className="text-muted-foreground mb-4 text-sm">
          Only the owner can read your original feedback. Staff may receive an
          anonymized summary. Share honest, constructive feedback; you can update your
          rating at any time.
        </p>
        {!userData && <p className="mb-3">Sign in to leave a review.</p>}
        {(usersError || (!!userData && reviewsError)) && (
          <div role="alert">
            <p>Staff reviews could not be loaded. Please try again.</p>
            <Button
              className="mt-2"
              onClick={() => {
                void retryUsers();
                void retryReviews();
              }}
            >
              Retry
            </Button>
          </div>
        )}
        {isLoadingUsers || (!!userData && reviewsPending) ? (
          <Loader explanation="Loading staff reviews" />
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5">
            {data?.data.map((user) => {
              const review = userReviews?.find((r) => r.targetUserId === user.userId);
              return (
                <StaffReviewCard
                  key={user.userId}
                  user={user}
                  positive={review?.positive}
                  review={review?.review}
                  isLoggedIn={!!userData}
                  canOpenReview={
                    userReviews !== undefined &&
                    !reviewsError &&
                    reviewsFetchStatus === "idle"
                  }
                />
              );
            })}
          </div>
        )}
      </ContentBox>
    </>
  );
}

const StaffReviewCard = ({
  user,
  positive,
  review,
  isLoggedIn,
  canOpenReview,
}: StaffReviewCardProps) => {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"rating" | "feedback">("rating");
  const [saveError, setSaveError] = useState<string>();
  const cache = useStaffReviewCacheUpdate();
  const form = useForm<UserReviewSchema>({
    resolver: zodResolver(userReviewSchema),
    defaultValues: { positive, review: review ?? "", staffUserId: user.userId },
  });
  const selected = useWatch({ control: form.control, name: "positive" });
  const mutation = api.reports.upsertStaffReview.useMutation({
    // Let offline submissions reach the recoverable error state instead of queuing.
    networkMode: "always",
    meta: { handlesTransportError: true },
    onMutate: () => {
      setSaveError(undefined);
      return cache.prepareReviewUpdate();
    },
    onSuccess: async (result, input, snapshot) => {
      if (!result.success) {
        setSaveError(result.message);
        return;
      }
      await cache.updateReview(input, snapshot);
      showMutationToast(result, { hideSuccess: true });
      setOpen(false);
    },
    onError: () =>
      setSaveError(
        "We could not confirm your review was saved. Your feedback is still here; please try again.",
      ),
  });
  const onOpenChange = (next: boolean) => {
    if (mutation.isPending || (next && !canOpenReview)) return;
    if (next) {
      form.reset({ positive, review: review ?? "", staffUserId: user.userId });
      setStep("rating");
      setSaveError(undefined);
    }
    setOpen(next);
  };
  const card = (
    <>
      <div className="relative mx-auto w-fit">
        <AvatarImage
          href={user.avatar}
          alt={user.username}
          hover_effect={isLoggedIn}
          size={100}
          className="m-0 size-28 max-w-full rounded-xl"
        />
        {positive !== undefined && (
          <span
            className="bg-card absolute -right-1 -bottom-1 rounded-full border p-1.5"
            role="img"
            aria-label={positive ? "Your rating: positive" : "Your rating: negative"}
          >
            {positive ? (
              <ThumbsUp className="h-4 w-4 text-green-700 dark:text-green-400" />
            ) : (
              <ThumbsDown className="h-4 w-4 text-red-700 dark:text-red-400" />
            )}
          </span>
        )}
      </div>
      <span className="mt-1 block truncate font-bold">{user.username}</span>
      <span className="block text-xs">
        Lvl. {user.level} {humanizeConstant(user.role)}
      </span>
      {isLoggedIn && (
        <span className="text-primary mt-1 block text-xs underline underline-offset-2">
          {positive === undefined ? "Leave a review" : "Edit your review"}
        </span>
      )}
    </>
  );
  return !isLoggedIn ? (
    <div className="min-w-0 text-center">{card}</div>
  ) : (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="focus-visible:outline-ring min-w-0 cursor-pointer rounded-md p-1 text-center focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label={`Review ${user.username}`}
          disabled={!canOpenReview}
        >
          {card}
        </button>
      </DialogTrigger>
      <DialogContent
        className="md:max-w-lg"
        closeDisabled={mutation.isPending}
        onInteractOutside={(event) => {
          if (mutation.isPending) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (mutation.isPending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Review {user.username}</DialogTitle>
          <DialogDescription>
            {step === "rating"
              ? "How has your experience with this staff member been?"
              : "Want to share more? A comment is optional."}
          </DialogDescription>
        </DialogHeader>
        <p className="text-muted-foreground flex gap-2 text-xs">
          <span className="sr-only">Step {step === "rating" ? 1 : 2} of 2: </span>
          <span className={cn(step === "rating" && "text-foreground font-semibold")}>
            1. Your rating
          </span>
          <span aria-hidden> / </span>
          <span className={cn(step === "feedback" && "text-foreground font-semibold")}>
            2. Optional feedback
          </span>
        </p>
        {step === "rating" ? (
          <div className="grid grid-cols-2 gap-3">
            {[true, false].map((value) => (
              <Button
                key={String(value)}
                variant="outline"
                className={cn(
                  "h-auto min-h-24 flex-col gap-2 py-5",
                  selected === value &&
                    "border-primary bg-primary/10 ring-primary ring-1",
                )}
                aria-pressed={selected === value}
                onClick={() => {
                  form.setValue("positive", value);
                  setStep("feedback");
                }}
              >
                {value ? (
                  <ThumbsUp className="h-7 w-7" />
                ) : (
                  <ThumbsDown className="h-7 w-7" />
                )}
                {value ? "Positive experience" : "Needs improvement"}
              </Button>
            ))}
          </div>
        ) : (
          <form
            onSubmit={form.handleSubmit((input) => {
              if (!mutation.isPending) mutation.mutate(input);
            })}
            className="space-y-4"
          >
            <div className="flex items-center justify-between gap-2 rounded-md border p-3">
              <span className="flex items-center gap-2 font-medium">
                {selected ? (
                  <ThumbsUp className="h-5 w-5" />
                ) : (
                  <ThumbsDown className="h-5 w-5" />
                )}
                {selected ? "Positive experience" : "Needs improvement"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={mutation.isPending}
                onClick={() => setStep("rating")}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Change
              </Button>
            </div>
            <fieldset disabled={mutation.isPending}>
              <label
                htmlFor={`review-${user.userId}`}
                className="mb-2 block text-sm font-medium"
              >
                Feedback (optional)
              </label>
              <Textarea
                id={`review-${user.userId}`}
                rows={6}
                maxLength={10000}
                placeholder="What went well, or what could be better?"
                {...form.register("review")}
                aria-invalid={!!form.formState.errors.review}
                aria-describedby={
                  form.formState.errors.review
                    ? `review-error-${user.userId}`
                    : undefined
                }
              />
              {form.formState.errors.review && (
                <p
                  id={`review-error-${user.userId}`}
                  role="alert"
                  className="text-destructive mt-1 text-sm"
                >
                  {form.formState.errors.review.message}
                </p>
              )}
            </fieldset>
            <p className="text-muted-foreground text-xs">
              Your original feedback is visible only to the owner.
            </p>
            {saveError && (
              <p role="alert" className="text-destructive">
                {saveError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                <Check className="mr-2 h-4 w-4" />
                {mutation.isPending ? "Saving…" : "Save review"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

type StaffReviewCardProps = {
  user: {
    userId: string;
    avatar: string | null;
    username: string;
    level: number;
    role: string;
  };
  positive?: boolean;
  review?: string;
  isLoggedIn: boolean;
  canOpenReview: boolean;
};
