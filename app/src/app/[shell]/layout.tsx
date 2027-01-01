import { ClerkProvider } from "@clerk/nextjs";
import { NextSSRPlugin } from "@uploadthing/react/next-ssr-plugin";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import TrpcClientProvider from "@/app/_trpc/Provider";
import { UPLOAD_ROUTER_CONFIG } from "@/app/api/uploadthing/routerConfig";
import NativeBridge from "@/components/native/NativeBridge";
import InstallPrompt from "@/components/pwa/InstallPrompt";
import PWAManager from "@/components/pwa/PWAManager";
import { Toaster } from "@/components/ui/toaster";
import { env } from "@/env/server.mjs";
import { InstallPromptProvider } from "@/hooks/useInstallPrompt";
import { ReadingPreferencesProvider } from "@/hooks/useReadingPreferences";
import AcceptWarning from "@/layout/AcceptWarning";
import { ActiveSessionBoundary } from "@/layout/ActiveSessionBoundary";
import ActivityStreakPopup from "@/layout/ActivityStreakPopup";
import { AdClickConsentWatcher } from "@/layout/AdClickConsentWatcher";
import { CookieConsentManager } from "@/layout/CookieConsentManager";
import { EventTournamentNotice } from "@/layout/EventTournamentNotice";
import { ExperimentSpeedInsights } from "@/layout/ExperimentSpeedInsights";
import LayoutSwitcher from "@/layout/LayoutSwitcher";
import { MetaPixel } from "@/layout/MetaPixel";
import { MetaTrackingConsent } from "@/layout/MetaTrackingConsent";
import { PouchChangedModal } from "@/layout/PouchChangedModal";
import { PyramidRunBoundary } from "@/layout/PyramidRunBoundary";
import { RewardChoiceModal } from "@/layout/RewardChoice";
import StructuredData from "@/layout/StructuredData";
import { TavernActivity } from "@/layout/TavernActivity";
import { WebAnalytics } from "@/layout/WebAnalytics";
import { CONSENT_BOOTSTRAP } from "@/libs/consentConfig";
import {
  getGameLayout,
  getGameLayoutScript,
  getInitialGameLayout,
} from "@/libs/gameLayouts";
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_COOKIE,
  FONT_SCALE_VALUES,
  LIGHT_LAYOUT_ATTRIBUTE,
  LIGHT_LAYOUT_STORAGE_KEY,
  SWAP_SIDEBARS_ATTRIBUTE,
  SWAP_SIDEBARS_STORAGE_KEY,
} from "@/libs/layoutPreference";
import {
  READING_ATTRIBUTES,
  READING_OPTIONS,
  READING_PREFERENCES_SCRIPT,
  READING_PREFERENCES_STORAGE_KEY,
} from "@/libs/readingPreferences";
import {
  absoluteUrl,
  OG_IMAGE_PATH,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
} from "@/libs/seo";
import { parseShellParam, SHELL_PARAMS } from "@/libs/shell";
import { CDN_CACHED_QUERY_PATHS } from "@/server/api/cdnCachedQueries";
import { UserContextProvider } from "@/utils/UserContext";

import "../../styles/globals.css";
import "../../styles/layout-themes.css";
import "../../styles/layout-directions.css";
import "../../styles/layout-welcome.css";
import "../../styles/layout-splash.css";
import "sonner/dist/styles.css";
import "vanilla-cookieconsent/dist/cookieconsent.css";
import "../../styles/consent.css";
import { GITHUB_REPO_URL } from "@/drizzle/constants";

/**
 * Every variant is built at deploy time and the segment is closed to anything else, so
 * an unknown value is a 404 without a render; see SHELL_PARAMS for what that guards.
 */
export const dynamicParams = false;

export function generateStaticParams() {
  return SHELL_PARAMS.map((shell) => ({ shell }));
}

/**
 * --font-scale feeds the root font-size, so it has to be set before first paint: applied
 * after hydration it re-flows the entire document. A prerendered document cannot carry
 * the visitor's value, so this runs in <head> and reads it from the cookie the settings
 * dialog writes. Only the values that dialog can write are honoured. A remount of the
 * shell strips the attribute again; LayoutSwitcher re-applies it on mount.
 */
