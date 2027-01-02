"use client";

import type { ReactNode, RefObject } from "react";
import { createContext, useContext } from "react";
import type { ContentBoxProps } from "@/layout/ContentBox";

/** Dialog dismissal (Escape, backdrop or close button) can bypass the page's back link. */
export type ScreenDismissGuard = (leave: () => void) => void;
export const ScreenDismissContext =
  createContext<RefObject<ScreenDismissGuard | null> | null>(null);

const ScreenBackContext = createContext<(() => void) | undefined>(undefined);

/** Let a screen host handle leaving its screen without changing nested navigation. */
export function ScreenNavigationProvider({
  children,
  onBack,
  dismissGuard,
}: {
  children: ReactNode;
  onBack: () => void;
  dismissGuard?: RefObject<ScreenDismissGuard | null>;
}) {
  return (
    <ScreenBackContext value={onBack}>
      <ScreenDismissContext value={dismissGuard ?? null}>
        {children}
      </ScreenDismissContext>
    </ScreenBackContext>
  );
}

/** Bind only a screen's first header to its host; ordinary pages retain their fallback. */
export const useScreenNavigation = (
  defaultBackHref: string,
): Pick<ContentBoxProps, "defaultBackHref" | "onBack"> => ({
  defaultBackHref,
  onBack: useContext(ScreenBackContext),
});
