"use client";

import { useAtomValue } from "jotai";
import {
  CircleDotDashed,
  Globe,
  Landmark,
  LayoutGrid,
  Map as MapIcon,
  Pin,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { VillageStructure } from "@/drizzle/schema";
import { DISMISS_HEADER_ACTIONS } from "@/hooks/useHeaderActionsFocus";
import { storyPointedIdAtom } from "@/hooks/useStoryGuidance";
import { ActivityDockButton } from "@/layout/ActivityDockButton";
import Link from "@/layout/Link";
import type { NavBarDropdownLink } from "@/libs/menus";
import { mapDialogueActiveAtom } from "@/libs/quest/missionEncounter";
import { isTravelKeyBlocked } from "@/libs/travel";
import { isTutorialActive } from "@/libs/tutorialStatus";
import {
  TravelNavigationContext,
  useBuildingLink,
} from "@/screens/travel/TravelNavigationContext";
import { getAllyStatus } from "@/utils/alliance";
import { usePublicPathname } from "@/utils/routing";
import { formatEnumLabel } from "@/utils/string";
import { NotificationList } from "./shared/LayoutNotifications";
import type { GameLayoutRenderProps } from "./shared/layoutTypes";
import { useBottomNavInset } from "./shared/MobileGameNav";

import {
  WorldShortcutEditor,
  WorldShortcutsContext,
  worldShortcutOptions,
} from "./WorldShortcuts";

type Panel = "village" | "wheel" | "pins" | "edit";

/** Number keys always follow the personal dock, even while the game wheel is open. */
export function SectorDock({
  location,
  systems,
  onRightSideBarOpenChange,
  userData,
  leftSideBarOpen,
  rightSideBarOpen,
}: Pick<
  GameLayoutRenderProps,
  | "location"
  | "systems"
  | "onRightSideBarOpenChange"
  | "userData"
  | "leftSideBarOpen"
  | "rightSideBarOpen"
>) {
  const travel = useContext(TravelNavigationContext);
  const buildingLink = useBuildingLink();
  const pathname = usePublicPathname();
  const storyTarget = useAtomValue(storyPointedIdAtom);
  const dialogueActive = useAtomValue(mapDialogueActiveAtom);
  const isGuidedVillage =
    isTutorialActive(userData) ||
    (userData?.tutorialOn !== false && storyTarget === "tutorial-village");
  const visiting = travel?.visiting;
  const relation = visiting ? getAllyStatus(userData?.village, visiting.id) : undefined;
  const label = relation ? formatEnumLabel(relation) : "Global";
  const globeLabel = visiting
    ? `${label} · ${visiting.name} · Open global map`
    : "Open global map";
  const dock = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  useBottomNavInset(dock);
  const [panel, setPanel] = useState<Panel | null>(null);
  const isWheel = panel === "wheel" || panel === "pins";
  const slots = useContext(WorldShortcutsContext)?.slots ?? [];
  const closeForSelection = () => {
    returnFocus.current = null;
    setPanel(null);
  };
  const openSearch = () => {
    closeForSelection();
    onRightSideBarOpenChange(true);
  };
  useEffect(() => {
    // Portalled menus can cover dialogue choices even while the dock itself is hidden.
    if (dialogueActive) return;
    if (pathname !== "/travel" || leftSideBarOpen || rightSideBarOpen || panel) return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.repeat || event.shiftKey || isTravelKeyBlocked(event)) return;
      const key = event.key.toLowerCase();
      const isWheelKey = key === "r";
      const isSearchKey = key === "m" || key === "/";
      if (!isWheelKey && !isSearchKey && !/^[v1-8]$/.test(key)) return;
      // Tutorial scenes and guided walks hide the dock without opening an NPC encounter.
      if (
        dock.current
          ?.closest(".sector-game")
          ?.querySelector("[data-mission-scene], [data-guided-walk]")
      )
        return;
      if (isWheelKey) setPanel("wheel");
      else if (isSearchKey) {
        // Keyboard shortcuts skip the outside press that closes map controls.
        dock.current
          ?.querySelector('[data-content-box-actions][data-expanded="true"]')
          ?.dispatchEvent(new Event(DISMISS_HEADER_ACTIONS));
        onRightSideBarOpenChange(true);
      } else {
        dock.current
          ?.querySelector<HTMLElement>(`[data-key="${key}"] :is(button,a)`)
          ?.click();
      }
      event.preventDefault();
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [
    pathname,
    dialogueActive,
    leftSideBarOpen,
    rightSideBarOpen,
    panel,
    onRightSideBarOpenChange,
  ]);

  const shortcut = (id: string, index: number) => {
    const option = worldShortcutOptions.find((o) => o.id === id);
    const system = systems?.find((s) => s.name === option?.name);
    return (
      <div
        key={id}
        className="world-slot"
        data-key={index + 1}
        style={{ "--slot": index } as React.CSSProperties}
      >
        {option ? (
          <Link
            {...buildingLink(system?.href ?? option.href)}
            id={isWheel ? undefined : `tutorial-pin-${system?.href ?? option.href}`}
            title={`${option.name} (${index + 1})`}
            aria-label={option.name}
            onClick={closeForSelection}
          >
            <option.icon aria-hidden />
            <span>{option.name}</span>
            {!!system?.notificationCount && (
              <b className="world-count">{system.notificationCount}</b>
            )}
          </Link>
        ) : (
          <ActivityDockButton label="Activity" onSelect={closeForSelection} />
        )}
      </div>
    );
  };

  return (
    <>
      <div ref={dock} className="world-dock" data-map-hud data-spotlight-panel>
        <div className="world-tools world-glass">
          <div ref={travel?.setControls} className="sector-nav-map-controls" />
          <div ref={travel?.setView} className="sector-nav-view empty:hidden" />
          <button
            type="button"
            aria-label="Shortcut wheel"
            title="Shortcut wheel (R)"
            onClick={() => setPanel("wheel")}
          >
            <CircleDotDashed />
          </button>
        </div>
        <nav className="world-pins world-glass" aria-label="Shortcuts">
          {slots.slice(0, 4).map(shortcut)}
          <div data-nav-center data-key="v">
            {travel?.returnToSector && !(location && isGuidedVillage) ? (
              <button
                type="button"
                className="world-gate"
                title="Return to sector (V)"
                onClick={travel.returnToSector}
              >
                <MapIcon aria-hidden />
                Sector
              </button>
            ) : location && (!visiting || isGuidedVillage) ? (
              <Link
                id={location.id}
                href="/village"
                aria-label="Village"
                title="Village (V)"
                data-spotlight-yields=""
                className="world-gate"
                onNavigate={(event) => {
                  // Guided lessons point at building controls on the village overview.
                  if (isGuidedVillage || !travel?.buildings?.length) return;
                  event.preventDefault();
                  setPanel("village");
                }}
              >
                <svg viewBox="0 0 52 52" fill="currentColor" aria-hidden="true">
                  <path d="M3 7Q26 13 49 7L46 13Q26 18 6 13ZM9 16H43L41 19H11ZM5 23H47V26H5Z" />
                  <path d="M13 14h5l-1 27h-7l2-4zm21 0h5l1 23 2 4h-7zM23 17h6v8h-6zM9 41h9v3H9zm25 0h9v3h-9z" />
                </svg>
                Village
              </Link>
            ) : (
              <Link
                href="/travel?view=global"
                replace={pathname === "/travel"}
                className="world-gate"
                data-relation={relation}
                title={`${globeLabel} (V)`}
                aria-label={visiting ? globeLabel : "Global map"}
              >
                <Globe aria-hidden />
                {label}
              </Link>
            )}
          </div>
          {slots.slice(4).map((id, i) => shortcut(id, i + 4))}
        </nav>
      </div>
      <Dialog
        open={!!panel}
        onOpenChange={(open) => {
          if (!open) setPanel(null);
        }}
      >
        <DialogContent
          overlayClassName="bg-black/40"
          className={isWheel ? "world-wheel" : "world-panel world-glass"}
          showCloseButton={!isWheel}
          onOpenAutoFocus={() => {
            // Keyboard shortcuts can open the same dialog from anywhere on the map.
            returnFocus.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (
              returnFocus.current?.isConnected &&
              document.activeElement === document.body
            )
              returnFocus.current.focus({ preventScroll: true });
          }}
          onKeyDown={(event) => {
            keepPanelKeys(event);
            if (
              !isWheel ||
              event.repeat ||
              event.shiftKey ||
              event.defaultPrevented ||
              event.metaKey ||
              event.ctrlKey ||
              event.altKey
            )
              return;
            if (event.key.toLowerCase() === "r") setPanel(null);
            if (/^[1-8]$/.test(event.key))
              dock.current
                ?.querySelector<HTMLElement>(`[data-key="${event.key}"] :is(button,a)`)
                ?.click();
          }}
        >
          <DialogTitle className={isWheel || panel === "edit" ? "sr-only" : ""}>
            {panel === "edit"
              ? "Edit shortcuts"
              : panel === "village"
                ? "Village"
                : "Shortcut wheel"}
          </DialogTitle>
          {isWheel && (
            <>
              {panel === "pins"
                ? slots.map(shortcut)
                : systems?.map((link, index) => (
                    <div
                      className="world-slot"
                      key={link.id}
                      style={{ "--slot": index } as React.CSSProperties}
                    >
                      <Link
                        {...buildingLink(link.href)}
                        aria-label={link.name}
                        onClick={closeForSelection}
                      >
                        {link.icon}
                        <span>{link.name}</span>
                        {!!link.notificationCount && (
                          <b className="world-count">{link.notificationCount}</b>
                        )}
                      </Link>
                    </div>
                  ))}
              <div className="world-wheel-hub">
                <button
                  type="button"
                  className="world-wheel-action"
                  onClick={openSearch}
                >
                  <Search size={14} /> Search
                </button>
                <button
                  type="button"
                  className="world-gate"
                  onClick={() => setPanel(panel === "pins" ? "wheel" : "pins")}
                >
                  {panel === "pins" ? (
                    <>
                      <LayoutGrid /> Menu
                    </>
                  ) : (
                    <>
                      <Pin /> Pins
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="world-wheel-action"
                  onClick={() => setPanel("edit")}
                >
                  <SlidersHorizontal size={14} /> Edit pins
                </button>
              </div>
            </>
          )}
          {panel === "edit" && <WorldShortcutEditor />}
          {panel === "village" && <VillageDirectory onSelect={closeForSelection} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Filter the same page list as the village overview without another server read. */
function VillageDirectory({ onSelect }: { onSelect: () => void }) {
  const travel = useContext(TravelNavigationContext);
  const buildingLink = useBuildingLink();
  const [query, setQuery] = useState("");
  const buildings =
    travel?.buildings?.filter((s) =>
      s.name.toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? [];
  return (
    <>
      <input
        type="search"
        aria-label="Find a building"
        placeholder="Find a building…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p>Choose a building to walk there and enter.</p>
      <div className="world-grid">
        {buildings.map((s) => {
          const Icon =
            worldShortcutOptions.find((o) => o.href === s.route)?.icon ?? Landmark;
          const link = buildingLink(s.route, s);
          return (
            <Link key={s.id} {...link} onClick={onSelect}>
              <Icon aria-hidden />
              <span>
                {s.name}
                {!link.onNavigate && <small>Open directly</small>}
              </span>
            </Link>
          );
        })}
        {!buildings.length && <p>No matching buildings</p>}
      </div>
      <Link href="/village" className="text-center underline" onClick={onSelect}>
        Village overview
      </Link>
    </>
  );
}

/** Search the same status-aware routes as the standard game and community menus. */
export function SectorMenu({
  links,
  notifications,
  children,
  onSelect,
}: {
  links: NavBarDropdownLink[];
  notifications: NavBarDropdownLink[];
  children: React.ReactNode;
  onSelect: () => void;
}) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const buildingLink = useBuildingLink();
  const buildings = useContext(TravelNavigationContext)?.buildings;
  const matches = (link: NavBarDropdownLink) => link.name.toLowerCase().includes(term);
  // Show grouped notices directly and keep the unread count on matching destinations.
  const notices = term
    ? notifications.filter(matches).map(({ group: _, ...notice }) => notice)
    : [];
  const results: (NavBarDropdownLink & { structure?: VillageStructure })[] = term
    ? [
        ...links.filter(
          (link) => !notices.some((n) => n.href === link.href && n.name === link.name),
        ),
        ...(buildings ?? []).map((s) => ({
          name: s.name,
          href: s.route,
          structure: s,
          icon: <Landmark />,
        })),
      ].filter(matches)
    : [];
  return (
    <>
      <input
        className="mb-3 w-full rounded-md border p-2"
        aria-label="Search menu"
        type="search"
        placeholder="Search menu…"
        onKeyDown={keepPanelKeys}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {term ? (
        <div className="grid gap-1" data-spotlight-panel>
          <NotificationList
            notifications={notices}
            layout="mobile"
            onNavigate={onSelect}
          />
          {results.map((l) => (
            <Link
              className="hover:bg-muted flex items-center gap-2 rounded-md border p-2"
              key={l.structure?.id ?? l.name + l.href}
              id={l.id}
              {...buildingLink(l.href, l.structure)}
              onClick={onSelect}
            >
              {l.icon}
              {l.name}
            </Link>
          ))}
          {!results.length && !notices.length && <p>No results</p>}
        </div>
      ) : (
        children
      )}
    </>
  );
}

/** Keep typing and navigation out of window-level game shortcuts without cancelling native input. */
function keepPanelKeys(event: React.KeyboardEvent) {
  if (event.key !== "Escape") event.stopPropagation();
}
