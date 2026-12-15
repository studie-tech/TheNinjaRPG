import { Cookie } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNativeShell } from "@/hooks/useNativeShell";
import Link from "@/layout/Link";
import { openCookieConsentDialog } from "@/libs/cookieConsent";
import { isNativeUserAgent } from "@/libs/native/userAgent";

export function CookieSettingsLink() {
  const native = useNativeShell();
  if (native !== false || isNativeUserAgent(navigator.userAgent)) return null;

  return (
    <Button asChild size="sm" variant="outline" className="gap-1">
      <Link
        href="/consent"
        aria-haspopup="dialog"
        onClick={(event) => {
          if (openCookieConsentDialog()) event.preventDefault();
        }}
      >
        <Cookie className="size-4" aria-hidden="true" />
        Cookie settings
      </Link>
    </Button>
  );
}
