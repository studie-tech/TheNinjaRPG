"use client";

import {
  ArrowUpRight,
  Compass,
  EyeOff,
  Film,
  Gem,
  Gift,
  Package,
  Play,
  ScrollText,
  Shield,
  Swords,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { IMG_WALLPAPER_AKIKAZE } from "@/drizzle/constants";
import { useCookieConsent } from "@/hooks/useCookieConsent";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import type { SplashEntry } from "@/libs/splash";
import { parseSplashVideo } from "@/libs/splashVideo";

/** Illustrated announcement panels follow editorial priority in a responsive reading order. */
export function WelcomeBoard({
  announcements,
  onNavigate,
}: {
  announcements: readonly AnnouncementCard[];
  onNavigate?: () => void;
}) {
  return (
    <div className="splash-board">
      <div className="splash-stories">
        {announcements.map((entry, index) => {
          const video = parseSplashVideo(entry.videoUrl);
          const Icon = video ? Film : announcementIcon(entry.href);
          return (
            <article
              key={entry.id}
              className={`splash-story ${index === 0 ? "splash-story-featured" : ""}`}
            >
              <h3 className="splash-story-heading">
                <span className="splash-story-seal" aria-hidden="true">
                  <Icon />
                </span>
                <span>{entry.name}</span>
              </h3>
              <div
                className={`splash-story-body ${video ? "splash-story-with-video" : entry.image ? "" : "splash-story-without-art"}`}
              >
                <div className="splash-story-copy">
                  <p>{entry.description}</p>
                  {entry.href && (
                    <Link
                      href={entry.href}
                      onClick={onNavigate}
                      className="splash-story-link"
                    >
                      {entry.linkLabel}
                      <ArrowUpRight aria-hidden="true" />
                    </Link>
                  )}
                </div>
                {video ? (
                  <SplashVideo key={video.watchUrl} entry={entry} video={video} />
                ) : (
                  entry.image && (
                    <div className="splash-story-art">
                      <Image
                        src={entry.image}
                        alt=""
                        width={index === 0 ? 512 : 320}
                        height={512}
                        sizes="(max-width: 600px) 36vw, 320px"
                        loading={index < 2 ? "eager" : "lazy"}
                      />
                    </div>
                  )
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

/** The poster is a one-video opt-in. The dialog mounts the player only on play. */
function SplashVideo({
  entry,
  video,
}: {
  entry: AnnouncementCard;
  video: NonNullable<ReturnType<typeof parseSplashVideo>>;
}) {
  const hasMarketingConsent = useCookieConsent("marketing");
  return (
    <Dialog>
      <DialogTrigger className="splash-video-poster">
        <Image
          src={entry.image || IMG_WALLPAPER_AKIKAZE}
          alt=""
          width={640}
          height={360}
          sizes="(max-width: 600px) 90vw, 480px"
        />
        <span className="splash-video-action">
          <Play fill="currentColor" aria-hidden />
          Play video
          <span className="sr-only"> · {entry.name}</span>
        </span>
        {!hasMarketingConsent && (
          <span className="splash-video-notice">
            Playing loads YouTube and may set cookies
          </span>
        )}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="gap-3 p-3 md:max-w-7xl">
        <div className="flex items-center justify-between gap-3">
          <DialogTitle className="min-w-0 wrap-anywhere">{entry.name}</DialogTitle>
          <DialogClose asChild>
            <Button variant="outline" size="sm">
              Close video
            </Button>
          </DialogClose>
        </div>
        <iframe
          title={entry.name}
          src={video.embedUrl}
          className="aspect-video max-h-[75dvh] min-h-[200px] w-full bg-black"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="strict-origin-when-cross-origin"
          data-user-iframe="true"
        />
        <DialogDescription>
          <Link
            className="inline-flex items-center gap-1 underline"
            href={video.watchUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Watch on YouTube <ArrowUpRight aria-hidden className="size-4" />
          </Link>
        </DialogDescription>
      </DialogContent>
    </Dialog>
  );
}

/** Familiar destination symbols distinguish announcements without requiring authored icon metadata. */
function announcementIcon(href: string) {
  const path = href.split(/[?#]/)[0];
  if (path === "/chakraStorm") return Compass;
  if (path === "/silentBlade") return EyeOff;
  if (path === "/warehouse") return Package;
  if (path === "/travel" || path === "/manual/dungeon") return Swords;
  if (path === "/adminbuilding") return ScrollText;
  if (path === "/points") return Gem;
  if (path === "/towerDefense") return Shield;
  return Gift;
}

type AnnouncementCard = Pick<
  SplashEntry,
  "id" | "name" | "description" | "image" | "videoUrl" | "href" | "linkLabel"
>;
