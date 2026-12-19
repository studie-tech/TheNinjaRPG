/** Wake an idle scene once after a failed download. The next frame still checks
 * camera visibility and actor identity before starting any work. */
export const scheduleActorRetry = (invalidate: () => void) => {
  const delay = 30_000;
  const retry = {
    at: performance.now() + delay,
    cancel: () => clearTimeout(timer),
  };
  const timer = setTimeout(() => {
    // The animation frame timestamp can trail the timer clock by one frame.
    retry.at = 0;
    invalidate();
  }, delay);
  return retry;
};
