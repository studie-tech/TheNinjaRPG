"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  ExternalLink,
  Info,
  Loader2,
  Trophy,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { getClaimedVotesPatch } from "@/deltas/profile";
import {
  ACTIVE_VOTING_SITES,
  MAX_LINK_PROMOTION_DESCRIPTION_LENGTH,
  MAX_LINK_PROMOTION_POINTS,
  RECRUIT_PRESTIGE_SHARE,
  RECRUIT_RANK_MILESTONES,
  RECRUITER_LEVEL_REWARD_FACTOR,
  REFERRAL_REPUTATION_SHARE,
  type RecruitMilestoneRank,
  SITE_URL,
  VOTE_REWARD_REPUTATION,
  VOTING_SITE_NAMES,
} from "@/drizzle/constants";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import AvatarImage from "@/layout/Avatar";
import ContentBox from "@/layout/ContentBox";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import NavTabs from "@/layout/NavTabs";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import { getPromotionLink, getPromotionUrlIssue } from "@/libs/linkPromotion";
import { useInfinitePagination } from "@/libs/pagination";
import { recruiterLevelReward, showUserRank } from "@/libs/profile";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { getVotingLink } from "@/libs/voting";
import { canReviewLinkPromotions } from "@/utils/permissions";
import type { ArrayElement } from "@/utils/typeutils";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import {
  type LinkPromotionInput,
  type LinkPromotionReviewInput,
  linkPromotionReviewSchema,
  linkPromotionSchema,
} from "@/validators/linkPromotion";

