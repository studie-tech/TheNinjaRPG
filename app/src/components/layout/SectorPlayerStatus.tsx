"use client";

import { ChevronDown, Clock, Landmark } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CombatStatNames, MasteryNames } from "@/drizzle/constants";
import AvatarImage from "@/layout/Avatar";
import Footer from "@/layout/Footer";
import Link from "@/layout/Link";
import {
  GameClock,
  ProfileBracket,
  ProfileDailyActivities,
  ProfileLevel,
  ProfileMoney,
  ProfilePools,
  ProfileReputation,
  ProfileSocialLinks,
  ProfileTimers,
  StatusLink,
} from "@/layout/MenuBoxProfile";
import { modalScrollableBodyClassName, modalViewportClassName } from "@/layout/Modal";
import { getMasteryRank } from "@/libs/masteryProgression";
import { withCappedStats } from "@/libs/profile";
import { usePublicPathname } from "@/utils/routing";
import { capitalizeFirstLetter } from "@/utils/string";
import { useUserDataSelector } from "@/utils/UserContext";

/** Live character shortcuts with detailed resources and timers available on demand. */
export function SectorPlayerStatus({
  hasLocation,
  isPlayerMenuOpen,
  onClosePlayerMenu,
}: {
  hasLocation: boolean;
  isPlayerMenuOpen?: boolean;
  onClosePlayerMenu?: () => void;
}) {
  const pathname = usePublicPathname();
  const [expanded, setExpanded] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const shortcutsTrigger = useRef<HTMLButtonElement>(null);
  const shortcutsPanel = useRef<HTMLElement>(null);
  const resources = useRef<HTMLFieldSetElement>(null);
  const detailsFocus = useRef<string | null>(null);
  const detailsTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    setExpanded(false);
  }, [pathname]);
  useEffect(() => {
    if (isPlayerMenuOpen) setExpanded(false);
  }, [isPlayerMenuOpen]);
  useEffect(() => {
    if (!expanded) return;
    // Short screens can scroll all the way past the character details to the footer.
    if (shortcutsPanel.current) shortcutsPanel.current.scrollTop = 0;
    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      (shortcutsTrigger.current?.contains(target) ||
        shortcutsPanel.current?.contains(target));
    const dismissOutside = (event: Event) => {
      if (!isInside(event.target)) setExpanded(false);
    };
    // Radix listens on document capture for the route dialog behind these controls.
    const dismissShortcuts = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Clicking a stat heading leaves the shortcuts open with focus on the body.
      if (event.target !== document.body && !isInside(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
      shortcutsTrigger.current?.focus();
    };
    window.addEventListener("keydown", dismissShortcuts, true);
    document.addEventListener("focusin", dismissOutside, true);
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => {
      window.removeEventListener("keydown", dismissShortcuts, true);
      document.removeEventListener("focusin", dismissOutside, true);
      document.removeEventListener("pointerdown", dismissOutside, true);
    };
  }, [expanded]);
  const inspectResources = () => {
    detailsFocus.current =
      document.activeElement?.getAttribute("data-resource") ?? null;
    setDetailsOpen(true);
  };
  const { data: identity } = useUserDataSelector((user) => ({
    avatar: user.avatar,
    username: user.username,
    level: user.level,
    rank: user.rank,
    status: user.status,
    village: user.village?.name,
  }));
  if (!identity) return null;

  return (
    <>
      <section
        className="sector-player-status"
        aria-label="Character status"
        data-map-hud
      >
        <Link
          href="/profile"
          className="player-status-avatar"
          aria-label={`${identity.username}'s profile`}
        >
          <AvatarImage
            href={identity.avatar}
            alt={identity.username}
            size={64}
            priority
            className="player-status-portrait"
          />
          <span className="player-status-level" title={`Level ${identity.level}`}>
            {identity.level}
          </span>
        </Link>
        <div className="player-status-identity">
          <Link
            href="/profile"
            className="player-status-name"
            title={`${identity.username} · ${identity.rank}`}
          >
            {identity.username}
          </Link>
          <span className="player-status-rank">{identity.rank}</span>
          <div className="player-status-standing">
            <span className="player-status-state [&_[data-sleep-status]]:py-0 [&_[data-sleep-status]]:leading-[inherit] [&_[data-sleep-status]]:text-[length:inherit]">
              <span data-player-summary-label>Status:</span>
              <StatusLink status={identity.status} />
            </span>
          </div>
        </div>
        <fieldset
          ref={resources}
          className="player-status-pools"
          aria-label="Resources"
        >
          <ProfilePools compact onInspect={inspectResources} />
          <ProfileLevel compact onInspect={inspectResources} />
        </fieldset>
        <div className="player-status-shortcuts">
          <ProfileMoney hasLocation={hasLocation} compact />
          <button
            type="button"
            ref={shortcutsTrigger}
            className="player-status-expand"
            aria-label="Character shortcuts"
            aria-expanded={expanded}
            onClick={() => {
              if (isPlayerMenuOpen) onClosePlayerMenu?.();
              setExpanded(!expanded);
            }}
          >
            <ChevronDown size={16} />
          </button>
        </div>
        <section
          ref={shortcutsPanel}
          hidden={!expanded}
          className="player-status-more world-glass"
          aria-label="Character shortcuts"
          onClickCapture={(event) => {
            // A building link can start a walk without changing the route.
            if (event.target instanceof Element && event.target.closest("a[href]"))
              setExpanded(false);
          }}
          onFocusCapture={(event) =>
            event.target.scrollIntoView({ block: "nearest", inline: "nearest" })
          }
        >
          <div className="player-status-grid player-status-summary">
            {identity.village && (
              <Link href="/village" aria-label={`Village ${identity.village}`}>
                <span>
                  <Landmark aria-hidden /> Village
                </span>
                <strong>{identity.village}</strong>
              </Link>
            )}
            <div role="timer" aria-live="off" aria-label="Game time (UTC)">
              <span>
                <Clock aria-hidden /> Game time (UTC)
              </span>
              <GameClock />
            </div>
          </div>
          <div className="player-status-grid player-status-values">
            <ProfileReputation compact />
            <ProfileBracket compact />
          </div>
          <section className="player-status-daily">
            <h3>Daily progress</h3>
            <div className="player-status-grid player-status-values">
              <ProfileDailyActivities compact />
            </div>
          </section>
          <div className="player-status-timers">
            <ProfileTimers compact />
          </div>
          <SectorCombatStats />
          <ProfileSocialLinks />
          <Footer compact />
        </section>
      </section>
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent
          className={`md:max-w-md ${modalViewportClassName}`}
          onClickCapture={(event) => {
            if (event.target instanceof Element && event.target.closest("a[href]")) {
              detailsFocus.current = null;
              setDetailsOpen(false);
            }
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            detailsTitle.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            const meter = resources.current?.querySelector<HTMLButtonElement>(
              `[data-resource="${detailsFocus.current}"]`,
            );
            if (meter) {
              event.preventDefault();
              meter.focus({ preventScroll: true });
            }
          }}
        >
          <DialogHeader>
            <DialogTitle ref={detailsTitle} tabIndex={-1} className="outline-none">
              Character details
            </DialogTitle>
          </DialogHeader>
          <div className={modalScrollableBodyClassName}>
            <div className="space-y-3">
              <ProfilePools />
              <ProfileLevel />
            </div>
            <section className="sector-character-timers">
              <h3 className="mb-2 font-semibold">Effects and training</h3>
              <div className="flex flex-col gap-2">
                <ProfileTimers compact />
              </div>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Rank-capped combat readings and earned masteries from the shared profile cache. */
function SectorCombatStats() {
  const { data } = useUserDataSelector((user) => {
    const capped = withCappedStats(user);
    return [
      {
        title: "Combat stats",
        stats: CombatStatNames.map((name) => ({
          label: capitalizeFirstLetter(name),
          value: capped[name] ?? 0,
          bonus: 0,
          rank: "",
        })),
      },
      {
        title: "Masteries",
        stats: MasteryNames.map((name) => ({
          label: capitalizeFirstLetter(name.replace("Mastery", "")),
          value: capped[name] ?? 0,
          bonus:
            (user.effectiveMasteries?.[name] ?? capped[name] ?? 0) -
            (capped[name] ?? 0),
          rank: getMasteryRank(user, name),
        })),
      },
    ];
  });
  return (
    <div className="player-status-grid player-status-combat">
      {data?.map(({ title, stats }) => (
        <section key={title} aria-label={title}>
          <h3>{title}</h3>
          <dl>
            {stats.map(({ label, value, bonus, rank }) => (
              <div
                key={label}
                title={`${label}${rank ? ` (${rank})` : ""}: ${value.toLocaleString()}${bonus ? ` (${bonus > 0 ? "+" : ""}${bonus.toLocaleString()} from modifiers)` : ""}`}
              >
                <dt>{label}</dt>
                <dd>
                  {value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  {bonus !== 0 && (
                    <small>
                      {" "}
                      ({bonus > 0 ? "+" : ""}
                      {bonus.toLocaleString(undefined, { maximumFractionDigits: 2 })})
                    </small>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
