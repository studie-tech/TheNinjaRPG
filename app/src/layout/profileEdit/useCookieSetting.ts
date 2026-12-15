import { Cookie } from "lucide-react";
import { useNativeShell } from "@/hooks/useNativeShell";
import type { ProfileSetting } from "@/layout/ProfileSettingsNavigation";
import { openCookieConsentDialog } from "@/libs/cookieConsent";
import { isNativeUserAgent } from "@/libs/native/userAgent";

export function useCookieSetting(): ProfileSetting | null {
  const native = useNativeShell();
  if (native !== false || isNativeUserAgent(navigator.userAgent)) return null;
  return {
    id: "cookies",
    title: "Cookie settings",
    description: "Choose which optional cookies to allow on this device.",
    keywords: "consent tracking analytics preferences",
    icon: Cookie,
    dialog: { href: "/consent", open: openCookieConsentDialog },
    content: null,
  };
}
