"use client";

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  EllipsisVertical,
  Pencil,
  Trash2,
  Unlink,
} from "lucide-react";
import type React from "react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { describeAction, describeConditions } from "@/libs/ai/ruleText";
import { cn } from "@/libs/shadui";
import type { AiRuleType } from "@/validators/ai";

/**
 * The custom rules in priority order, numbered, with consecutive rules of a group under
 * the group's heading. A rule opens its editor below it; its menu moves or deletes it.
 */
export const RuleList: React.FC<RuleListProps> = (props) => {
  const { rules } = props;
  return (
    <ol
      aria-label="Rules"
      // The header or a notice above already sets the list apart.
      className="flex flex-col [&>li:first-child]:border-t-0 [&>li:first-child>:first-child]:border-t-0"
    >
      {segments(rules).flatMap((segment) =>
        segment.group ? (
          <li
            key={`group-${segment.group.id}-${segment.occurrence}`}
            className="flex flex-col"
          >
            <GroupHeading
              group={segment.group}
              canEdit={props.canEdit}
              isCollapsed={props.collapsedGroups.includes(segment.group.id)}
              isContinued={segment.occurrence > 0}
              numbers={[segment.start + 1, segment.start + segment.rules.length]}
              onToggle={props.onToggleGroup}
              onChange={props.onChangeGroup}
              onUngroup={props.onUngroup}
            />
            <ol
              aria-label={segment.group.name.trim() || "Unnamed group"}
              hidden={props.collapsedGroups.includes(segment.group.id)}
              // A line beside the group's rules shows where the group ends.
              className="border-primary/50 mb-2 ml-4 border-l-2 dark:border-amber-200/50"
            >
              {segment.rules.map((rule, offset) => (
                <RuleRow
                  key={rule.id}
                  {...props}
                  rule={rule}
                  index={segment.start + offset}
                />
              ))}
            </ol>
          </li>
        ) : (
          segment.rules.map((rule, offset) => (
            <RuleRow
              key={rule.id}
              {...props}
              rule={rule}
              index={segment.start + offset}
            />
          ))
        ),
      )}
    </ol>
  );
};

/** The fixed fallback rules, folded into one line that opens a read-only list. */
export const FallbackRules: React.FC<{
  rules: AiRuleType[];
  nameOf: (id: string) => string | undefined;
  className?: string;
}> = ({ rules, nameOf, className }) => {
  const [isOpen, setIsOpen] = useState(false);
  if (rules.length === 0) return null;
  return (
    <div className={cn("border-primary/10 border-t px-4 py-2", className)}>
      <button
        type="button"
        aria-expanded={isOpen}
        className="text-muted-foreground focus-visible:ring-ring flex min-h-[44px] w-full items-center gap-3 rounded-md text-left text-sm focus-visible:ring-2 focus-visible:outline-none"
        onClick={() => setIsOpen(!isOpen)}
      >
        <RuleNumber muted>+{rules.length}</RuleNumber>
        <span className="grow">
          If no rule above can act, {rules.length} fixed fallback rules move towards an
          opponent and attack with the strongest damage action.
        </span>
        {isOpen ? (
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        )}
      </button>
      {isOpen && (
        <ReadOnlyRules
          rules={rules}
          nameOf={nameOf}
          label="Fallback rule"
          className="pt-2 pb-2 pl-[44px]"
        />
      )}
    </div>
  );
};

/** Rules shown as plain sentences that cannot be changed here. */
export const ReadOnlyRules: React.FC<{
  rules: AiRuleType[];
  nameOf: (id: string) => string | undefined;
  /** Spoken before each rule's number. */
  label: string;
  className?: string;
}> = ({ rules, nameOf, label, className }) => (
  <ol className={cn("flex flex-col gap-3 text-sm", className)}>
    {rules.map((rule, index) => (
      <li key={rule.id ?? index} className="flex items-start gap-3">
        <RuleNumber muted>{index + 1}</RuleNumber>
        <span className="min-w-0">
          <span className="sr-only">
            {label} {index + 1}:{" "}
          </span>
          <span className="text-muted-foreground block">
            {describeConditions(rule)}
          </span>
          <span className="block">{describeAction(rule.action, nameOf)}</span>
        </span>
      </li>
    ))}
  </ol>
);

