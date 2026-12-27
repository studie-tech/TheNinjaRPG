"use client";

import { useAtomValue } from "jotai";
import { ChevronDown, Minimize2, Swords } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePortalContainer } from "@/components/ui/portal-container";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCombatInspection } from "@/hooks/useCombatInspection";
import { useEffectivePools } from "@/hooks/useEffectivePools";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { ArenaMeter, ArenaStatus } from "@/layout/ArenaStatus";
import AvatarImage from "@/layout/Avatar";
import { BattleUserTraits } from "@/layout/BattleUserTraits";
import { CombatInspectionPicker } from "@/layout/CombatInspectionPicker";
import { FighterEffects } from "@/layout/FighterEffects";
import StatusBar from "@/layout/StatusBar";
import {
  fighterEffectLabel,
  fighterEffects,
  isLiveDisplayEffect,
} from "@/libs/combat/fighterEffects";
import type { BattleState, ReturnedUserState } from "@/libs/combat/types";
import { cn } from "@/libs/shadui";
import { combatPresentedBattleAtom, useUserInfo } from "@/utils/UserContext";

/**
 * Inset battle dialog with fighters, actions and history above the game layout.
 * Desktop panels fit the viewport; phones scroll when the field and usable action
 * space need more height. Non-modal Radix behavior keeps the external chat and
 * tutorial portals usable; covered layout branches remain inert.
 * Raised layout siblings opt into keyboard access with data-battle-focus-layer.
 */
