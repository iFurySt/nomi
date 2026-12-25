import { DiagnosticsSettings } from "./DiagnosticsSettings";
import { SettingGroup } from "./SettingGroup";
import { useLanguage } from "../i18n/language";
import { CloudSyncSettings } from "./CloudSyncSettings";
import { MCPSettings } from "./MCPSettings";
import { UpdateSettings } from "./UpdateSettings";
import { AccountSettings } from "./AccountSettings";
import { KeyboardShortcuts } from "./KeyboardShortcuts";
import { TranslateSettings } from "./TranslateSettings";
import { GeneralSettings } from "./GeneralSettings";
import { AppearanceMode } from "../components/AppearanceMode";
import { useWorkspace } from "../workspace-context";
import { settingItems } from "../components/SettingsSidebar";
import { ChatGPTSettings } from "./ChatGPTSettings";
import { TrashSettings } from "./TrashSettings";
export function Settings() {
  const { t } = useLanguage();
  const { workspace, update, settingsSection } = useWorkspace();
  const section =
    settingsSection === "translate" && !window.nomiDesktop?.supportsTranslation
      ? "general"
      : settingsSection;
  return (
    <div className="settings-content">
      <h1>
        {t(settingItems.find((item) => item.id === section)?.label ?? "")}
      </h1>
      {section === "general" && (
        <>
          <GeneralSettings />
          <UpdateSettings />
        </>
      )}
      {section === "shortcuts" && <KeyboardShortcuts />}
      {section === "account" && (
        <SettingGroup title={t("Details")} className="account-settings">
          <AccountSettings />
        </SettingGroup>
      )}
      {section === "chatgpt" && <ChatGPTSettings />}
      {section === "translate" && <TranslateSettings />}
      {section === "diagnostics" && <DiagnosticsSettings />}
      {section === "trash" && <TrashSettings />}
      {section === "sync" && (
        <SettingGroup title={t("Server")}>
          <CloudSyncSettings />
        </SettingGroup>
      )}
      {section === "mcp" && (
        <SettingGroup title={t("Local access")}>
          <MCPSettings />
        </SettingGroup>
      )}
      {section === "appearance" && (
        <SettingGroup title={t("Visual style")}>
          <div className="setting-card">
            <div className="setting-row">
              <strong>{t("Mode")}</strong>
              <div className="setting-control">
                <AppearanceMode
                  value={workspace.theme}
                  onChange={(theme) => update((w) => ({ ...w, theme }))}
                />
              </div>
            </div>
          </div>
        </SettingGroup>
      )}
    </div>
  );
}