/** A slim group heading that folds its rules, with the group's note below its name. */
const GroupHeading: React.FC<{
  group: NonNullable<AiRuleType["group"]>;
  canEdit: boolean;
  isCollapsed: boolean;
  /** A later heading of the same group, after rules outside it. */
  isContinued: boolean;
  /** The first and last number of the rules under this heading. */
  numbers: [number, number];
  onToggle: (id: string) => void;
  onChange: (id: string, field: "name" | "note", value: string) => void;
  onUngroup: (id: string) => void;
}> = (props) => {
  const { group, canEdit, isCollapsed, onToggle, onChange, onUngroup } = props;
  const [isEditing, setIsEditing] = useState(false);
  const [first, last] = props.numbers;
  const nameId = useId();
  const noteId = useId();
  const nameAlertId = useId();
  const isNameEmpty = !group.name.trim();
  // Headings of one group fold, rename and ungroup together, so later ones say they continue it.
  const name = `${group.name.trim() || "Unnamed group"}${props.isContinued ? " (continued)" : ""}`;
  return (
    <div className="border-primary/10 flex items-center gap-1 border-t px-2 py-1">
      <button
        type="button"
        aria-expanded={!isCollapsed}
        className="focus-visible:ring-ring flex min-h-[44px] min-w-0 grow items-center gap-2 rounded-md px-2 py-2 text-left focus-visible:ring-2 focus-visible:outline-none"
        onClick={() => onToggle(group.id)}
      >
        {isCollapsed ? (
          <ChevronRight
            className="text-primary h-4 w-4 shrink-0 dark:text-amber-200"
            aria-hidden
          />
        ) : (
          <ChevronDown
            className="text-primary h-4 w-4 shrink-0 dark:text-amber-200"
            aria-hidden
          />
        )}
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className="text-primary block text-sm font-semibold dark:text-amber-200">
            {name}
            {/* Folded rules leave a gap in the numbers; the heading says what it hides. */}
            {isCollapsed && (
              <span className="text-muted-foreground font-normal">
                {first === last ? ` · rule ${first}` : ` · rules ${first}–${last}`}
              </span>
            )}
          </span>
          {group.note && (
            <span className="text-muted-foreground block text-xs whitespace-pre-line">
              {group.note}
            </span>
          )}
        </span>
      </button>
      {canEdit && (
        <>
          <Popover open={isEditing} onOpenChange={setIsEditing}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-[44px] shrink-0 focus-visible:ring-2"
                aria-label={`Edit group ${name}`}
                data-unnamed-group={isNameEmpty || undefined}
              >
                <Pencil className="h-4 w-4" aria-hidden />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              aria-label={`Edit group ${name}`}
              className="flex w-72 flex-col gap-2"
            >
              <Label htmlFor={nameId}>Group name</Label>
              <Input
                id={nameId}
                aria-invalid={isNameEmpty || undefined}
                aria-describedby={isNameEmpty ? nameAlertId : undefined}
                // As the note box below: on phones the text stays large enough not to zoom.
                className="min-h-[44px] focus-visible:ring-2 max-md:text-[max(16px,1em)]"
                value={group.name}
                maxLength={100}
                onChange={(event) => onChange(group.id, "name", event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") setIsEditing(false);
                }}
              />
              {isNameEmpty && (
                <p
                  id={nameAlertId}
                  role="alert"
                  className="text-sm text-red-700 dark:text-red-300"
                >
                  Give the group a name to save it.
                </p>
              )}
              <p className="text-foreground/80 text-sm">
                Groups only organize rules; the rules' order in the list still sets
                priority.
              </p>
              <Label htmlFor={noteId}>Group note</Label>
              <Textarea
                id={noteId}
                className="focus-visible:ring-2"
                value={group.note}
                maxLength={1000}
                rows={3}
                onChange={(event) => onChange(group.id, "note", event.target.value)}
              />
              <Button
                className="min-h-[44px] min-w-[44px] self-end px-4 focus-visible:ring-2 focus-visible:ring-offset-2"
                onClick={() => setIsEditing(false)}
              >
                Done
              </Button>
            </PopoverContent>
          </Popover>
          <Button
            variant="ghost"
            size="icon"
            className="size-[44px] shrink-0 focus-visible:ring-2"
            aria-label={`Ungroup ${name}`}
            title="Ungroup, keeping its rules"
            onClick={() => onUngroup(group.id)}
          >
            <Unlink className="h-4 w-4" aria-hidden />
          </Button>
        </>
      )}
    </div>
  );
};

