"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useState, useTransition } from "react";
import { NavigationRouterContext } from "@/hooks/navigation";
import { NavigationProgress } from "@/layout/NavigationProgress";

/** Own transitions above menus and pages so closing their source cannot lose feedback. */
export const NavigationProvider = ({ children }: { children: ReactNode }) => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [settled, setSettled] = useState<{ id: number; originHref: string } | null>(
    null,
  );

  const navigationRouter = useMemo(() => {
    const start = (run: () => void) => {
      const originHref = typeof window !== "undefined" ? window.location.href : null;
      startTransition(() => {
        run();
        if (originHref !== null) {
          setSettled((previous) => ({
            id: (previous?.id ?? 0) + 1,
            originHref,
          }));
        }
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
    if (!settled) return;
    const previous = new URL(settled.originHref);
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
  }, [settled]);

  return (
    <NavigationRouterContext value={navigationRouter}>
      {children}
      <NavigationProgress pending={isPending} />
    </NavigationRouterContext>
  );
};
