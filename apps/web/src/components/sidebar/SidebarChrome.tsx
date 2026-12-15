import { PanelLeftCloseIcon, PanelLeftOpenIcon, PlusIcon } from "lucide-react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { T, useGT } from "gt-react";
import { memo } from "react";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarFooter, useSidebar } from "../ui/sidebar";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";

export interface SidebarChromeFooterProps {
  readonly collapsed?: boolean;
  readonly onNewSession?: ((event: ReactMouseEvent) => void) | undefined;
  readonly newSessionDisabled?: boolean;
}

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  collapsed = false,
  onNewSession,
  newSessionDisabled = false,
}: SidebarChromeFooterProps) {
  const gt = useGT();
  const { open, isMobile, toggleSidebar } = useSidebar();
  const isCollapsed = !isMobile && (collapsed || !open);

  if (isCollapsed) {
    return (
      <SidebarFooter data-slot="editorial-rail-footer">
        <div className="flex flex-col items-center gap-1.5 border-t border-sidebar-border/80 pt-2">
          {onNewSession ? (
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  data-slot="editorial-new-session"
                  aria-label={gt("New Session")}
                  disabled={newSessionDisabled}
                  onClick={onNewSession}
                  className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:border-ring hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-45"
                />
              }
              label={gt("New Session")}
              side="right"
            >
              <PlusIcon className="size-4" />
            </SharedTooltipTrigger>
          ) : null}

          <SharedTooltipTrigger
            render={
              <button
                type="button"
                data-slot="editorial-rail-toggle"
                aria-label={gt("Expand session rail")}
                aria-expanded={false}
                onClick={toggleSidebar}
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              />
            }
            label={gt("Expand session rail")}
            side="right"
          >
            <PanelLeftOpenIcon className="size-4" />
          </SharedTooltipTrigger>
        </div>
      </SidebarFooter>
    );
  }

  return (
    <SidebarFooter data-slot="editorial-rail-footer">
      <div className="flex flex-col gap-1.5 border-t border-sidebar-border/80 pt-2">
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
        <div className="flex items-center gap-1.5 empty:hidden">
          <SidebarThreadUndoNotice />
          <SidebarUpdatePill />
        </div>
        <div className="flex items-center gap-1.5">
          {onNewSession ? (
            <button
              type="button"
              data-slot="editorial-new-session"
              disabled={newSessionDisabled}
              onClick={onNewSession}
              className="inline-flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-ring/70 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-45"
            >
              <PlusIcon className="size-3.5 shrink-0" />
              <span className="truncate">
                <T>New Session</T>
              </span>
            </button>
          ) : null}

          {!isMobile ? (
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  data-slot="editorial-rail-toggle"
                  aria-label={gt("Collapse session rail")}
                  aria-expanded={true}
                  onClick={toggleSidebar}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-sidebar-row-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                />
              }
              label={gt("Collapse session rail")}
              side="top"
            >
              <PanelLeftCloseIcon className="size-4" />
            </SharedTooltipTrigger>
          ) : null}
        </div>
      </div>
    </SidebarFooter>
  );
});