/** A rule as two plain lines that open its editor, with a menu to move or delete it. */
const RuleRow: React.FC<RuleListProps & { rule: AiRuleType; index: number }> = (
  props,
) => {
  const { rule, index } = props;
  const isOpen = props.openId === rule.id;
  const isUnequipped = props.isUnequipped?.(rule) ?? false;
  return (
    <li
      // A rule scrolled into view keeps its editor clear of the floating save bar, and its top
      // clear of the toast a phone shows above it.
      className={cn(
        "border-primary/10 scroll-mt-[96px] scroll-mb-[calc(var(--game-bottom-nav-h,0px)+8rem)] border-t",
        isOpen && "bg-popover/40",
      )}
    >
      <div className="flex items-start gap-1 py-1 pr-2 pl-4">
        <button
          type="button"
          aria-expanded={isOpen}
          data-rule-id={rule.id}
          className="focus-visible:ring-ring flex min-h-[44px] min-w-0 grow items-start gap-3 rounded-md py-2 text-left focus-visible:ring-2 focus-visible:outline-none"
          onClick={() => props.onToggleOpen(rule.id ?? "")}
        >
          <RuleNumber>{index + 1}</RuleNumber>
          <span className="min-w-0 grow">
            <span className="sr-only">Rule {index + 1}: </span>
            <span className="text-muted-foreground block text-sm">
              {describeConditions(rule)}
            </span>
            <span className="block text-base font-medium">
              {describeAction(rule.action, props.nameOf)}
              {/* A space keeps the tag apart from the action in the rule's name. */}
              {isUnequipped && " "}
              {isUnequipped && (
                <span className="ml-1 inline-block rounded bg-amber-200/70 px-1.5 py-0.5 align-middle text-sm font-normal whitespace-nowrap text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                  not equipped
                </span>
              )}
            </span>
          </span>
          {isOpen ? (
            <ChevronDown
              className="text-muted-foreground mt-[8px] h-4 w-4 shrink-0"
              aria-hidden
            />
          ) : (
            <ChevronRight
              className="text-muted-foreground mt-[8px] h-4 w-4 shrink-0"
              aria-hidden
            />
          )}
        </button>
        {props.canEdit && (
          <RuleMenu
            ruleId={rule.id ?? ""}
            number={index + 1}
            canMoveUp={index > 0}
            canMoveDown={index < props.rules.length - 1}
            onMove={(offset) => props.onMove(index, index + offset)}
            onDelete={() => props.onDelete(rule.id ?? "")}
          />
        )}
      </div>
      {isOpen && props.renderEditor(rule)}
    </li>
  );
};

