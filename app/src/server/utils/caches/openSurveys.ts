import { selectOpenSurveys } from "@/queries/survey";
import type { DrizzleClient } from "@/server/db";
import { createRuntimeCache } from "@/server/utils/caches/runtimeCache";

// Profile reads need this tiny ID listing frequently; owner writes invalidate it rarely.
// A minute of local memory avoids a billed Runtime Cache read on every profile request.
const openSurveys = createRuntimeCache({
  name: "open-surveys",
  ttlSeconds: 600,
  memorySeconds: 60,
  cloneReads: false,
  load: selectOpenSurveys,
});

/** Gate per-player notification queries while no survey is open. */
export const hasOpenSurvey = async (client: Pick<DrizzleClient, "select">) =>
  (await openSurveys.read(client)).length > 0;

/** Invalidate shared availability after owner writes; instances probe within one minute. */
export const invalidateOpenSurveys = openSurveys.invalidate;
