type Reward = {
  reward_bloodlines?: string[];
  reward_items?: { ids: string[]; number?: number; quantity?: number }[];
  reward_packages?: { name: string; rewards: Reward }[];
};
/** Retain choice and drop provenance separately from a scroll's success chance. */
export function routeRewards(
  reward: Reward,
  stage: string,
): { id: string; stage: string; kind: "line" | "item" }[] {
  return [
    ...(reward.reward_bloodlines ?? []).map((id) => ({
      id,
      stage,
      kind: "line" as const,
    })),
    ...(reward.reward_items ?? []).flatMap((item) =>
      (item.number ?? 100) > 0
        ? (item.ids ?? []).map((id) => ({
            id,
            stage: `${stage} · ${item.quantity ?? 1}× at ${item.number ?? 100}% drop`,
            kind: "item" as const,
          }))
        : [],
    ),
    ...(reward.reward_packages ?? []).flatMap((pack) =>
      routeRewards(pack.rewards, `${stage} · package ${pack.name}`),
    ),
  ];
}