export function ProfileSharing() {
  // State
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({ userId: u.userId, votes: u.votes }));
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  const [recruitTab, setRecruitTab] = useState<string>("Link");

  // mutations
  const { mutate: claimVotes, isPending } = api.profile.claimVotes.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _input, revision) => {
      showMutationToast(data);
      if (data.success) {
        await updateUser(getClaimedVotesPatch, { revision, delta: data.userDelta });
      }
    },
  });

  // Queries
  const {
    data: users,
    fetchNextPage,
    hasNextPage,
  } = api.profile.getPublicUsers.useInfiniteQuery(
    {
      limit: 30,
      orderBy: "Strongest",
      recruiterId: userData?.userId,
    },
    {
      enabled: !!userData?.userId,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
      staleTime: 1000 * 60 * 5, // every 5min
    },
  );

  const { data: milestoneSummary } = api.profile.getRecruitMilestones.useQuery(
    undefined,
    {
      enabled: !!userData?.userId,
      staleTime: 1000 * 60 * 5,
    },
  );

  // Infinite pagination
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  // Loader
  if (!userData) return <Loader explanation="Loading profile page..." />;

  // Voting progress
  const totalVotes = ACTIVE_VOTING_SITES.length;
  const completedVotes = ACTIVE_VOTING_SITES.filter(
    (site) => userData?.votes?.[site],
  ).length;
  const progress = (completedVotes / totalVotes) * 100;
  const allVotesCompleted = completedVotes === totalVotes;
  // Gold ornaments and the pulse only invite a claim that can be made.
  const claimReady = allVotesCompleted && !userData?.votes?.claimed;

  // Process data
  const summaryByRecruit = new Map(
    (milestoneSummary ?? []).map((s) => [s.recruitUserId, s]),
  );
  const allUsers = (users?.pages.flatMap((page) => page.data) ?? []).map((user) => {
    const summary = summaryByRecruit.get(user.userId);
    return {
      ...user,
      eligibility: <RecruitEligibilityBadge eligibility={summary?.eligibility} />,
      milestones: <RecruitMilestoneChips milestones={summary?.milestones} />,
    };
  });
  type User = ArrayElement<typeof allUsers>;

  const recruitedColumns: ColumnDefinitionType<User, keyof User>[] = [
    { key: "avatar", header: "", type: "avatar", className: "hidden @lg:table-cell" },
    { key: "username", header: "Username", type: "string" },
    { key: "level", header: "Level", type: "string" },
    {
      key: "reputationPointsTotal",
      header: "Reputation Points",
      type: "string",
      className: "hidden @2xl:table-cell",
    },
    {
      key: "milestones",
      header: <MilestoneRulesHeader label="Milestones" />,
      type: "jsx",
    },
    {
      key: "eligibility",
      header: <MilestoneRulesHeader label="Eligibility" />,
      type: "jsx",
    },
  ];

  return (
    <>
      <ContentBox title="TNR Promotion" subtitle="Earn by helping us grow">
        <p className="mb-4 text-muted-foreground">
          Vote on every site below. Once all votes have registered, claim{" "}
          {VOTE_REWARD_REPUTATION} reputation point per day.
        </p>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {ACTIVE_VOTING_SITES.map((site) => {
              const hasVoted = userData?.votes?.[site];
              return (
                <Button
                  key={site}
                  variant={hasVoted ? "default" : "outline"}
                  className="flex h-12 items-center justify-between gap-2"
                  onClick={() => {
                    if (userData?.votes) {
                      window.open(getVotingLink(site, userData.votes), "_blank");
                    }
                  }}
                >
                  <span>{VOTING_SITE_NAMES[site]}</span>
                  {hasVoted ? (
                    <CheckCircle2 className="h-5 w-5 text-green-500" />
                  ) : (
                    <ExternalLink className="h-5 w-5" />
                  )}
                </Button>
              );
            })}
          </div>
          <p className="text-muted-foreground text-sm text-balance">
            Vote sites allow one vote per person every 12–24 hours, so votes for a
            second account from the same device may not count.
          </p>

          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span>Progress</span>
              <span>
                {completedVotes} / {totalVotes} votes
              </span>
            </div>
            <Progress value={progress} />
          </div>

          <Button
            className="flex h-12 w-full items-center justify-center gap-2"
            disabled={!claimReady || isPending}
            onClick={() => claimVotes()}
            decoration={claimReady ? "gold" : "none"}
            animation={claimReady && !isPending ? "pulse" : undefined}
          >
            {isPending ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>Claiming</span>
              </>
            ) : (
              <>
                {userData?.votes?.claimed ? (
                  <CheckCircle2 className="h-5 w-5 text-green-500" />
                ) : (
                  <Trophy className="h-5 w-5" />
                )}
                <span>Claim Reputation Point</span>
              </>
            )}
          </Button>
        </div>
      </ContentBox>
      <ContentBox
        title="Recruitment"
        subtitle="Recruit new members to your village"
        initialBreak
        topRightContent={
          <NavTabs
            id="recruitmentTabs"
            current={recruitTab}
            options={["Link", "Rewards"]}
            setValue={setRecruitTab}
          />
        }
      >
        {recruitTab === "Link" && <RecruitLinkTab />}
        {recruitTab === "Rewards" && <RecruitRewardsTab />}
      </ContentBox>

      <ContentBox
        title="Promotion Guide"
        subtitle="Submit public promotions for reputation points"
        initialBreak
      >
        <RecruitPromotionGuide />
      </ContentBox>

      {allUsers.length > 0 && (
        <ContentBox
          title="Recruits"
          subtitle="Members recruited by you"
          initialBreak={true}
          padding={false}
        >
          {/* Columns hide by the box's own width, which the game layout makes narrower
              than the viewport on desktop. */}
          <div className="@container">
            <Table
              data={allUsers}
              columns={recruitedColumns}
              linkPrefix="/username/"
              linkColumn={"username"}
              setLastElement={setLastElement}
            />
          </div>
        </ContentBox>
      )}
    </>
  );
}