export function BattleFocusView({
  battle: liveBattle,
  controlledActorId,
  sessionUserId,
  swapFocusPanels = false,
  renderTimer,
  field,
  fieldRatio,
  dock,
  autoControl,
  log,
  timeline,
  onShowLayout,
}: BattleFocusViewProps) {
  const presentedBattle = useAtomValue(combatPresentedBattleAtom);
  const isPresentingLive = presentedBattle?.id === liveBattle?.id;
  const battle = isPresentingLive ? (presentedBattle ?? liveBattle) : liveBattle;
  const me = battle?.usersState.find((user) => user.userId === controlledActorId);
  // Keep sidebars and inspection anchored to the viewer's own team even while puppeting an opponent.
  const viewer =
    battle?.usersState.find(
      (user) => user.userId === (sessionUserId ?? controlledActorId),
    ) ?? me;
  const viewerId = viewer?.userId ?? sessionUserId ?? controlledActorId;
  const { selectedUser } = useCombatInspection(battle, viewerId);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const [viewElement, setViewElement] = useState<HTMLDivElement | null>(null);
  const portalContainer = usePortalContainer();
  const exitButtonRef = useRef<HTMLButtonElement>(null);

  // The page behind stays put while the battle covers it.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    if (!viewElement) return;
    const covered = new Set<HTMLElement>();
    const restore = () => {
      for (const element of covered) element.removeAttribute("inert");
      covered.clear();
    };

    // A modal focus trap would exclude the visible chat and tutorial siblings.
    // Inert only covered branches, keeping Radix portals and live feedback usable.
    // This stays separate from Radix's aria-hidden bookkeeping so dialog cleanup
    // cannot retain an inert attribute on the layout.
    const isolateBattle = () => {
      restore();
      const layers = new Set<Element>([
        viewElement,
        ...document.body.querySelectorAll(
          "[data-battle-focus-layer], :is(body, [data-sector-screen-viewport]) > [data-state], [data-radix-popper-content-wrapper], [data-sonner-toaster]",
        ),
      ]);
      const ancestors = new Set<Element>();
      for (const layer of layers) {
        for (let parent = layer.parentElement; parent; parent = parent.parentElement) {
          ancestors.add(parent);
        }
      }
      const cover = (parent: Element) => {
        for (const child of parent.children) {
          if (layers.has(child)) continue;
          if (ancestors.has(child)) cover(child);
          else if (child instanceof HTMLElement && !child.hasAttribute("inert")) {
            child.setAttribute("inert", "");
            covered.add(child);
          }
        }
      };
      cover(document.body);
    };

    isolateBattle();
    exitButtonRef.current?.focus({ preventScroll: true });
    const observer = new MutationObserver(isolateBattle);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-battle-focus-layer"],
    });
    return () => {
      observer.disconnect();
      restore();
    };
  }, [viewElement]);

  const fighters = sideFighters(battle?.usersState ?? [], controlledActorId);
  const allies = viewer
    ? fighters.filter((user) => user.direction === viewer.direction)
    : [];
  const enemies = viewer
    ? fighters.filter((user) => user.direction !== viewer.direction)
    : [];

  const exitButton = (
    <Button
      ref={exitButtonRef}
      type="button"
      variant="outline"
      size="icon"
      className="h-10 w-10"
      aria-label="Show layout"
      onClick={onShowLayout}
      title="Show the game layout around the battle"
    >
      <Minimize2 className="h-5 w-5" aria-hidden />
    </Button>
  );

  const panels = (
    <Tabs defaultValue="log" className="flex min-h-0 flex-1 flex-col">
      <TabsList className="grid w-full shrink-0 grid-cols-2">
        <TabsTrigger value="log" className="text-[12px]">
          Battle log
        </TabsTrigger>
        <TabsTrigger value="timeline" className="text-[12px]">
          Timeline
        </TabsTrigger>
      </TabsList>
      <TabsContent value="log" className="mt-[6px] min-h-0 flex-1 overflow-y-auto">
        {log}
      </TabsContent>
      <TabsContent value="timeline" className="mt-[6px] min-h-0 flex-1 overflow-y-auto">
        {timeline}
      </TabsContent>
    </Tabs>
  );

  const fieldBox = (
    // Size the battlefield to whichever runs out first: width or height. The box itself is as
    // tall as the field at full width and shrinks on short screens, so the actions follow the
    // field directly instead of after a band of spare height.
    <div
      className={cn(
        "@container/field [container-type:size] flex min-h-0 items-start justify-center",
        fieldRatio === undefined ? "flex-1" : "shrink grow-0",
      )}
      style={
        fieldRatio === undefined
          ? undefined
          : { flexBasis: `calc(100cqw * ${fieldRatio})` }
      }
    >
      <div
        className={cn("w-full", fieldRatio === undefined && "h-full overflow-y-auto")}
        style={
          fieldRatio === undefined
            ? undefined
            : { width: `min(100cqw, calc(100cqh / ${fieldRatio}))` }
        }
      >
        {field}
      </div>
    </div>
  );

  const view = isDesktop ? (
    <div className="grid h-full grid-cols-[minmax(200px,250px)_minmax(0,1fr)_minmax(220px,290px)] gap-[10px] p-[10px]">
      <aside
        aria-label="Your side"
        className="flex min-h-0 flex-col gap-[8px] overflow-y-auto overscroll-contain"
      >
        {allies.map((user) => (
          <FighterCard
            key={user.userId}
            battle={battle}
            user={user}
            isPrimary={user.userId === controlledActorId}
          />
        ))}
        {autoControl}
      </aside>
      <main
        aria-label="Battle"
        className="@container/battle [container-type:inline-size] flex min-h-0 min-w-0 flex-col gap-[8px]"
      >
        <div className="shrink-0">{renderTimer(exitButton)}</div>
        {fieldBox}
        <section
          aria-label={swapFocusPanels ? "Battle history" : "Battle actions"}
          className={cn(
            "min-h-0 shrink-0",
            swapFocusPanels
              ? "flex h-[30%] max-h-[240px] flex-col"
              : "max-h-[42%] overflow-y-auto overscroll-contain",
          )}
        >
          {swapFocusPanels ? panels : dock}
        </section>
      </main>
      <aside
        aria-label={
          swapFocusPanels ? "Characters and actions" : "Characters and battle log"
        }
        className="flex min-h-0 flex-col gap-[8px]"
      >
        <div className="flex max-h-[55%] shrink-0 flex-col gap-[8px] overflow-y-auto overscroll-contain">
          {battle && <CombatInspectionPicker battle={battle} viewerId={viewerId} />}
          {selectedUser && (
            <FighterCard battle={battle} user={selectedUser} isPrimary />
          )}
          {enemies
            .filter((user) => user.userId !== selectedUser?.userId)
            .map((user) => (
              <FighterCard
                key={user.userId}
                battle={battle}
                user={user}
                isPrimary={false}
              />
            ))}
        </div>
        <section
          aria-label={swapFocusPanels ? "Battle actions" : "Battle history"}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
        >
          {swapFocusPanels ? dock : panels}
        </section>
      </aside>
    </div>
  ) : (
    <div className="flex h-full flex-col gap-[6px] overflow-y-auto overscroll-contain p-[6px]">
      <div className="shrink-0">{renderTimer(exitButton)}</div>
      {battle && <CombatInspectionPicker battle={battle} viewerId={viewerId} />}
      <div
        className={cn(
          "grid shrink-0 gap-[6px]",
          me && selectedUser && me.userId !== selectedUser.userId
            ? "grid-cols-2"
            : "grid-cols-1",
        )}
      >
        {me && me.userId !== selectedUser?.userId && (
          <FighterCard battle={battle} user={me} compact />
        )}
        {selectedUser && <FighterCard battle={battle} user={selectedUser} />}
      </div>
      {/* A long effect list inside either phone card stretches both above the field. */}
      {battle && selectedUser && (
        <details className="bg-card text-card-foreground shrink-0 rounded-lg border px-3">
          <summary className="cursor-pointer py-3 text-sm font-semibold wrap-anywhere">
            Effects · {selectedUser.username}
          </summary>
          <div className="pb-2">
            <FighterEffects
              key={selectedUser.userId}
              battle={battle}
              user={selectedUser}
            />
          </div>
        </details>
      )}
      {/* Limit the field's height without distorting its grid on short screens. */}
      <div className="shrink-0">
        <div
          className={cn(
            "mx-auto w-full",
            fieldRatio === undefined && "max-h-[50dvh] overflow-y-auto",
          )}
          style={
            fieldRatio === undefined
              ? undefined
              : { maxWidth: `calc(50dvh / ${fieldRatio})` }
          }
        >
          {field}
        </div>
      </div>
      <Tabs
        defaultValue="actions"
        className="flex min-h-[12rem] flex-1 shrink-0 flex-col"
      >
        <TabsList className="grid w-full shrink-0 grid-cols-3">
          <TabsTrigger
            value="actions"
            data-combat-actions-tab
            className="gap-[4px] text-[12px]"
          >
            <Swords className="h-[14px] w-[14px]" aria-hidden />
            Actions
          </TabsTrigger>
          <TabsTrigger value="log" className="text-[12px]">
            Log
          </TabsTrigger>
          <TabsTrigger value="timeline" className="text-[12px]">
            Timeline
          </TabsTrigger>
        </TabsList>
        <TabsContent
          value="actions"
          className="mt-[6px] min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {dock}
          {autoControl && <div className="mt-[6px]">{autoControl}</div>}
        </TabsContent>
        <TabsContent value="log" className="mt-[6px] min-h-0 flex-1 overflow-y-auto">
          {log}
        </TabsContent>
        <TabsContent
          value="timeline"
          className="mt-[6px] min-h-0 flex-1 overflow-y-auto"
        >
          {timeline}
        </TabsContent>
      </Tabs>
    </div>
  );

  return (
    <Dialog open modal={false} onOpenChange={(open) => !open && onShowLayout()}>
      <DialogPortal container={portalContainer}>
        {/* Radix omits its backdrop for non-modal roots. */}
        <div
          data-battle-focus-layer
          data-battle-focus-backdrop
          aria-hidden="true"
          className="fixed inset-0 z-50 bg-black/60"
        />
      </DialogPortal>
      <DialogContent
        ref={setViewElement}
        data-battle-focus-dialog
        showCloseButton={false}
        aria-describedby={undefined}
        className="flex h-[99%] max-h-none min-w-[99%] flex-col gap-0 overflow-hidden rounded-lg p-0"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          // Only the backdrop dismisses; chat, toasts and tutorials keep the battle open.
          if (
            !(event.target instanceof Element) ||
            !event.target.closest("[data-battle-focus-backdrop]")
          ) {
            event.preventDefault();
          }
        }}
      >
        <DialogTitle className="sr-only">Battle focus</DialogTitle>
        <section aria-label="Battle" className="min-h-0 flex-1">
          {view}
        </section>
      </DialogContent>
    </Dialog>
  );
}

