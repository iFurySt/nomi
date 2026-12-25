import { useLanguage } from "../i18n/language";
import { useState } from "react";
import {
  type WorkspaceIcon,
  Sun,
  Settings2,
  CircleUserRound,
  Search,
  Sparkles,
  Languages,
  Keyboard,
  Plug,
  Cloud,
  LifeBuoy,
  Trash2,
} from "./icons";
import type { SettingsSection } from "@nomi/core";
import { useWorkspace } from "../workspace-context";
export const settingItems: {
  id: SettingsSection;
  label: string;
  group: string;
  icon: WorkspaceIcon;
}[] = [
  { id: "general", label: "General", group: "Personal", icon: Settings2 },
  { id: "appearance", label: "Appearance", group: "Personal", icon: Sun },
  {
    id: "shortcuts",
    label: "Keyboard shortcuts",
    group: "Personal",
    icon: Keyboard,
  },
  { id: "account", label: "Account", group: "Personal", icon: CircleUserRound },
  { id: "chatgpt", label: "ChatGPT", group: "Personal", icon: Sparkles },
  { id: "translate", label: "Translate", group: "Personal", icon: Languages },
  { id: "sync", label: "Cloud Sync", group: "Personal", icon: Cloud },
  { id: "diagnostics", label: "Diagnostics", group: "Data", icon: LifeBuoy },
  { id: "trash", label: "回收站", group: "Data", icon: Trash2 },
  { id: "mcp", label: "MCP", group: "Personal", icon: Plug },
];
export function SettingsSidebar({ onSelect }: { onSelect?: () => void }) {
  const { t } = useLanguage();
  const { settingsSection } = useWorkspace();
  const [query, setQuery] = useState("");
  const matches = settingItems.filter(
    (item) =>
      (item.id !== "diagnostics" || window.nomiDesktop?.requestSync) &&
      (item.id !== "translate" || window.nomiDesktop?.supportsTranslation) &&
      t(item.label).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="sidebar-inner settings-sidebar">
      {onSelect && <h2>{t("Settings")}</h2>}
      <label className="search-field settings-search">
        <Search size={16} />
        <input
          aria-label={t("Search settings")}
          placeholder={t("Search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <nav aria-label={t("Settings categories")}>
        {[...new Set(matches.map((item) => item.group))].map((group) => (
          <div className="settings-nav-group" key={group}>
            <small>{t(group)}</small>
            {matches
              .filter((item) => item.group === group)
              .map(({ id, label, icon: Icon }) => (
                <a
                  key={id}
                  href={`#/settings/${id}`}
                  draggable={false}
                  onDragStart={(event) => event.preventDefault()}
                  className={`settings-nav-link ${settingsSection === id ? "selected" : ""}`}
                  aria-current={settingsSection === id ? "page" : undefined}
                  onClick={onSelect}
                >
                  <Icon size={17} />
                  {t(label)}
                </a>
              ))}
          </div>
        ))}
      </nav>
    </div>
  );
}