// Subcomponents
const RecruitLinkTab: React.FC = () => {
  // State
  const { data: userData } = useRequiredUserDataSelector((u) => ({ userId: u.userId }));
  const recruitUrl = `${SITE_URL}/?ref=${userData?.userId ?? ""}`;
  const [genin, chunin, jonin, eliteJonin] = RECRUIT_RANK_MILESTONES;
  const [copied, setCopied] = useState<boolean>(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 3000);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  // Render
  return (
    <div>
      <button
        type="button"
        className="flex w-full cursor-copy flex-row items-center gap-3 rounded-lg border bg-card p-4 text-left text-card-foreground hover:bg-popover"
        aria-label={`Copy recruitment link ${recruitUrl}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(recruitUrl);
            setCopied(true);
          } catch (_error) {
            showMutationToast({
              success: false,
              message: "Could not copy to clipboard. Please copy the link manually.",
            });
          }
        }}
      >
        <p className="min-w-0 grow break-all">{recruitUrl}</p>
        {copied ? (
          <span className="flex shrink-0 items-center gap-1 text-green-700 text-sm dark:text-green-400">
            <Check className="h-6 w-6" aria-hidden="true" />
            Copied
          </span>
        ) : (
          <ClipboardCopy className="h-8 w-8 shrink-0" aria-hidden="true" />
        )}
      </button>
      <span role="status" className="sr-only">
        {copied ? "Recruitment link copied" : ""}
      </span>
      <p className="mt-3 text-muted-foreground">
        Share your link. Every new member who joins through it can earn you rewards.
      </p>
      <ul className="py-2">
        <li className="px-2 py-2">
          <strong>Money</strong>
          <br />
          Each time a recruited user levels up, you will receive money in your bank
          account according to the following formula:{" "}
          <code>{RECRUITER_LEVEL_REWARD_FACTOR} x level³</code>. i.e. if a person you
          recruited achieved level 50, you get{" "}
          {recruiterLevelReward(50).toLocaleString()} ryo.
        </li>
        <li className="px-2 py-2">
          <strong>Reputation Points</strong>
          <br />
          Every time a recruited user buys reputation points, you will also receive an
          amount of reputation points equal to {REFERRAL_REPUTATION_SHARE * 100}% of
          what they bought.
        </li>
        <li className="px-2 py-2">
          <strong>Village Prestige</strong>
          <br />
          Every time a recruited user earns village prestige from quests, you will
          receive {RECRUIT_PRESTIGE_SHARE * 100}% of the prestige they earn.
        </li>
        <li className="px-2 py-2">
          <strong>Rank Milestones</strong>
          <br />
          When a recruit reaches Genin you receive {genin.reputation} reputation point,
          Chunin {chunin.reputation}, Jonin {jonin.reputation}, Elite Jonin{" "}
          {eliteJonin.reputation}. {SHARED_IP_MILESTONE_RULE}
        </li>
      </ul>
    </div>
  );
};

const RecruitPromotionGuide: React.FC = () => {
  // State
  const { data: userData } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    role: u.role,
  }));

  // Form
  const linkForm = useForm<LinkPromotionInput>({
    resolver: zodResolver(
      linkPromotionSchema.superRefine((input, ctx) => {
        const message = getPromotionUrlIssue(input.url);
        if (message) ctx.addIssue({ code: "custom", path: ["url"], message });
      }),
    ),
    defaultValues: { url: "", description: "", isPublic: false },
  });

  // tRPC utility
  const utils = api.useUtils();

  // Mutations
  const submitPromotion = api.linkPromotion.submitLinkPromotion.useMutation({
    onSuccess: (data) => {
      showMutationToast(data);
      if (!data.success) linkForm.setError("url", { message: data.message });
      if (data.success) {
        linkForm.reset();
        void utils.linkPromotion.getLinkPromotions.invalidate();
      }
    },
  });
  // Queries
  const {
    data: promotions,
    fetchNextPage,
    hasNextPage,
  } = api.linkPromotion.getLinkPromotions.useInfiniteQuery(
    { limit: 30 },
    {
      enabled: !!userData?.userId,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
      staleTime: 1000 * 60 * 5,
    },
  );
  const rawPromotions = promotions?.pages.flatMap((page) => page.data) ?? [];
  const canReview = !!userData && canReviewLinkPromotions(userData.role);
  const allPromotions = rawPromotions.map((promotion) => {
    const issue = getPromotionUrlIssue(promotion.url);
    const status = promotion.reviewed
      ? promotion.points > 0
        ? "Reviewed"
        : "Rejected"
      : "Pending";
    return {
      ...promotion,
      details: (
        <div className="min-w-0 space-y-2">
          <PromotionLink url={promotion.url} />
          {canReview && (
            <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
              Submitted by {promotion.user.username || "Unknown"}
            </p>
          )}
          {promotion.description ? (
            <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">
              {promotion.description}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">No description provided.</p>
          )}
          {issue && (
            <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
              {issue}
            </p>
          )}
        </div>
      ),
      review: (
        <div className="flex flex-col items-start gap-2">
          <span className="text-xs font-semibold">{status}</span>
          {promotion.reviewed && (
            <span className="text-muted-foreground text-xs">
              {promotion.points} points
            </span>
          )}
          {!promotion.reviewed && canReview && (
            <ReviewPromotionAction
              promotionId={promotion.id}
              promotionUrl={promotion.url}
              promotionDescription={promotion.description}
            />
          )}
        </div>
      ),
    };
  });

  type Promotion = ArrayElement<typeof allPromotions>;
  const linkColumns: ColumnDefinitionType<Promotion, keyof Promotion>[] = [
    { key: "details", header: "Promotion", type: "jsx", className: "align-top" },
    { key: "review", header: "Review", type: "jsx", className: "w-28 align-top" },
  ];
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  // Render
  return (
    <div>
      <div>
        <p>
          Share your recruitment link in an original public post, review or video about
          TNR, then submit the direct link here for staff review. High-quality content
          on a respected gaming site can earn up to {MAX_LINK_PROMOTION_POINTS}{" "}
          reputation points. Rewards depend on the content and its impact; submitting a
          link does not guarantee points.
        </p>
        <p className="mt-2">
          During the beta, the best promotion also earns a random S-rank bloodline,
          judged using the criteria below.
        </p>
        <div className="bg-card space-y-1 rounded-lg p-4">
          <h3 className="font-semibold">Before you submit</h3>
          <ul className="list-disc space-y-1 pl-6">
            <li>
              Open the exact link in a private or incognito window while signed out. The
              promotion and your recruitment link must be visible without logging in,
              joining a group or paying.
            </li>
            <li>
              Submit the specific post or comment, not a homepage, profile, voting page,
              search result or your TNR recruitment link itself.
            </li>
            <li>
              Discord channel links, messages, invites and private groups cannot be
              reviewed as public promotions. Use a publicly readable post instead.
            </li>
            <li>
              Keep the post available until it has been reviewed. Deleted, removed or
              inaccessible content is not eligible. Submit each promotion only once.
            </li>
          </ul>
        </div>
        <div className="bg-card space-y-1 rounded-lg p-4">
          <h3 className="font-semibold">What staff review</h3>
          <ul className="list-disc space-y-1 pl-6">
            <li>Website reputation, visibility and relevance to gamers</li>
            <li>Originality, presentation and useful context about your experience</li>
            <li>Engagement and the activity and progression of recruited players</li>
          </ul>
        </div>
        <div className="bg-card space-y-1 rounded-lg p-4">
          <h3 className="font-semibold">Where to promote</h3>
          <p>
            Write a public blog review, make a gameplay video, or share your experience
            in a relevant gaming forum that permits promotion. Check the rules first;
            avoid spam and repeated posts.
          </p>
          <p className="font-semibold text-red-500">
            Always follow the rules wherever you promote TNR.
          </p>
        </div>
        <Form {...linkForm}>
          <form
            onSubmit={linkForm.handleSubmit((data) => submitPromotion.mutate(data))}
            className="mt-4 space-y-3"
          >
            <FormField
              control={linkForm.control}
              name="url"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Direct link to your public promotion</FormLabel>
                  <FormControl>
                    <Input
                      type="url"
                      placeholder="https://example.com/your-public-post"
                      disabled={submitPromotion.isPending}
                      {...field}
                      onChange={(event) => {
                        field.onChange(event);
                        linkForm.setValue("isPublic", false);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={linkForm.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>What did you do? (optional)</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={3}
                      maxLength={MAX_LINK_PROMOTION_DESCRIPTION_LENGTH}
                      placeholder="I wrote a review of TNR and included my recruitment link at the end."
                      disabled={submitPromotion.isPending}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    Describe what you shared, who it reaches, and where your recruitment
                    link appears.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={linkForm.control}
              name="isPublic"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-start gap-2">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={(checked) => field.onChange(checked === true)}
                        disabled={submitPromotion.isPending}
                        name={field.name}
                        onBlur={field.onBlur}
                        ref={field.ref}
                      />
                    </FormControl>
                    <FormLabel className="cursor-pointer leading-snug">
                      I checked this link while signed out. My promotion and recruitment
                      link are visible without an account, membership or payment.
                    </FormLabel>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" disabled={submitPromotion.isPending}>
              {submitPromotion.isPending ? "Submitting" : "Submit promotion"}
            </Button>
          </form>
        </Form>
        <p className="text-muted-foreground mt-3 text-sm">
          URL checks catch common submission issues; staff still verify public access
          and content before awarding points.
        </p>
        {allPromotions.length > 0 && (
          <div className="mt-4">
            <Table
              data={allPromotions}
              columns={linkColumns}
              tableClassName="table-fixed"
              setLastElement={setLastElement}
            />
          </div>
        )}
      </div>
    </div>
  );
};

const PromotionLink = ({ url }: { url: string }) => {
  const link = getPromotionLink(url);
  return link ? (
    <Link
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      title={url}
      aria-label={`Open promotion: ${url}`}
      className="text-link inline-flex max-w-full items-center gap-1 font-semibold hover:underline"
    >
      <span className="truncate">{link.label}</span>
      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    </Link>
  ) : (
    <span className="break-all">{url}</span>
  );
};

interface ReviewPromotionActionProps {
  promotionId: string;
  promotionUrl: string;
  promotionDescription: string;
}

const ReviewPromotionAction: React.FC<ReviewPromotionActionProps> = ({
  promotionId,
  promotionUrl,
  promotionDescription,
}) => {
  const utils = api.useUtils();
  const submissionFlight = useSingleFlight();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [reviewComplete, setReviewComplete] = useState(false);
  const reviewForm = useForm<LinkPromotionReviewInput>({
    resolver: zodResolver(linkPromotionReviewSchema),
    defaultValues: { id: promotionId, points: 0 },
    mode: "onChange",
  });
  const reviewPromotion = api.linkPromotion.reviewLinkPromotion.useMutation({
    onSuccess: (data) => {
      showMutationToast(data);
      if (data.success) {
        // The server has already committed the award. Settle this control before
        // refreshing so a failed refetch can never offer the mutation again.
        setReviewComplete(true);
        setDialogOpen(false);
        void utils.linkPromotion.getLinkPromotions.invalidate();
      }
    },
    onError: (error) => {
      showMutationToast({ success: false, message: error.message });
    },
  });

  const review = () => {
    // The claim spans validation, so both of handleSubmit's callbacks release it.
    if (!submissionFlight.claim()) return;
    void reviewForm.handleSubmit(
      async (values) => {
        try {
          await reviewPromotion.mutateAsync(values);
        } catch {
          // The mutation callback presents the error and the form stays open for retry.
        } finally {
          submissionFlight.release();
        }
      },
      () => submissionFlight.release(),
    )();
  };

  return (
    <>
      <Button
        type="button"
        disabled={reviewPromotion.isPending || reviewComplete}
        onClick={() => setDialogOpen(true)}
      >
        {reviewPromotion.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {reviewComplete
          ? "Reviewed"
          : reviewPromotion.isPending
            ? "Reviewing"
            : "Review"}
      </Button>
      <Modal
        id={`review-promotion-${promotionId}`}
        title="Review Link Promotion"
        isOpen={dialogOpen}
        setIsOpen={setDialogOpen}
        proceed_label="Award Points"
        proceed_loading_label="Awarding"
        isLoading={reviewPromotion.isPending}
        keepOpenOnAccept
        onAccept={review}
      >
        <Form {...reviewForm}>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              review();
            }}
          >
            <PromotionLink url={promotionUrl} />
            <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">
              {promotionDescription || "No description provided."}
            </p>
            <FormField
              control={reviewForm.control}
              name="points"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Points to award</FormLabel>
                  <FormControl>
                    <NumberInput
                      min={0}
                      max={MAX_LINK_PROMOTION_POINTS}
                      step={1}
                      inputMode="numeric"
                      disabled={reviewPromotion.isPending}
                      value={field.value}
                      onBlur={field.onBlur}
                      onValueChange={field.onChange}
                      name={field.name}
                      ref={field.ref}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </form>
        </Form>
      </Modal>
    </>
  );
};

const RecruitRewardsTab: React.FC = () => {
  // State
  const { data: userData } = useRequiredUserDataSelector((u) => ({ userId: u.userId }));

  // Query
  const {
    data: rewardsQuery,
    fetchNextPage,
    hasNextPage,
  } = api.profile.getRecruitmentRewards.useInfiniteQuery(
    { limit: 30 },
    {
      enabled: !!userData?.userId,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
      placeholderData: (previousData) => previousData,
      staleTime: 1000 * 60 * 5,
    },
  );
  const rewards = rewardsQuery?.pages?.flatMap((p) => p.data) ?? [];
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  // Table data
  const tableData = rewards.map((r) => ({
    ...r,
    recruited: (
      <div className="w-20 text-center">
        <AvatarImage
          href={r.recruitedUser?.avatar || ""}
          alt={r.recruitedUser?.username || ""}
          size={100}
        />
        <p>{r.recruitedUser?.username}</p>
      </div>
    ),
  }));

  // Table definitions
  type Reward = ArrayElement<typeof tableData>;
  const cols: ColumnDefinitionType<Reward, keyof Reward>[] = [
    { key: "type", header: "Type", type: "string" },
    { key: "amount", header: "Amount", type: "number" },
    { key: "createdAt", header: "Date", type: "date" },
    { key: "recruited", header: "Recruited", type: "jsx" },
  ];
  return (
    <div>
      {tableData.length === 0 && <p>No rewards yet.</p>}
      {tableData.length > 0 && (
        <Table data={tableData} columns={cols} setLastElement={setLastElement} />
      )}
    </div>
  );
};

type RecruitEligibility = RecruitSummary["eligibility"];
type RecruitMilestone = RecruitSummary["milestones"][number];

const RecruitEligibilityBadge: React.FC<{
  eligibility: RecruitEligibility | undefined;
}> = ({ eligibility }) => {
  // Reserve the badge's footprint while the summary loads so the row does not shift.
  if (!eligibility) return <span className="inline-block h-5 w-20" />;
  const isEligible = eligibility === "ELIGIBLE";
  const label = isEligible ? "Eligible" : "Ineligible";
  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          badgeVariants({ variant: isEligible ? "default" : "destructive" }),
          "cursor-pointer gap-1 whitespace-nowrap",
          isEligible && "bg-green-600 text-white hover:bg-green-700",
        )}
        aria-label={`${label}: show details`}
        onClick={(e) => e.stopPropagation()}
      >
        {label}
        <Info className="h-3 w-3" />
      </PopoverTrigger>
      <PopoverContent className="w-64 text-sm" onClick={(e) => e.stopPropagation()}>
        {ELIGIBILITY_EXPLANATION[eligibility]}
      </PopoverContent>
    </Popover>
  );
};

const RecruitMilestoneChips: React.FC<{
  milestones: RecruitMilestone[] | undefined;
}> = ({ milestones }) => {
  if (!milestones) return <span className="inline-block h-5 w-28" />;
  return (
    <Popover>
      <PopoverTrigger
        className="flex cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-md"
        aria-label="Show rank milestone details"
        onClick={(e) => e.stopPropagation()}
      >
        {milestones.map((m) => (
          <MilestoneChip key={m.rank} milestone={m} />
        ))}
      </PopoverTrigger>
      <PopoverContent className="w-72 text-sm" onClick={(e) => e.stopPropagation()}>
        <ul className="space-y-1">
          {milestones.map((m) => (
            <li key={m.rank} className="flex items-start gap-2">
              <MilestoneChip milestone={m} />
              <span>
                <strong>{showUserRank({ rank: m.rank })}</strong>:{" "}
                {describeMilestone(m)}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
};

const MilestoneChip: React.FC<{
  milestone: Pick<RecruitMilestone, "rank" | "reached" | "paid" | "status">;
}> = ({ milestone }) => {
  const state = milestoneState(milestone);
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-0.5 rounded border px-1 font-semibold text-[10px] leading-none",
        state === "paid" && "border-green-600 bg-green-600 text-white",
        state === "unpaid" &&
          "border-muted bg-muted text-muted-foreground line-through",
        state === "before" && "border-muted bg-muted text-muted-foreground",
        state === "pending" &&
          "border-muted-foreground/50 border-dashed text-muted-foreground",
      )}
    >
      {MILESTONE_SHORT_LABEL[milestone.rank]}
      {state === "paid" && <Check className="h-2.5 w-2.5" />}
      {state === "before" && <Clock className="h-2.5 w-2.5" />}
    </span>
  );
};

const MilestoneRulesHeader: React.FC<{ label: string }> = ({ label }) => (
  <span className="inline-flex items-center gap-1">
    {label}
    <Popover>
      <PopoverTrigger
        className="cursor-pointer rounded-full"
        aria-label="How rank milestone rewards work"
      >
        <Info className="h-3.5 w-3.5" />
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-2 text-sm normal-case">
        <p>
          When an eligible recruit first reaches a rank you receive:{" "}
          {RECRUIT_RANK_MILESTONES.map(
            (m) =>
              `${showUserRank({ rank: m.rank })} ${m.reputation} ${m.reputation === 1 ? "point" : "points"}`,
          ).join(", ")}
          . Each milestone is paid at most once per recruit.
        </p>
        <p>{SHARED_IP_MILESTONE_RULE}</p>
        <ul className="space-y-1">
          {MILESTONE_LEGEND.map(({ example, text }) => (
            <li key={text} className="flex items-center gap-2">
              <MilestoneChip milestone={example} />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  </span>
);

// Helpers
const milestoneState = (
  m: Pick<RecruitMilestone, "reached" | "paid" | "status">,
): "paid" | "unpaid" | "before" | "pending" => {
  if (m.paid) return "paid";
  if (m.status === "PRE_EXISTING") return "before";
  if (m.reached) return "unpaid";
  return "pending";
};

const describeMilestone = (m: RecruitMilestone) => {
  switch (milestoneState(m)) {
    case "paid":
      return `+${m.reputationAwarded} reputation ${m.reputationAwarded === 1 ? "point" : "points"} paid`;
    case "before":
      return "reached before rank milestones existed";
    case "unpaid":
      return m.status === "NO_RECRUITER"
        ? "reached, not paid"
        : "reached, not paid (not eligible)";
    case "pending":
      return `not reached yet (+${m.reputation})`;
  }
};

const SHARED_IP_MILESTONE_RULE =
  "Recruits who sign up from an IP address already used by another account still count as your recruits but are not eligible for rank milestone rewards.";

const MILESTONE_SHORT_LABEL: Record<RecruitMilestoneRank, string> = {
  GENIN: "G",
  CHUNIN: "C",
  JONIN: "J",
  "ELITE JONIN": "EJ",
};

const MILESTONE_LEGEND = [
  {
    example: { rank: "GENIN", reached: true, paid: true, status: "PAID" },
    text: "Paid",
  },
  {
    example: { rank: "GENIN", reached: true, paid: false, status: "PRE_EXISTING" },
    text: "Reached before rank milestones existed",
  },
  {
    example: { rank: "GENIN", reached: true, paid: false, status: "INELIGIBLE" },
    text: "Reached, not paid",
  },
  {
    example: { rank: "GENIN", reached: false, paid: false, status: null },
    text: "Not reached yet",
  },
] as const;

const ELIGIBILITY_EXPLANATION: Record<RecruitEligibility, string> = {
  ELIGIBLE: "Eligible for rank milestone rewards.",
  SHARED_IP:
    "Signed up from an IP address already used by another account. Still counts as your recruit, but rank milestones are not paid.",
  UNVERIFIED:
    "Eligibility could not be verified for this recruit. Still counts as your recruit, but rank milestones are not paid.",
};

type RecruitSummary = RouterOutputs["profile"]["getRecruitMilestones"][number];