/** A piloted summon needs its own pools alongside the regular fighters. */
const sideFighters = (users: ReturnedUserState[], controlledActorId?: string) =>
  users.filter((user) => !user.isSummon || user.userId === controlledActorId);

/** Side lists follow the displayed playback frame and the viewer's team, even during puppet control. */
export function BattleSides({
  live,
  viewerId,
  controlledActorId,
}: {
  live: NonNullable<BattleState["battle"]>;
  viewerId?: string;
  controlledActorId?: string;
}) {
  const frame = useAtomValue(combatPresentedBattleAtom);
  const battle = frame?.id === live.id ? frame : live;
  const viewer = battle.usersState.find((u) => u.userId === viewerId);
  if (!viewer) return null;
  return (
    <BattleTeams
      battle={battle}
      fighters={sideFighters(battle.usersState, controlledActorId)}
      allyDirection={viewer.direction}
    />
  );
}

/** Replay frames supply their own visible roster and public details, independent of live combat state. */
export function BattleTeams({
  battle,
  fighters,
  allyDirection,
  renderDetails,
}: {
  battle: NonNullable<BattleState["battle"]>;
  fighters: ReturnedUserState[];
  allyDirection?: ReturnedUserState["direction"];
  renderDetails?: (user: ReturnedUserState) => ReactNode;
}) {
  return (
    <>
      {[true, false].map((left) => (
        <aside
          data-map-hud
          key={String(left)}
          className={left ? "battle-team battle-allies" : "battle-team battle-enemies"}
          aria-label={
            allyDirection
              ? left
                ? "Allies"
                : "Opponents"
              : left
                ? "Blue side"
                : "Red side"
          }
        >
          {fighters
            .filter((u) => (u.direction === (allyDirection ?? "left")) === left)
            .map((user) => (
              <FighterCard
                key={user.userId}
                user={user}
                battle={battle}
                field
                renderDetails={renderDetails}
              />
            ))}
        </aside>
      ))}
    </>
  );
}

