/** Model a redistribution across a common cohort of cycles, including restarts. */
export const modelStreak = (early: number, middle: number, late: number) => {
  if (
    ![early, middle, late].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e9,
    ) ||
    early < middle ||
    middle < late
  )
    return null;
  const current = middle * 5 + late * 30;
  const extra = (early - late) * 5;
  return {
    current,
    extra,
    proposed: current + extra,
    percent: current ? (extra * 100) / current : null,
  };
};
