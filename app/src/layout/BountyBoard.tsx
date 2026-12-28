"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, Plus, Trophy, Users, X } from "lucide-react";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { NumberInput } from "@/components/ui/number-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BOUNTY_MAX_HUNTERS,
  BOUNTY_STATUSES,
  type BountyStatus,
  IMG_BUILDING_MISSIONHALL,
} from "@/drizzle/constants";
import { useBountyBoardCacheUpdate } from "@/hooks/useBountyBoardCacheUpdate";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { FormErrorSummary } from "@/layout/FormErrorSummary";
import Image from "@/layout/Image";
import Loader from "@/layout/Loader";
import type { ColumnDefinitionType } from "@/layout/Table";
import Table from "@/layout/Table";
import UserSearchSelect from "@/layout/UserSearchSelect";
import { useInfinitePagination } from "@/libs/pagination";
import { showUserRank } from "@/libs/profile";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import {
  canSeeHiddenBountyInfo,
  canViewBounty,
  getContentRole,
} from "@/utils/permissions";
import { useUserPicker } from "@/utils/search";
import { capitalizeFirstLetter } from "@/utils/string";
import { useRequiredUserInfo } from "@/utils/UserContext";
import { createBountySchema } from "@/validators/bounty";

type CreateBountyFormData = z.infer<typeof createBountySchema>;

interface BountyBoardProps {
  userData: NonNullable<UserWithRelations>;
}