/** One combatant: portrait, name, pools and (for main fighters) active effects. */
function FighterCard({
  battle,
  user,
  isPrimary,
  compact,
  extra = 0,
  field,
  renderDetails,
}: {
  battle: BattleState["battle"];
  user: ReturnedUserState;
  isPrimary?: boolean;
  compact?: boolean;
  extra?: number;
  field?: boolean;
  renderDetails?: (user: ReturnedUserState) => ReactNode;
}) {
  const { timeDiff } = useUserInfo();
  const [expanded, setExpanded] = useState(false);
  const pools = useEffectivePools({
    battleUser: user,
    usersEffects: battle?.usersEffects,
  });
  const isOut = user.curHealth <= 0 || user.fledBattle || user.leftBattle;
  const bars = [
    {
      key: "hp",
      title: "HP",
      tooltip: "Health",
      color: "bg-red-500",
      cur: pools.curHealth,
      max: pools.maxHealth,
    },
    {
      key: "cp",
      title: "CP",
      tooltip: "Chakra",
      color: "bg-blue-500",
      cur: pools.curChakra,
      max: pools.maxChakra,
    },
    {
      key: "sp",
      title: "SP",
      tooltip: "Stamina",
      color: "bg-green-500",
      cur: pools.curStamina,
      max: pools.maxStamina,
    },
  ] as const;

  if (field && battle) {
    const { active } = fighterEffects(
      battle.usersEffects.filter(isLiveDisplayEffect),
      user.userId,
    );
    const effects = [...active.debuffs, ...active.buffs, ...active.other];
    return (
      <details
        className="world-glass fighter-status"
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary className="cursor-pointer list-none" title="Inspect stats and effects">
          <ArenaStatus
            player={user}
            extra={
              <>
                {effects.length > 0 && <span>{effects.length} FX</span>}
                <ChevronDown className="size-4 shrink-0" />
              </>
            }
          >
            {isOut ? (
              <span>
                {user.fledBattle ? "Fled" : user.leftBattle ? "Left" : "Defeated"}
              </span>
            ) : (
              bars.map((bar) => (
                <ArenaMeter
                  key={bar.key}
                  label={bar.tooltip}
                  color={bar.color}
                  value={bar.cur}
                  max={bar.max}
                />
              ))
            )}
          </ArenaStatus>
          {effects.length > 0 && (
            <span className="fighter-conditions">
              {effects.slice(0, 3).map((effect, index) => (
                <span
                  key={effect.id}
                  title={fighterEffectLabel(effect)}
                  data-harmful={index < active.debuffs.length || undefined}
                >
                  {fighterEffectLabel(effect)}
                </span>
              ))}
            </span>
          )}
        </summary>
        {expanded && (
          <>
            {!isOut && (
              <dl className="fighter-pools">
                {bars.map((bar) => (
                  <div className="flex justify-between gap-1" key={bar.key}>
                    <dt>{bar.tooltip}</dt>
                    <dd>
                      {Math.round(bar.cur)} / {bar.max}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {renderDetails ? (
              renderDetails(user)
            ) : (
              <>
                {" "}
                <BattleUserTraits
                  battle={battle}
                  battleUser={user}
                  className="my-2 text-sm"
                  iconClassName="mr-1 size-4"
                />
                <FighterEffects battle={battle} user={user} />{" "}
              </>
            )}
          </>
        )}
      </details>
    );
  }

  return (
    <section
      aria-label={user.username}
      className={cn(
        "bg-card text-card-foreground rounded-lg border p-[8px] shadow-sm",
        isOut && "opacity-50",
      )}
    >
      <div className="flex items-center gap-[8px]">
        <div className="h-[36px] w-[36px] shrink-0 overflow-hidden rounded-md">
          <AvatarImage href={user.avatar} alt={user.username} size={36} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold">
            {user.username}
            {extra > 0 && (
              <span className="text-muted-foreground ml-[4px] text-[11px] font-normal">
                +{extra} more
              </span>
            )}
          </p>
          {isOut && (
            <p className="text-muted-foreground truncate text-[11px]">
              {user.fledBattle
                ? "Fled"
                : user.leftBattle
                  ? "Left the battle"
                  : "Defeated"}
            </p>
          )}
        </div>
      </div>
      {battle && (
        <BattleUserTraits
          battle={battle}
          battleUser={user}
          className="mt-[4px] text-[11px]"
          iconClassName="mr-[4px] h-[14px] w-[14px]"
        />
      )}
      <div className="mt-[4px] text-[11px] [&_p]:text-[11px]">
        {bars
          .filter((bar) => !compact || bar.key !== "sp")
          .map((bar) => (
            <StatusBar
              key={`${bar.key}-${bar.cur}-${bar.max}`}
              title={bar.title}
              tooltip={bar.tooltip}
              color={bar.color}
              showText={true}
              lastRegenAt={user.regenAt}
              regen={0}
              status={"AWAKE"}
              current={bar.cur}
              total={bar.max}
              timeDiff={timeDiff}
            />
          ))}
      </div>
      {isPrimary && battle?.usersEffects && (
        <div className="mt-[6px] text-[12px]">
          <FighterEffects key={user.userId} battle={battle} user={user} />
        </div>
      )}
    </section>
  );
}

interface BattleFocusViewProps {
  battle: BattleState["battle"];
  controlledActorId?: string;
  sessionUserId?: string;
  /** Desktop preference: history below the field and actions below the opponents. */
  swapFocusPanels?: boolean;
  /** Places the focus exit beside the timer's other controls. */
  renderTimer: (exitButton: ReactNode) => ReactNode;
  field: ReactNode;
  /** Height per width of the battlefield; undefined while results replace it. */
  fieldRatio?: number;
  dock: ReactNode;
  autoControl?: ReactNode;
  log: ReactNode;
  timeline: ReactNode;
  onShowLayout: () => void;
}
