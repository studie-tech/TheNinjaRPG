"use client";

import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { NavigationRouterContext } from "@/hooks/navigation";
import { NavigationProgress } from "@/layout/NavigationProgress";

/** Own transitions above menus and pages so closing their source cannot lose feedback. */
export const NavigationProvider = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [settledCount, setSettledCount] = useState(0);
  const originHref = useRef<string | null>(null);

  const navigationRouter = useMemo(() => {
    const start = (run: () => void) => {
      if (originHref.current === null && typeof window !== "undefined") {
        originHref.current = window.location.href;
      }
      startTransition(() => {
        run();
        setSettledCount((count) => count + 1);
      });
    };
    return {
      ...router,
      push: (...args: Parameters<typeof router.push>) =>
        start(() => router.push(...args)),
      replace: (...args: Parameters<typeof router.replace>) =>
        start(() => router.replace(...args)),
    };
  }, [router, startTransition]);

  // Next.js commits same-document hash navigations via history.pushState/replaceState
  // in an insertion effect, which fires no hashchange event. Notify hash listeners once
  // the transition commits so browsers without the Navigation API still follow the hash.
  useEffect(() => {
    if (settledCount === 0) return;
    const oldURL = originHref.current;
    if (!oldURL) return;
    originHref.current = null;
    const previous = new URL(oldURL);
    const current = new URL(window.location.href);
    if (
      previous.origin === current.origin &&
      previous.pathname === current.pathname &&
      previous.search === current.search &&
      previous.hash !== current.hash
    ) {
      const event =
        typeof window.HashChangeEvent === "function"
          ? new window.HashChangeEvent("hashchange", {
              oldURL: previous.href,
              newURL: current.href,
            })
          : new Event("hashchange");
      window.dispatchEvent(event);
    }
  }, [settledCount]);

  return (
    <NavigationRouterContext value={navigationRouter}>
      {children}
      <NavigationProgress pending={isPending} />
    </NavigationRouterContext>
  );
};
