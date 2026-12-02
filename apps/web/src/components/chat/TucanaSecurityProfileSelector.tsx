import { msg, T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, ShieldAlertIcon, ShieldCheckIcon, ShieldIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import {
  deriveTucanaSecurityModeKey,
  useTucanaStatusStore,
  type TucanaModeUpdateRequest,
  type TucanaSecurityModeKey,
} from "../../state/tucanaStatusStore";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ComposerControl, type ComposerControlSize } from "./ComposerControl";
import { useComposerMenuProps } from "./composerEventScope";

const MODE_META: Record<
  TucanaSecurityModeKey,
  {
    readonly label: string;
    readonly description: string;
    readonly icon: typeof ShieldCheckIcon;
    readonly toneClass: string;
  }
> = {
  active: {
    label: msg("Balanced"),
    description: msg("System 0 active with <1ms local safety checks."),
    icon: ShieldCheckIcon,
    toneClass: "text-success",
  },
  strict: {
    label: msg("Strict"),
    description: msg("System 0 strict enforcement for sensitive repositories."),
    icon: ShieldAlertIcon,
    toneClass: "text-info",
  },
  "dry-run": {
    label: msg("Dry-run"),
    description: msg("Record System 0 traces without blocking commands."),
    icon: ShieldIcon,
    toneClass: "text-warning",
  },
};

export function TucanaSecurityProfileSelector({
  size = "xs",
  className,
}: {
  readonly size?: ComposerControlSize;
  readonly className?: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const status = useTucanaStatusStore((state) => state.status);
  const savingMode = useTucanaStatusStore((state) => state.savingMode);
  const updateMode = useTucanaStatusStore((state) => state.updateMode);
  const composerMenuProps = useComposerMenuProps();

  const modeKey = deriveTucanaSecurityModeKey(status);
  const current = MODE_META[modeKey];
  const currentLabel = m(current.label);
  const currentDescription = m(current.description);
  const Icon = current.icon;

  const handleSelect = (next: TucanaSecurityModeKey) => {
    const request: TucanaModeUpdateRequest =
      next === "dry-run"
        ? { system0: "dry-run" }
        : next === "strict"
          ? { system0: "active", profile: "strict" }
          : { system0: "active", profile: "balanced" };
    void updateMode(request);
  };

  return (
    <Menu>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={
              <ComposerControl
                size={size}
                disabled={savingMode}
                data-slot="tucana-composer-security-profile"
                data-mode-key={modeKey}
                aria-label={gt("Security profile: {profile}", { profile: currentLabel })}
                className={cn("min-w-0 shrink-0", className)}
              />
            }
          />
        }
        label={gt("System 0 security profile: {profile}. {description}", {
          profile: currentLabel,
          description: currentDescription,
        })}
      >
        <Icon aria-hidden="true" className={cn("size-3 shrink-0", current.toneClass)} />
        <span data-composer-control-label className="truncate">
          {currentLabel}
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-3 shrink-0 opacity-60" />
      </SharedTooltipTrigger>

      <MenuPopup side="top" align="end" {...composerMenuProps} className="w-64">
        <div className="px-2 py-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
          <T>System 0 Security Profile</T>
        </div>
        <MenuRadioGroup
          value={modeKey}
          onValueChange={(value) => {
            if (value === "active" || value === "strict" || value === "dry-run") {
              handleSelect(value);
            }
          }}
        >
          {(["active", "strict", "dry-run"] as const).map((key) => {
            const option = MODE_META[key];
            const OptionIcon = option.icon;
            return (
              <MenuRadioItem key={key} value={key} data-composer-profile-option={key}>
                <div className="flex items-start gap-2.5 py-0.5">
                  <OptionIcon className={cn("mt-0.5 size-3.5 shrink-0", option.toneClass)} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-foreground">{m(option.label)}</div>
                    <div className="text-2xs text-muted-foreground">{m(option.description)}</div>
                  </div>
                </div>
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
