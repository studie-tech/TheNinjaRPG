"use client";

import { useClerk } from "@clerk/nextjs";
import { useAtomValue, useStore } from "jotai";
import { useEffect, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { useNavigationRouter } from "@/hooks/navigation";
import ContentBox from "@/layout/ContentBox";
import Loader from "@/layout/Loader";
import Welcome from "@/layout/Welcome";
import { readCampaignSource, storeLandingAttribution } from "@/libs/campaignSource";
import { nativeHomeRedirectAtom } from "@/libs/native/homeRedirect";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { useUserDataSelector } from "@/utils/UserContext";

/**
 * HomeLanding
 * - Client half of the landing page. Kept out of page.tsx so the route stays a server
 *   component and can export metadata with a canonical URL, which collapses the
 *   ?ref= and ?utm_source= referral variants of "/" into a single indexed page.
 */
export const HomeLanding: React.FC = () => {
  // Fetch data
  const clerk = useClerk();
  const {
    data: userData,
    status: userStatus,
    userId,
    isSignedIn,
    isClerkLoaded,
  } = useUserDataSelector((u) => ({
    userId: u.userId,
    tutorialOn: u.tutorialOn,
    tutorialStep: u.tutorialStep,
  }));
  const setReferral = api.register.setReferralSource.useMutation({
    meta: { handlesTransportError: true },
  });
  const utils = api.useUtils();
  const [isRetrying, setIsRetrying] = useState(false);

  // Navigation
  const router = useNavigationRouter();
  const store = useStore();
  const nativeRedirect = useAtomValue(nativeHomeRedirectAtom);

  // Warm both destinations while the character loads, so the hop is immediate.
  useEffect(() => {
    if (!isSignedIn) return;
    router.prefetch("/profile");
    router.prefetch("/village");
    router.prefetch("/register");
  }, [isSignedIn, router]);

  // Redirect based on user status. Replace, not push: "/" must not stay in history, or
  // Back would land here and forward the player again.
  useEffect(() => {
    // Clerk can sign out between render and this effect. Read its live state before
    // saving attribution or forwarding a rendered account snapshot.
    if (!clerk.isSignedIn || !isClerkLoaded || !isSignedIn || !userId) return;
    // When user is signed in (Clerk) but has not created a character yet, set referral immediately
    if (userStatus === "success" && !userData) {
      storeLandingAttribution(new URLSearchParams(window.location.search));
      setReferral.mutate({ utmSource: readCampaignSource() });
      void router.replace("/register");
    }
    if (userData) {
      // Read at navigation time: a native callback can arrive after this render but
      // before its effect, and its destination must win over the default Profile.
      // NativeBridge already issued this destination. Even one duplicate navigation can
      // restart a slow route; character refreshes must leave it alone entirely.
      if (store.get(nativeHomeRedirectAtom)) return;
      // A brand-new character starts on Horizon's sector map, where the Academy Trials begin.
      const isNewStudent = isTutorialActive(userData) && userData.tutorialStep === 0;
      void router.replace(isNewStudent ? "/travel" : "/profile");
    }
  }, [
    clerk,
    isClerkLoaded,
    isSignedIn,
    userData,
    userId,
    userStatus,
    store,
    nativeRedirect,
  ]);

  // A signed-in session can expire before the character query completes. Keep both
  // retry and sign-in available instead of trapping the player in the error boundary.
  // A failed background refetch still forwards when character data is already loaded.
  if (isSignedIn && !userData && (userStatus === "error" || isRetrying)) {
    return (
      <ContentBox title="Connection interrupted">
        <div className="flex flex-col gap-4 p-4">
          <p>
            We couldn&apos;t load your character. Check your connection and try again,
            or sign in again if your session has expired.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="min-h-12"
              disabled={isRetrying}
              onClick={async () => {
                setIsRetrying(true);
                try {
                  await utils.profile.getUser.invalidate();
                } finally {
                  setIsRetrying(false);
                }
              }}
            >
              {isRetrying ? "Trying again…" : "Try again"}
            </Button>
            <Button
              className="min-h-12"
              variant="outline"
              onClick={() => void clerk.signOut({ redirectUrl: "/login" })}
            >
              Sign in again
            </Button>
          </div>
        </div>
      </ContentBox>
    );
  }

  return isSignedIn ? <Loader explanation="Loading your ninja…" /> : <Welcome />;
};

export default HomeLanding;