export default function BountyBoard({ userData }: BountyBoardProps) {
  const actionFeedback = useMutationFeedback();
  const { updateUser, prepareUserUpdate } = useRequiredUserInfo();
  const [bountyStatus, setBountyStatus] = useState<BountyStatus | "all">("OPEN");
  const isStaff = canSeeHiddenBountyInfo(getContentRole(userData));
  // A status picked before the staff filter was hidden must not keep narrowing the board.
  const boardFilter = { limit: 20, status: isStaff ? bountyStatus : ("OPEN" as const) };
  const { prepareBoardUpdate, updateBoard } = useBountyBoardCacheUpdate(boardFilter);
  /** Capture the profile and the shown board filter before sending an action. */
  const prepareUpdates = () => ({
    user: prepareUserUpdate(),
    board: prepareBoardUpdate(),
  });
  const [addingMoneyTo, setAddingMoneyTo] = useState<string | null>(null);
  const [addMoneyAmount, setAddMoneyAmount] = useState<number>(0);
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);

  const form = useForm<
    z.input<typeof createBountySchema>,
    unknown,
    z.output<typeof createBountySchema>
  >({
    resolver: zodResolver(createBountySchema),
    defaultValues: {
      targetUserId: "",
      amountRyo: 0,
    },
  });

  const { methods: userSearchForm, users: selectedUsers } = useUserPicker();

  useEffect(() => {
    if (selectedUsers?.[0]) {
      form.setValue("targetUserId", selectedUsers[0].userId);
    } else {
      form.setValue("targetUserId", "");
    }
  }, [selectedUsers, form]);

  // Query
  const { data, isLoading, isFetching, hasNextPage, fetchNextPage } =
    api.bounty.board.useInfiniteQuery(boardFilter, {
      getNextPageParam: (lastPage) => lastPage.nextCursor,
    });

  // The OPEN pages may still contain staff rows while a view change refreshes them.
  const allBounties =
    data?.pages.flatMap((page) =>
      page.data.filter((b) =>
        canViewBounty(userData, b.targetUser?.villageId, b.isCreator),
      ),
    ) ?? [];

  // Use infinite pagination hook
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  const closeAddMoney = () => {
    setAddingMoneyTo(null);
    setAddMoneyAmount(0);
  };

  if (
    addingMoneyTo &&
    !allBounties.some((b) => b.id === addingMoneyTo && b.status === "OPEN")
  ) {
    closeAddMoney();
  }

  // Mutations
  // Confirmed actions patch the shown board pages and the balance they changed; a rejected
  // action reads the shown filter again, since its rows were stale.
  const { mutate: createBounty, isPending: isCreating } = api.bounty.create.useMutation(
    {
      onMutate: prepareUpdates,
      onSuccess: async (resp, _variables, context) => {
        showMutationToast(resp, { hideSuccess: true });
        if (resp.success) {
          form.reset();
          userSearchForm.reset();
          await Promise.all([
            updateUser(resp, { revision: context.user }),
            updateBoard(resp, context.board),
          ]);
        }
      },
    },
  );

  const { mutate: signup, isPending: isSigningup } = api.bounty.signup.useMutation({
    onMutate: prepareUpdates,
    onSuccess: async (d, _variables, context) => {
      showMutationToast(d, { hideSuccess: true });
      await updateBoard(d, context.board);
    },
  });

  const { mutate: collectBounty, isPending: isCollecting } =
    api.bounty.collect.useMutation({
      onMutate: prepareUpdates,
      onSuccess: async (d, _variables, context) => {
        showMutationToast(d);
        await Promise.all([
          d.success && updateUser(d, { revision: context.user }),
          updateBoard(d, context.board),
        ]);
      },
    });

  const { mutate: retractBounty, isPending: isRetracting } =
    api.bounty.retract.useMutation({
      onMutate: prepareUpdates,
      onSuccess: async (d, _variables, context) => {
        showMutationToast(d, { hideSuccess: true });
        await Promise.all([
          d.success && updateUser(d, { revision: context.user }),
          updateBoard(d, context.board),
        ]);
      },
    });

  const { mutate: stopTracking, isPending: isStoppingTracking } =
    api.bounty.stopTracking.useMutation({
      onMutate: prepareUpdates,
      onSuccess: async (d, _variables, context) => {
        showMutationToast(d, { hideSuccess: true });
        await updateBoard(d, context.board);
      },
    });

  const { mutate: addMoney, isPending: isAddingMoney } =
    api.bounty.addMoney.useMutation({
      onMutate: prepareUpdates,
      onSuccess: async (data, _variables, context) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) closeAddMoney();
        await Promise.all([
          data.success && updateUser(data, { revision: context.user }),
          updateBoard(data, context.board),
        ]);
      },
    });

  const { mutate: removeAllTrackers, isPending: isRemovingTrackers } =
    api.bounty.removeAllTrackers.useMutation({
      onMutate: prepareUpdates,
      onSuccess: async (data, _variables, context) => {
        actionFeedback.report(data);
        await updateBoard(data, context.board);
      },
    });

  const onSubmit = (data: CreateBountyFormData) => {
    if (selectedUsers.length === 0) {
      form.setError(
        "targetUserId",
        { message: "Please select a target user" },
        { shouldFocus: true },
      );
      return;
    }
    createBounty(data);
  };

  // Guard
  if (isLoading) return <Loader explanation="Loading bounty board" />;

  // Table
  const columns: ColumnDefinitionType<any, any>[] = [
    {
      key: "avatar",
      header: "",
      type: "avatar",
    },
    {
      key: "targetInfo",
      header: "Target",
      type: "jsx",
    },
    {
      key: "amountRyo",
      header: "Ryo",
      type: "jsx",
    },
    {
      key: "hunters",
      header: "Hunters",
      type: "jsx",
    },
    ...(isStaff && allBounties.some((b) => b.creatorUser)
      ? [
          {
            key: "creatorInfo",
            header: "Creator",
            type: "jsx" as const,
          },
        ]
      : []),
    ...(isStaff && allBounties.some((b) => b.huntingUsers)
      ? [
          {
            key: "huntingInfo",
            header: "Hunting",
            type: "jsx" as const,
          },
        ]
      : []),
  ];

  return (
    <div>
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      <Image
        alt="welcome"
        src={IMG_BUILDING_MISSIONHALL}
        width={512}
        height={195}
        className="w-full"
        priority={true}
      />
      <p className="px-3 pt-2 text-center font-bold">
        Bounties are a way to earn Ryo by killing other players, or put targets on
        players you want taken down a notch.
      </p>

      <div className="p-3">
        <Form {...form}>
          <FormErrorSummary form={form} />
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 items-end gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <FormLabel>Target User</FormLabel>
                <UserSearchSelect
                  useFormMethods={userSearchForm}
                  label="Search for target user"
                  showYourself={false}
                  showAi={false}
                  inline={true}
                  maxUsers={1}
                />
              </div>
              <FormField
                control={form.control}
                name="amountRyo"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ryo Amount</FormLabel>
                    <FormControl>
                      <NumberInput
                        placeholder="Enter ryo amount"
                        {...field}
                        value={field.value as number}
                        onValueChange={field.onChange}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <Button
              type="submit"
              disabled={
                isCreating || !form.formState.isValid || selectedUsers.length === 0
              }
              className="w-full"
            >
              {isCreating ? "Creating..." : "Create Bounty"}
            </Button>
          </form>
        </Form>
      </div>

      {isStaff && (
        <div className="flex items-center justify-end gap-2 p-2">
          <Select
            value={bountyStatus}
            onValueChange={(value) => setBountyStatus(value as typeof bountyStatus)}
          >
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BOUNTY_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {capitalizeFirstLetter(status)}
                </SelectItem>
              ))}
              <SelectItem value="all">All</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      <Table
        data={allBounties.map((b) => ({
          ...b,
          avatar: b.targetUser?.avatar,
          targetInfo: b.targetUser ? (
            <div>
              <p className="font-bold">{b.targetUser.username}</p>
              <p>
                Lvl. {b.targetUser.level}{" "}
                {showUserRank({
                  rank: b.targetUser.rank,
                  isElder: b.targetUser.isElder,
                  isOutlaw: b.targetUser.isOutlaw,
                })}
              </p>
            </div>
          ) : (
            <div>
              <p className="font-bold text-gray-500">Unknown User</p>
            </div>
          ),
          amountRyo: (
            <div className="flex items-center gap-2">
              <span>{b.amountRyo.toLocaleString()}</span>
              {b.status === "OPEN" && (
                <Dialog
                  open={addingMoneyTo === b.id}
                  onOpenChange={(open) => {
                    if (!open) closeAddMoney();
                  }}
                >
                  <DialogTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAddingMoneyTo(b.id)}
                      disabled={isAddingMoney}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Add Money to Bounty</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4">
                      <div>
                        <label
                          htmlFor="amount"
                          className="mb-2 block font-medium text-sm"
                        >
                          Amount (Ryo)
                        </label>
                        <NumberInput
                          id="amount"
                          placeholder="Enter amount"
                          value={addMoneyAmount}
                          onValueChange={setAddMoneyAmount}
                          min="1"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={closeAddMoney}>
                          Cancel
                        </Button>
                        <Button
                          onClick={() =>
                            addMoney({ bountyId: b.id, amountRyo: addMoneyAmount })
                          }
                          disabled={
                            isAddingMoney ||
                            !Number.isInteger(addMoneyAmount) ||
                            addMoneyAmount <= 0
                          }
                        >
                          Add Money
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
            </div>
          ),
          hunters: `${b.huntersCount} / ${BOUNTY_MAX_HUNTERS}`,
          creatorInfo: b.creatorUser ? (
            <div>
              <p className="font-bold">{b.creatorUser.username}</p>
              <p>
                Lvl. {b.creatorUser.level}{" "}
                {showUserRank({
                  rank: b.creatorUser.rank,
                  isElder: b.creatorUser.isElder,
                  isOutlaw: b.creatorUser.isOutlaw,
                })}
              </p>
            </div>
          ) : undefined,
          huntingInfo: b.huntingUsers ? (
            <div className="space-y-1">
              {b.huntingUsers?.map((hunter) => (
                <div key={hunter?.username} className="text-sm">
                  <p className="font-medium">{hunter?.username ?? "Unknown User"}</p>
                  <p className="text-gray-600 text-xs">
                    Lvl. {hunter?.level ?? "Unknown"}{" "}
                    {showUserRank({
                      rank: hunter?.rank ?? "NONE",
                      isElder: hunter?.isElder,
                      isOutlaw: hunter?.isOutlaw ?? false,
                    })}
                  </p>
                </div>
              ))}
              {b.huntingUsers.length === 0 && (
                <p className="text-gray-500 text-sm">No hunters yet</p>
              )}
            </div>
          ) : undefined,
          actionButton: (() => {
            // Create an array to hold multiple buttons
            const buttons: ReactElement[] = [];

            // Staff can remove all trackers from open and claimed bounties
            if (
              isStaff &&
              (b.status === "OPEN" || b.status === "CLAIMED") &&
              b.huntersCount > 0
            ) {
              buttons.push(
                <Button
                  key="removeAll"
                  size="sm"
                  variant="destructive"
                  onClick={() => removeAllTrackers({ bountyId: b.id })}
                  disabled={isRemovingTrackers}
                >
                  <Users className="mr-2 h-4 w-4" />
                  Remove All Trackers ({b.huntersCount})
                </Button>,
              );
            }
            // User can retract if they created the bounty and it's still open
            if (b.isCreator && b.status === "OPEN") {
              buttons.push(
                <Button
                  key="retract"
                  size="sm"
                  variant="destructive"
                  onClick={() => retractBounty({ bountyId: b.id })}
                  disabled={isRetracting}
                >
                  <X className="mr-2 h-4 w-4" />
                  Retract
                </Button>,
              );
            }
            // User can collect if they're tracking and bounty is claimed but not yet collected
            if (b.youSignedUp && b.status === "CLAIMED" && !b.collectedAt) {
              buttons.push(
                <Button
                  key="collect"
                  size="sm"
                  onClick={() => collectBounty({ bountyId: b.id })}
                  disabled={isCollecting}
                >
                  <Trophy className="mr-2 h-4 w-4" />
                  Collect
                </Button>,
              );
            }
            // User can track if not signed up, not the creator, and bounty is open with space
            if (
              !b.youSignedUp &&
              b.huntersCount < BOUNTY_MAX_HUNTERS &&
              b.status === "OPEN" &&
              !b.isCreator
            ) {
              buttons.push(
                <Button
                  key="track"
                  size="sm"
                  onClick={() => signup({ bountyId: b.id })}
                  disabled={isSigningup}
                >
                  <Eye className="mr-2 h-4 w-4" />
                  Track
                </Button>,
              );
            }
            // User is tracking an open bounty
            if (b.youSignedUp && b.status === "OPEN") {
              buttons.push(
                <Button
                  key="stopTracking"
                  size="sm"
                  variant="outline"
                  onClick={() => stopTracking({ bountyId: b.id })}
                  disabled={isStoppingTracking}
                >
                  <Eye className="mr-2 h-4 w-4" />
                  Stop Tracking
                </Button>,
              );
            }

            if (b.status === "CLAIMED" && b.collectedAt) {
              return (
                <Badge className="p-2" variant="outline">
                  <Trophy className="mr-2 h-4 w-4" />
                  Collected by{" "}
                  {b.claimedByUserId === userData?.userId
                    ? "You"
                    : (b.claimedByUser?.username ?? "Unknown")}
                </Badge>
              );
            }

            // Return multiple buttons if we have them, otherwise null
            if (buttons.length > 0) {
              return <div className="flex flex-col gap-2">{buttons}</div>;
            }

            // Bounty is full or closed
            return null;
          })(),
        }))}
        columns={[
          ...columns,
          {
            key: "actionButton",
            header: "Action",
            type: "jsx",
          },
        ]}
        setLastElement={setLastElement}
      />

      {/* Show loading indicator when fetching more data */}
      {isFetching && (
        <div className="flex justify-center p-4">
          <Loader explanation="Loading more bounties" />
        </div>
      )}
    </div>
  );
}
