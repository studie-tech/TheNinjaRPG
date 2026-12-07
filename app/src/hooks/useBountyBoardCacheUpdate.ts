import { hashKey, type InfiniteData } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import { applyBountyBoardChange, type BountyBoardChange } from "@/deltas/bounty";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";

type BoardInput = RouterInputs["bounty"]["board"];
type BoardFilter = Omit<BoardInput, "cursor">;

/**
 * Reconcile the bounty board filter an action was taken from with its confirmed bounty
 * change. Other filters refresh when they are shown again; a response without a change,
 * such as a new bounty, reads the shown filter again.
 */
export const useBountyBoardCacheUpdate = (filter: BoardFilter) => {
  const utils = api.useUtils();
  const board = useQueryCacheUpdate<
    InfiniteData<RouterOutputs["bounty"]["board"], BoardInput["cursor"]>
  >(getQueryKey(api.bounty.board, filter, "infinite"));
  /** Capture the shown filter and its revision before sending the action. */
  const prepareBoardUpdate = () => ({ board: board.prepareUpdate(), filter });
  const updateBoard = async (
    result: { bountyChange?: BountyBoardChange },
    snapshot: ReturnType<typeof prepareBoardUpdate>,
  ) => {
    const change = result.bountyChange;
    const patchedKey = hashKey(snapshot.board.key);
    await Promise.all([
      board.updateCache(
        change
          ? (current) => applyBountyBoardChange(current, change, snapshot.filter.status)
          : undefined,
        snapshot.board,
      ),
      utils.bounty.board.invalidate(undefined, {
        predicate: (query) => hashKey(query.queryKey) !== patchedKey,
      }),
    ]);
  };
  return { prepareBoardUpdate, updateBoard };
};
