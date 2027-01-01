"use client";

import { RotateCcw, Settings2 } from "lucide-react";
import React from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SortableList } from "@/components/ui/sortable-list";
import type { CombatPreferences } from "@/hooks/combat";
import {
  COMBAT_LAYOUT_COMPONENTS,
  type CombatLayoutComponentId,
  DEFAULT_LAYOUT_ORDER,
} from "@/hooks/combat";
import {
  GameSettingsContent,
  type GameSettingsUser,
  SettingsToggle,
} from "@/layout/GameSettings";
import { useUserInfo } from "@/utils/UserContext";

/** Live and replay settings share the game menu with context-specific battle controls. */
export const UserCombatSettings: React.FC<UserCombatSettingsProps> = ({
  userData,
  world = false,
  ...props
}) => {
  const { updateUser } = useUserInfo();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Open combat settings"
          className="h-10 w-10"
        >
          <Settings2 className="h-5 w-5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Combat settings"
        collisionPadding={8}
        className={`flex max-h-[min(80dvh,var(--radix-popover-content-available-height))] w-[min(30rem,calc(100vw-2rem))] flex-col ${world ? "scene-details world-preview world-glass" : ""}`}
        sideOffset={8}
      >
        <GameSettingsContent
          userData={userData}
          updateUser={updateUser}
          battle={<BattleSettings {...props} world={world} />}
        />
      </PopoverContent>
    </Popover>
  );
};

const BattleSettings = ({
  config,
  autoCombatControl,
  supportsBattleFocus = true,
  spectator = false,
  world,
}: Omit<UserCombatSettingsProps, "userData">) => {
  const resourceBarsId = React.useId();
  const battleFocus = supportsBattleFocus && config.battleFocus;
  const embedded = !world && !battleFocus;
  const isHiddenPanel = (id: CombatLayoutComponentId) =>
    (id === "timeline" && !config.showTimeline) ||
    (id === "battlelog" && !config.showBattleLog);

  return (
    <div className="space-y-2 pt-2">
      {autoCombatControl}
      <div className="divide-border/50 divide-y">
        <div className="flex items-center justify-between gap-3 pb-2">
          <div>
            <Label htmlFor={resourceBarsId} className="text-sm">
              Resource bars
            </Label>
            <p
              id={`${resourceBarsId}-description`}
              className="text-muted-foreground text-xs"
            >
              HP, chakra and stamina
            </p>
          </div>
          <Select
            value={config.resourceBarsVisibility}
            onValueChange={(value) => {
              if (value === "mobile-only" || value === "on" || value === "off")
                config.setResourceBarsVisibility(value);
            }}
          >
            <SelectTrigger
              className="w-36 shrink-0"
              id={resourceBarsId}
              aria-describedby={`${resourceBarsId}-description`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="mobile-only">Mobile only</SelectItem>
              <SelectItem value="on">On</SelectItem>
              <SelectItem value="off">Off</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <SettingsToggle
          label="Grid numbers"
          description="Coordinates on the battlefield"
          checked={config.showGridNumbers}
          onCheckedChange={config.toggleGridNumbers}
        />
        <SettingsToggle
          label="Hex outlines"
          description="Dark borders around battlefield tiles"
          checked={config.showHexOutlines}
          onCheckedChange={config.toggleHexOutlines}
        />
        {!spectator && (
          <SettingsToggle
            label="Small action icons"
            description={
              battleFocus
                ? "Fit more icons per row"
                : "Hide labels and fit more per row"
            }
            checked={config.useSmallActions}
            onCheckedChange={config.toggleSmallActions}
          />
        )}
        {!spectator && (
          <SettingsToggle
            label="Aggro meters"
            description="Show who NPCs are targeting"
            checked={config.showAggro}
            onCheckedChange={config.toggleAggro}
          />
        )}
      </div>
      {!spectator && (
        <div className="border-t pt-3">
          <p className="text-sm font-semibold">Battle layout</p>
          <div className="divide-border/50 divide-y">
            {supportsBattleFocus && (
              <SettingsToggle
                label="Battle focus"
                description="Compact actions, log and timeline"
                checked={battleFocus}
                onCheckedChange={config.setBattleFocus}
              />
            )}
            {/* Focus always exposes history; desktop can swap it with the actions. */}
            {battleFocus && (
              <div className="hidden lg:block">
                <SettingsToggle
                  label="Swap actions and log"
                  description="Put the log below the field and actions beside it"
                  checked={config.swapFocusPanels}
                  onCheckedChange={config.setSwapFocusPanels}
                />
              </div>
            )}
            {embedded && (
              <>
                <SettingsToggle
                  label="Show battle log"
                  description="Combat history below the field"
                  checked={config.showBattleLog}
                  onCheckedChange={config.toggleBattleLog}
                />
                <SettingsToggle
                  label="Show timeline"
                  description="Recent actions in the battle"
                  checked={config.showTimeline}
                  onCheckedChange={config.toggleTimeline}
                />
              </>
            )}
            <SettingsToggle
              label="Show basic actions"
              description="Include basic actions in the timeline"
              checked={config.showBasicActions}
              disabled={embedded && !config.showTimeline}
              onCheckedChange={config.toggleBasicActions}
            />
            {embedded && (
              <SettingsToggle
                label="Use tabs"
                description="Group actions, timeline and log in tabs"
                checked={config.useTabs}
                onCheckedChange={config.toggleUseTabs}
              />
            )}
          </div>
          {embedded && (
            <div className="space-y-2 border-t pt-3">
              <div className="flex min-h-8 items-center justify-between gap-2">
                <p className="text-sm font-medium">Panel order</p>
                {JSON.stringify(config.layoutOrder) !==
                  JSON.stringify(DEFAULT_LAYOUT_ORDER) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 text-xs"
                    onClick={config.resetLayoutOrder}
                  >
                    <RotateCcw className="mr-1 h-3 w-3" />
                    Reset
                  </Button>
                )}
              </div>
              <SortableList
                items={config.layoutOrder
                  .filter((id) => !isHiddenPanel(id))
                  .map((id) => ({
                    id,
                    label:
                      COMBAT_LAYOUT_COMPONENTS.find((component) => component.id === id)
                        ?.label ?? id,
                  }))}
                onReorder={(items) => {
                  const reorderedIds = items.map(
                    (item) => item.id as CombatLayoutComponentId,
                  );
                  // Hidden panels retain their relative order until shown again.
                  const hiddenIds = config.layoutOrder.filter(isHiddenPanel);
                  config.setLayoutOrder([...reorderedIds, ...hiddenIds]);
                }}
                itemClassName="py-1.5"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface UserCombatSettingsProps {
  config: CombatPreferences;
  /** Recorded viewers expose graphics and audio without live action or panel controls. */
  spectator?: boolean;
  world?: boolean;
  /** Embedded viewers keep their layout controls without changing the saved live preference. */
  supportsBattleFocus?: boolean;
  /** The page owns the mutation and checks whether the battle permits switching control. */
  autoCombatControl?: React.ReactNode;
  userData?: GameSettingsUser | null;
}
