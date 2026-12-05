import { afterEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import { replayException } from "../setup/sentryReplay";

afterEach(() => vi.restoreAllMocks());

it("leaves unexpected resource rejections to the SDK's original event", async () => {
  const reason = new window.Event("error");
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "https://www.theninja-rpg.com/_next/static/chunks/page.css";
  Object.defineProperty(reason, "target", { value: link });
  const capture = vi.spyOn(Sentry, "captureException");
  const rejection = new window.Event("unhandledrejection", { cancelable: true });
  Object.defineProperty(rejection, "reason", { value: reason });
  window.dispatchEvent(rejection);
  expect(capture).not.toHaveBeenCalled();
  expect(rejection.defaultPrevented).toBe(false);
  // The original failure is still reportable through the production Sentry pipeline.
  expect(await replayException(reason, { withIgnoreErrors: true })).toBe(false);
});
