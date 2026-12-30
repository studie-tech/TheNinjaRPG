/**
 * Waits for the first read of a recovery and tells how the reads after it go on. Each read
 * that fails says so to the player, and one is enough: after a failure the others are only
 * marked as out of date and read when they are needed.
 * @param first - an invalidation with `throwOnError`
 */
export const refetchAfter = async (first: Promise<unknown>) => {
  const isReached = await first.then(
    () => true,
    () => false,
  );
  return {
    isReached,
    refetch: { refetchType: isReached ? "active" : "none" },
  } as const;
};
