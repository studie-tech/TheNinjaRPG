"use client";

import { ChevronsLeft } from "lucide-react";
import type React from "react";
import { useRef } from "react";
import { useNavigationRouter } from "@/hooks/navigation";
import {
  ContentBoxHeaderActions,
  ContentBoxPriorityActions,
  type HeaderActionItem,
} from "@/layout/ContentBoxHeaderActions";
import { cn } from "@/libs/shadui";
import { hasInAppPreviousEntry } from "@/utils/routing";

export interface ContentBoxProps {
  children: React.ReactNode;
  title?: string;
  /** Keep the heading accessible without occupying space in the header. */
  hideTitle?: boolean;
  defaultBackHref?: string;
  subtitle?: string | React.ReactNode;
  topRightContent?: React.ReactNode;
  /** Keep header actions behind a named disclosure at every panel width. */
  collapsedActionsLabel?: string;
  collapsedActionsIconOnly?: boolean;
  /** Controls that stay visible before the header action menu. */
  headerStartContent?: React.ReactNode;
  /** Header controls kept in the row by priority, the rest behind a "More" menu. */
  topRightItems?: HeaderActionItem[];
  bottomRightContent?: React.ReactNode;
  padding?: boolean;
  noBorder?: boolean;
  initialBreak?: boolean;
  noRightAlign?: boolean;
  alreadyHasH1?: boolean;
  id?: string;
  onBack?: () => void;
  backDisabled?: boolean;
  /** Viewport-fitted hosts can size the box and its content independently. */
  className?: string;
  contentClassName?: string;
}

const ContentBox: React.FC<ContentBoxProps> = (props) => {
  const headerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);

  const router = useNavigationRouter();

  /** Preserve in-app history and list state; direct entries use the configured parent route. */
  const handleBack = () => {
    if (hasInAppPreviousEntry()) {
      router.back();
    } else if (props.defaultBackHref) {
      router.push(props.defaultBackHref);
    }
  };

  // Title to be shown
  // The 48px touch target is taller than the title line. The negative margin
  // returns that spare space so the subtitle stays against the title.
  const title = props.defaultBackHref ? (
    <button
      type="button"
      className="my-[min(0px,calc((2rem-48px)/2))] ml-1 flex min-h-[48px] min-w-[48px] max-w-full cursor-pointer flex-row items-center hover:text-orange-700 disabled:cursor-wait disabled:opacity-60"
      data-content-box-back
      disabled={props.backDisabled}
      aria-busy={props.backDisabled}
      onClick={() => {
        // onBack owns in-page back navigation (a thread returning to its list). Navigating as
        // well would leave the page, or push the same route and hold the view change until
        // that navigation completes.
        if (props.onBack) props.onBack();
        else handleBack();
      }}
      suppressHydrationWarning
    >
      <ChevronsLeft className="h-6 w-6 shrink-0" />
      <span className="min-w-0 truncate" data-content-box-title-text>
        {props.title}
      </span>
    </button>
  ) : (
    <div className="truncate" data-content-box-title-text suppressHydrationWarning>
      {props.title}
    </div>
  );
  const headerActions = props.topRightItems ? (
    <ContentBoxPriorityActions
      items={props.topRightItems}
      label={props.title || "Page"}
    />
  ) : (
    props.topRightContent && (
      <ContentBoxHeaderActions
        headerRef={headerRef}
        titleRef={titleRef}
        label={props.title || "Page"}
        noRightAlign={props.noRightAlign}
        collapsedLabel={props.collapsedActionsLabel}
        iconOnly={props.collapsedActionsIconOnly}
      >
        {props.topRightContent}
      </ContentBoxHeaderActions>
    )
  );

  // Show the content box
  return (
    <>
      {props.initialBreak && <div className="h-4"></div>}
      <div
        className={cn("sm:container", props.className)}
        data-content-box
        data-spotlight-panel=""
        id={props.id}
      >
        <div
          ref={headerRef}
          data-content-box-header
          className="flex min-w-0 flex-row items-center gap-2"
        >
          {props.title && (
            <div ref={titleRef} className={props.hideTitle ? "sr-only" : "min-w-0"}>
              {props.initialBreak || props.alreadyHasH1 ? (
                <h2
                  className="truncate font-bold text-2xl text-background-foreground"
                  title={props.title}
                >
                  {title}
                </h2>
              ) : (
                <h1
                  className="truncate font-bold text-2xl text-background-foreground"
                  title={props.title}
                >
                  {title}
                </h1>
              )}
              {/* A subtitle describes its title rather than opening a section. */}
              {props.subtitle && (
                <div
                  className="truncate text-background-foreground"
                  data-content-box-subtitle
                  suppressHydrationWarning
                >
                  {props.subtitle}
                </div>
              )}
            </div>
          )}
          {props.headerStartContent ? (
            <div className="ml-auto flex shrink-0 items-center">
              <div data-content-box-header-start className="shrink-0 pr-2">
                {props.headerStartContent}
              </div>
              {headerActions && (
                <span aria-hidden className="border-border/50 h-6 shrink-0 border-l" />
              )}
              {headerActions}
            </div>
          ) : (
            headerActions
          )}
        </div>

        <div
          data-content-box-inner
          className={cn(
            `relative ${!props.noBorder ? "border-2 border-double" : ""} bg-card shadow-lg ${props.padding === undefined || props.padding ? "p-3" : ""} text-card-foreground`,
            props.contentClassName,
          )}
        >
          {props.children}
        </div>
      </div>
      {props.bottomRightContent && (
        <div className="mt-2">
          <div className="flex flex-row justify-end">{props.bottomRightContent}</div>
        </div>
      )}
    </>
  );
};

export default ContentBox;