const FONT_SCALE_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|; )${FONT_SCALE_COOKIE}=([^;]*)/);var v=m&&parseFloat(decodeURIComponent(m[1]));if(v!==${DEFAULT_FONT_SCALE}&&${JSON.stringify(FONT_SCALE_VALUES)}.indexOf(v)>=0)document.documentElement.style.setProperty("--font-scale",String(v))}catch(e){}})()`;

/**
 * The light layout drops the logo and navbar from the default chrome, which moves
 * everything below them up; switched after hydration, that is one large layout shift. A
 * prerendered document always carries the full chrome, so this marks <html> from the
 * stored preference before first paint and CSS hides that chrome until React stops
 * rendering it. GameLayoutController keeps the attribute in step afterwards.
 */
const LIGHT_LAYOUT_SCRIPT = `(function(){try{if(localStorage.getItem(${JSON.stringify(LIGHT_LAYOUT_STORAGE_KEY)})==="true")document.documentElement.setAttribute(${JSON.stringify(LIGHT_LAYOUT_ATTRIBUTE)},"")}catch(e){}})()`;

/**
 * Swapped sidebars exchange the player and world columns. Applied after hydration, the
 * whole frame would jump sideways, so like the light layout this marks <html> from the
 * stored preference before first paint and the layout stylesheets place the columns.
 * GameLayoutController keeps the attribute in step afterwards.
 */
const SWAP_SIDEBARS_SCRIPT = `(function(){try{if(localStorage.getItem(${JSON.stringify(SWAP_SIDEBARS_STORAGE_KEY)})==="true")document.documentElement.setAttribute(${JSON.stringify(SWAP_SIDEBARS_ATTRIBUTE)},"")}catch(e){}})()`;

/** Renders app chrome, shared providers and notices for each shell variant. */
export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ shell: string }>;
}) {
  const variant = parseShellParam((await params).shell);
  // Unreachable in practice: dynamicParams above already 404s unknown values. Kept for
  // the type narrowing, and as the last line of defence should that ever change.
  if (!variant) notFound();
  const initialIsSignedIn = variant.signedIn;
  const initialLayout = variant.layout;
  const initialPresentation = getInitialGameLayout(initialLayout);
  const isNativeShell = variant.client !== "web";

  return (
    <html
      lang="en"
      className={
        getGameLayout(initialPresentation).tone === "dark" ? "dark" : undefined
      }
      data-game-layout={initialPresentation}
      data-game-frame={getGameLayout(initialPresentation).frame}
      suppressHydrationWarning
    >
      <head>
        {!isNativeShell && (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: static consent defaults, without visitor input.
          <script dangerouslySetInnerHTML={{ __html: CONSENT_BOOTSTRAP }} />
        )}
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: configuration comes from the validated layout registry.
          dangerouslySetInnerHTML={{ __html: getGameLayoutScript(initialPresentation) }}
        />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the script is a module-level constant assembled from three other constants, with no input from anywhere. */}
        <script dangerouslySetInnerHTML={{ __html: FONT_SCALE_SCRIPT }} />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the script is a module-level constant assembled from two other constants, with no input from anywhere. */}
        <script dangerouslySetInnerHTML={{ __html: LIGHT_LAYOUT_SCRIPT }} />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the script is a module-level constant assembled from two other constants, with no input from anywhere. */}
        <script dangerouslySetInnerHTML={{ __html: SWAP_SIDEBARS_SCRIPT }} />
        <script
          data-storage-key={READING_PREFERENCES_STORAGE_KEY}
          data-options={JSON.stringify(READING_OPTIONS)}
          data-attributes={JSON.stringify(READING_ATTRIBUTES)}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: static script; configuration is HTML-escaped in data attributes.
          dangerouslySetInnerHTML={{ __html: READING_PREFERENCES_SCRIPT }}
        />
      </head>
      <body className="h-full">
        <StructuredData />
        <NextSSRPlugin
          /** https://docs.uploadthing.com/getting-started/appdir */
          routerConfig={UPLOAD_ROUTER_CONFIG}
        />
        <ClerkProvider
          afterSignOutUrl="/"
          afterMultiSessionSingleSignOutUrl="/"
          proxyUrl={
            isNativeShell && env.NATIVE_CLERK_PROXY_ENABLED === "true"
              ? "/__clerk"
              : undefined
          }
          telemetry={false}
          appearance={{
            elements: {
              // Clerk modals (e.g. Manage account) render outside the light-pinned
              // UserButton, so pin them too: the dark scheme pairs a dark card with
              // the black foreground set below.
              modalContent: { colorScheme: "light" },
              // Pixel sizes preserve touch targets against the game's smaller root font;
              // 16px inputs also prevent iOS focus zoom without disabling pinch zoom.
              formFieldInput: {
                fontSize: "16px !important",
                minHeight: "48px",
              },
              formButtonPrimary: {
                minHeight: "48px",
                fontSize: "14px",
                backgroundColor: "hsl(var(--primary))",
                color: "hsl(var(--primary-foreground))",
              },
            },
            variables: {
              colorPrimary: "#ce7e00",
              colorForeground: "black",
            },
          }}
        >
          <ActiveSessionBoundary>
            <TrpcClientProvider cdnCachedQueryPaths={CDN_CACHED_QUERY_PATHS}>
              <UserContextProvider initialIsSignedIn={initialIsSignedIn}>
                <InstallPromptProvider>
                  {!isNativeShell && <CookieConsentManager />}
                  {/* The web marketing container includes advertising pixels; never load it in the native shell. */}
                  {!isNativeShell &&
                    env.NEXT_PUBLIC_MEASUREMENT_ID &&
                    process.env.NODE_ENV === "production" && (
                      <WebAnalytics gtmId={env.NEXT_PUBLIC_MEASUREMENT_ID} />
                    )}
                  {!isNativeShell &&
                    env.NEXT_PUBLIC_META_PIXEL_ID &&
                    process.env.NODE_ENV === "production" && (
                      <>
                        <MetaPixel pixelId={env.NEXT_PUBLIC_META_PIXEL_ID} />
                        <MetaTrackingConsent pixelId={env.NEXT_PUBLIC_META_PIXEL_ID} />
                      </>
                    )}
                  <ReadingPreferencesProvider>
                    <LayoutSwitcher
                      initialIsSignedIn={initialIsSignedIn}
                      initialLayout={initialLayout}
                      wallpaper={variant.wallpaper}
                    >
                      <PyramidRunBoundary>{children}</PyramidRunBoundary>
                    </LayoutSwitcher>
                  </ReadingPreferencesProvider>
                  <Toaster />
                  <AcceptWarning />
                  <ActivityStreakPopup />
                  <RewardChoiceModal />
                  <PouchChangedModal />
                  <EventTournamentNotice />
                  <TavernActivity />
                  <PWAManager />
                  <NativeBridge />
                  <AdClickConsentWatcher />
                  <InstallPrompt />
                  <ExperimentSpeedInsights wallpaper={variant.wallpaper} />
                </InstallPromptProvider>
              </UserContextProvider>
            </TrpcClientProvider>
          </ActiveSessionBoundary>
        </ClerkProvider>
      </body>
    </html>
  );
}

// Reused variables
const title = SITE_TITLE;
const description = SITE_DESCRIPTION;
// The generated 1200x630 card at the app root, which the file convention would attach on
// its own if this layout lived in the same segment; it does not, so it is named here.
const card = {
  url: absoluteUrl(OG_IMAGE_PATH),
  width: 1200,
  height: 630,
  alt: SITE_NAME,
};

// Metadata
export const metadata: Metadata = {
  // Without this Next resolves relative metadata URLs against localhost, and every
  // page-level canonical below would point at the wrong origin.
  metadataBase: new URL(SITE_URL),
  title: {
    default: title,
    // Pages built with buildMetadata pass a short title and get the brand appended.
    template: `%s | ${SITE_NAME}`,
  },
  description: description,
  keywords: [
    "anime",
    "browser game",
    "community",
    "free",
    "game",
    "manga",
    "mmorpg",
    "multiplayer",
    "naruto",
    "ninja",
    "online",
    "rpg",
    "strategy",
    "theninja-rpg",
  ],
  authors: [
    {
      name: "Mathias F. Gruber",
      url: GITHUB_REPO_URL,
    },
  ],
  creator: "Mathias F. Gruber",
  publisher: "Studie-Tech ApS",
  openGraph: {
    title: title,
    description: description,
    url: SITE_URL,
    siteName: SITE_NAME,
    images: [card],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: title,
    description: description,
    siteId: "137431404",
    creator: "@RealTheNinjaRPG",
    creatorId: "137431404",
    images: [card],
  },
  icons: {
    icon: "/favicon.ico",
    // iOS wants 180x180 and paints transparent corners black, so this one is flattened.
    apple: { url: "/icons/icon-180x180.png", sizes: "180x180" },
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "TheNinja-RPG",
  },
  // `other` would emit <meta name="googleSiteVerification">, which Google ignores; the
  // dedicated field emits the hyphenated name that Search Console actually looks for.
  verification: {
    google: "0yl4KCd6udl9DAo_TMf8esN6snWH0_gqwf2EShlogRU",
  },
};

export async function generateViewport({
  params,
}: {
  params: Promise<{ shell: string }>;
}): Promise<Viewport> {
  const client = parseShellParam((await params).shell)?.client;
  return {
    width: "device-width",
    initialScale: 1,
    maximumScale: 5,
    userScalable: true,
    themeColor: "#ce7e00",
    colorScheme: "dark light",
    // Android's fixed game controls need native insets; iOS PWAs need cover for CSS safe areas.
    viewportFit: client === "android" ? "contain" : "cover",
  };
}
