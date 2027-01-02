"use client";

import { TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Toaster as SonnerToaster, type ToasterProps } from "sonner";
import { GAME_LAYOUT_FRAME_ATTRIBUTE, isWorldFrame } from "@/libs/gameLayouts";
import { type ColorTheme, getEffectiveColorTheme } from "@/libs/themePreference";

const Toaster = ({ ...props }: ToasterProps) => {
  // This global host also receives notices from outside LayoutSwitcher.
  const [world, setWorld] = useState(false);
  const [theme, setTheme] = useState<ColorTheme>(() => getEffectiveColorTheme());

  useEffect(() => {
    const sync = () => {
      setTheme(getEffectiveColorTheme());
      setWorld(isWorldFrame());
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", GAME_LAYOUT_FRAME_ATTRIBUTE],
    });
    return () => observer.disconnect();
  }, []);

  const worldTop =
    "max(var(--sector-header-height, 76px), var(--tutorial-toast-top, 0px))";
  return (
    <SonnerToaster
      richColors={!world}
      visibleToasts={world ? 3 : 9}
      expand={world}
      gap={world ? 6 : undefined}
      closeButton={world}
      icons={
        world
          ? { error: <TriangleAlert aria-hidden />, close: <X aria-hidden /> }
          : undefined
      }
      // A tutorial highlight near the top publishes how far down toasts must start.
      offset={{ top: world ? worldTop : "var(--tutorial-toast-top, 24px)" }}
      mobileOffset={{
        top: world ? worldTop : "var(--tutorial-toast-top, 16px)",
        bottom: "16px",
      }}
      className={world ? "toaster group world-notices" : "toaster group"}
      theme={theme}
      style={
        {
          "--normal-bg": "hsl(var(--popover))",
          "--normal-text": "hsl(var(--popover-foreground))",
          "--normal-border": "hsl(var(--border))",
        } as React.CSSProperties
      }
      toastOptions={{
        unstyled: world,
        classNames: world
          ? { toast: "world-toast world-glass pointer-events-auto" }
          : {
              // An open modal dialog sets `pointer-events: none` on <body>, where toasts
              // render; they must stay clickable above it. Sonner's own rule for hidden
              // toasts is unlayered, so it still wins over this utility.
              toast: "pointer-events-auto",
              title: "md:block hidden",
            },
      }}
      {...props}
      position="top-right"
    />
  );
};

export { Toaster };