/** Move up, move down and delete, from one menu that works the same with touch. */
const RuleMenu: React.FC<{
  number: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  ruleId: string;
  onMove: (offset: number) => void;
  onDelete: () => void;
}> = ({ ruleId, number, canMoveUp, canMoveDown, onMove, onDelete }) => {
  const [isOpen, setIsOpen] = useState(false);
  const choose = (action: () => void) => () => {
    setIsOpen(false);
    action();
  };
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-[44px] shrink-0 focus-visible:ring-2"
          aria-label={`Rule ${number} actions`}
          data-rule-menu={ruleId}
        >
          <EllipsisVertical className="h-4 w-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={`Rule ${number} actions`}
        className="flex w-48 flex-col p-1"
      >
        <MenuButton disabled={!canMoveUp} onClick={choose(() => onMove(-1))}>
          <ArrowUp className="h-4 w-4" aria-hidden /> Move up
        </MenuButton>
        <MenuButton disabled={!canMoveDown} onClick={choose(() => onMove(1))}>
          <ArrowDown className="h-4 w-4" aria-hidden /> Move down
        </MenuButton>
        <MenuButton tone="destructive" onClick={choose(onDelete)}>
          <Trash2 className="h-4 w-4" aria-hidden /> Delete rule
        </MenuButton>
      </PopoverContent>
    </Popover>
  );
};

/** A full-width menu entry with a touch-sized target. */
export const MenuButton: React.FC<{
  children: React.ReactNode;
  onClick?: (event: React.MouseEvent) => void;
  disabled?: boolean;
  tone?: "destructive";
  "aria-label"?: string;
  "aria-describedby"?: string;
}> = ({ children, onClick, disabled, tone, ...rest }) => (
  <button
    type="button"
    aria-label={rest["aria-label"]}
    aria-describedby={rest["aria-describedby"]}
    onClick={onClick}
    disabled={disabled}
    className={cn(
      "hover:bg-muted focus-visible:ring-ring flex min-h-[44px] w-full items-center gap-2 rounded px-3 text-left text-sm focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
      tone === "destructive" && "text-red-700 dark:text-red-300",
    )}
  >
    {children}
  </button>
);

/** A rule's position in the list, which is its priority. */
const RuleNumber: React.FC<{ children: React.ReactNode; muted?: boolean }> = ({
  children,
  muted,
}) => (
  <span
    aria-hidden
    className={cn(
      "flex size-[28px] shrink-0 items-center justify-center rounded-full text-sm font-semibold",
      muted
        ? "bg-muted text-muted-foreground dark:text-slate-300"
        : "bg-primary/15 text-primary dark:bg-amber-200/15 dark:text-amber-200",
    )}
  >
    {children}
  </span>
);

/**
 * Split rules into runs that share a group (or none), keeping their order. A group's runs are
 * counted, so each heading keeps its identity while its rules change order.
 */
const segments = (rules: AiRuleType[]) =>
  rules.reduce<
    {
      group?: AiRuleType["group"];
      occurrence: number;
      start: number;
      rules: AiRuleType[];
    }[]
  >((runs, rule, index) => {
    const last = runs.at(-1);
    if (last && last.group?.id === rule.group?.id) last.rules.push(rule);
    else
      runs.push({
        group: rule.group,
        occurrence: runs.filter((run) => run.group && run.group.id === rule.group?.id)
          .length,
        start: index,
        rules: [rule],
      });
    return runs;
  }, []);

interface RuleListProps {
  /** The custom rules, in priority order. */
  rules: AiRuleType[];
  canEdit: boolean;
  openId: string;
  onToggleOpen: (id: string) => void;
  collapsedGroups: string[];
  onToggleGroup: (id: string) => void;
  onChangeGroup: (id: string, field: "name" | "note", value: string) => void;
  onUngroup: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onDelete: (id: string) => void;
  /** Rules whose jutsu or item is not equipped get a tag. */
  isUnequipped?: (rule: AiRuleType) => boolean;
  nameOf: (id: string) => string | undefined;
  renderEditor: (rule: AiRuleType) => React.ReactNode;
}
