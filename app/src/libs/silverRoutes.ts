/** Find the next silver day without changing the order of the cached calendar. */
export const nextSilver = (
  day: number,
  rewards: readonly { dayNumber: number; rewards: { reward_seichi_silver?: number } }[],
) =>
  rewards
    .filter((r) => r.dayNumber > day && (r.rewards.reward_seichi_silver ?? 0) > 0)
    .sort((a, b) => a.dayNumber - b.dayNumber)[0];
