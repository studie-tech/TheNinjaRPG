import type { InfiniteData } from "@tanstack/react-query";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import type { BountyStatus } from "@/drizzle/constants";

/** Debit the confirmed bounty or contribution amount from the caller's pocket. */
export const getBountyDebitUserUpdate = ({ amountRyo }: { amountRyo: number }) => ({
  userDelta: { money: -amountRyo },
});

/** Credit the confirmed payout of a collected bounty to its hunter's pocket. */
export const getCollectBountyUserUpdate = ({ amountRyo }: { amountRyo: number }) => ({
  userDelta: { money: amountRyo },
});

/**
 * Credit the creator's refunded contributions after a retraction. The delta is withheld,
 * so the profile is read again, when another pass refunded one of them in between.
 */
export const getRetractBountyUserUpdate = ({
  userId,
  contributions,
  refunded,
}: {
  userId: string;
  contributions: { id: string; contributorUserId: string }[];
  refunded: { id: string; amountRyo: number }[];
}) => {
  const own = contributions.filter((entry) => entry.contributorUserId === userId);
  const paid = refunded.filter((entry) => own.some(({ id }) => id === entry.id));
  return {
    userDelta:
      paid.length === own.length
        ? { money: paid.reduce((sum, entry) => sum + entry.amountRyo, 0) }
        : undefined,
  };
};

/** Mark the caller as hunting the bounty they signed up for. */
export const getSignupBountyBoardChange = ({
  bountyId,
}: {
  bountyId: string;
}): BountyChangeUpdate => ({
  bountyChange: { id: bountyId, hunters: 1, youSignedUp: true },
});

/** Remove the caller from the hunters of the bounty they stopped tracking. */
export const getStopTrackingBountyBoardChange = ({
  bountyId,
}: {
  bountyId: string;
}): BountyChangeUpdate => ({
  bountyChange: { id: bountyId, hunters: -1, youSignedUp: false },
});

/** Close a collected bounty's hunt: the payout time is set and every signup is removed. */
export const getCollectBountyBoardChange = ({
  bountyId,
  collectedAt,
}: {
  bountyId: string;
  collectedAt: Date;
}): BountyChangeUpdate => ({
  bountyChange: {
    id: bountyId,
    hunters: null,
    youSignedUp: false,
    collectedAt,
  },
});

/** Raise an open bounty by the confirmed contribution. */
export const getAddMoneyBountyBoardChange = ({
  bountyId,
  amountRyo,
}: {
  bountyId: string;
  amountRyo: number;
}): BountyChangeUpdate => ({
  bountyChange: { id: bountyId, addedRyo: amountRyo },
});

/** Cancel a retracted bounty and release every hunter. */
export const getRetractBountyBoardChange = ({
  bountyId,
}: {
  bountyId: string;
}): BountyChangeUpdate => ({
  bountyChange: {
    id: bountyId,
    hunters: null,
    youSignedUp: false,
    status: "CANCELLED",
  },
});

/** Release every hunter of a bounty after staff removed its trackers. */
export const getRemoveAllTrackersBountyBoardChange = ({
  bountyId,
}: {
  bountyId: string;
}): BountyChangeUpdate => ({
  bountyChange: { id: bountyId, hunters: null, youSignedUp: false },
});

/**
 * Apply a confirmed bounty change to the loaded pages of one board filter. Withhold a
 * membership change so reconciliation refreshes the offset-based pages without skipping
 * unseen rows. Individual hunter changes also refresh staff identities, which the change
 * does not include; a change outside the loaded pages leaves them as they are.
 */
export const applyBountyBoardChange = (
  current: BountyBoardPages,
  change: BountyBoardChange,
  filter: BountyBoardInput["status"],
): BountyBoardPages | undefined => {
  const matches = (row: { status: BountyStatus; collectedAt: Date | null }) =>
    (filter ?? "OPEN") === "OPEN"
      ? row.status === "OPEN" || (row.status === "CLAIMED" && !row.collectedAt)
      : filter === "all" || row.status === filter;
  if (
    current.pages.some((page) =>
      page.data.some(
        (row) =>
          row.id === change.id &&
          ((change.hunters != null && row.huntingUsers !== undefined) ||
            matches(row) !==
              matches({
                status: change.status ?? row.status,
                collectedAt: change.collectedAt ?? row.collectedAt,
              })),
      ),
    )
  )
    return undefined;
  return {
    ...current,
    pages: current.pages.map((page) => ({
      ...page,
      data: page.data.map((row) => {
        if (row.id !== change.id) return row;
        const status = change.status ?? row.status;
        const clearsHunters = change.hunters === null;
        return {
          ...row,
          status,
          amountRyo: row.amountRyo + (change.addedRyo ?? 0),
          collectedAt: change.collectedAt ?? row.collectedAt,
          youSignedUp: change.youSignedUp ?? row.youSignedUp,
          huntersCount: clearsHunters
            ? 0
            : Math.max(0, row.huntersCount + (change.hunters ?? 0)),
          huntingUsers: clearsHunters && row.huntingUsers ? [] : row.huntingUsers,
        };
      }),
    })),
  };
};

type BountyBoardInput = RouterInputs["bounty"]["board"];
type BountyBoardPages = InfiniteData<
  RouterOutputs["bounty"]["board"],
  BountyBoardInput["cursor"]
>;
/**
 * A confirmed change to one bounty on the board: `hunters` adds or removes the caller as a
 * hunter, or with null releases every hunter.
 */
export type BountyBoardChange = {
  id: string;
  hunters?: 1 | -1 | null;
  youSignedUp?: boolean;
  addedRyo?: number;
  status?: BountyStatus;
  collectedAt?: Date;
};
type BountyChangeUpdate = { bountyChange: BountyBoardChange };
