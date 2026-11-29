import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Copy,
  LifeBuoy,
  LockKeyhole,
} from "lucide-react";
import { NOMI_PRIVACY_URL, NOMI_SUPPORT_URL } from "@nomi/core";
import { useLanguage } from "../i18n/language";
import { useUpdates } from "../update-context";
import { useWorkspace } from "../workspace-context";

export function HelpMenu() {
  const { t } = useLanguage();
  const { status } = useUpdates();
  const { notify } = useWorkspace();
  const version = status?.version && `Nomi v${status.version}`;
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className="dropdown-item">
        <LifeBuoy size={17} />
        {t("Help")}
        <ChevronRight size={14} className="account-shortcut" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          className="dropdown-menu workspace-menu help-menu"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t("Help")}
        >
          {[
            {
              label: "Contact support",
              url: NOMI_SUPPORT_URL,
              Icon: CircleHelp,
            },
            {
              label: "Privacy policy",
              url: NOMI_PRIVACY_URL,
              Icon: LockKeyhole,
            },
          ].map(({ label, url, Icon }) => (
            <DropdownMenu.Item className="dropdown-item" key={url} asChild>
              <a href={url} target="_blank" rel="noopener noreferrer">
                <Icon size={17} />
                {t(label)}
                <ArrowUpRight size={14} className="account-shortcut" />
              </a>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="workspace-menu-separator" />
          <DropdownMenu.Item
            className="dropdown-item"
            disabled={!version}
            aria-label={version ? t("Copy version: {0}", version) : undefined}
            onSelect={async () => {
              if (!version) return;
              try {
                await navigator.clipboard.writeText(version);
                notify(t("Copied"));
              } catch {
                notify(t("Copy failed. Try again."));
              }
            }}
          >
            <Copy size={17} />
            {version || t("Version unavailable")}
          </DropdownMenu.Item>
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}
