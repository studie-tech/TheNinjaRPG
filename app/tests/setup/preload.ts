/**
 * Registered via bunfig.toml: brings the shared test database up once per `bun test` run.
 * No-ops when TEST_MYSQL_URL is unset.
 *
 * Direct serial runs retain the schema for reconciliation on the next run. The sharded runner
 * removes its invocation-owned schemas after every worker closes its pool. Setup truncates all
 * tables and removes triggers so neither rows nor fault injections leak between serial runs.
 */
import { afterAll, beforeAll, beforeEach } from "bun:test";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
// Bun preserves loaded exports when a suite supplies a partial module mock.
// Load the toast module before any suite can hide exports needed by another suite.
import * as toast from "@/libs/toast";
import { invalidateRuntimeCaches } from "@/server/utils/caches/runtimeCache";
import { invalidatePublishedMapCache } from "@/server/utils/sectorMap";
import * as userContext from "@/utils/UserContext";
import {
  closeTestDatabase,
  hasTestDatabase,
  prepareTestDatabase,
} from "./testDatabase";

// UI suites can restore real components and feedback after another suite mocks their module.
export const actualLink = Link;
export const actualContentBox = ContentBox;
export const actualImage = Image;
export const actualShowMutationToast = toast.showMutationToast;
export const actualShowRewardToast = toast.showRewardToast;
export const actualTriggerConfetti = toast.triggerConfetti;
export const actualUserContext = { ...userContext };

// Suites seed their own players and content, so none may read another suite's cache.
beforeEach(async () => {
  // Each test owns its writing; persistence is exercised across remounts within that test.
  try {
    if (typeof window !== "undefined")
      for (const key of Object.keys(window.sessionStorage))
        if (key.startsWith("player-draft:")) window.sessionStorage.removeItem(key);
  } catch {
    /* Storage-failure tests can intentionally block access. */
  }
  invalidatePublishedMapCache();
  await invalidateRuntimeCaches();
});

if (hasTestDatabase) {
  // Reconciling the schema is slower than a unit test's default budget.
  beforeAll(async () => {
    await prepareTestDatabase();
  }, 180_000);

  afterAll(async () => {
    await closeTestDatabase();
  }, 60_000);
}
