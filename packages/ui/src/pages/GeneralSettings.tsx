import { SettingGroup } from "./SettingGroup";
import { useLanguage } from "../i18n/language";
import { languageOption } from "../i18n/language-option";
import { useEffect, useState } from "react";
import { FolderOpen } from "../components/icons";
import type { DocumentDirectoryStatus } from "@nomi/core";
import {
  documentDirectoryAvailable,
  readDocumentDirectory,
  chooseDocumentDirectory,
  revealDocumentDirectory,
} from "@nomi/platform";
import { Select } from "../components/Select";
import { Button } from "../components/primitives";
import { useWorkspace } from "../workspace-context";
import "./general-settings.css";

export function GeneralSettings() {
  const { t, preference, setPreference } = useLanguage();
  const [directory, setDirectory] = useState<DocumentDirectoryStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { notify } = useWorkspace();
  const available = documentDirectoryAvailable();
  const refresh = () => {
    setError("");
    void readDocumentDirectory()
      .then(setDirectory)
      .catch((e) => setError(e.message));
  };
  useEffect(() => {
    if (available) refresh();
  }, [available]);
  async function run(change: boolean) {
    setBusy(true);
    setError("");
    try {
      if (change) {
        const next = await chooseDocumentDirectory();
        if (next) {
          setDirectory(next);
          notify(t("文稿目录已更新，原目录保留副本。"));
        }
      } else await revealDocumentDirectory();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SettingGroup title={t("Interface")}>
        <div className="setting-card">
          <div className="setting-row">
            <div>
              <strong>{t("App language")}</strong>
              <p>{t("Choose the language for menus and controls.")}</p>
            </div>
            <div className="setting-control">
              <Select
                label={t("App language")}
                searchable
                searchPlaceholder={t("Search languages")}
                value={preference}
                onValueChange={setPreference}
                options={[
                  { value: "system", label: t("Follow system") },
                  languageOption("zh-Hans"),
                  languageOption("en"),
                ]}
              />
            </div>
          </div>
        </div>
      </SettingGroup>
      <SettingGroup title={t("Documents")}>
        <div className="setting-card">
          <div className="setting-row document-directory-row" aria-busy={busy}>
            <div>
              <strong>{t("文稿保存目录")}</strong>
              <p>
                {available
                  ? t("更换目录时保留原副本。")
                  : t(
                      "浏览器中的内容保存在本机浏览器内。请在桌面 App 中设置文稿目录。",
                    )}
              </p>
            </div>
            {available && (
              <div className="setting-control document-directory-control">
                <button
                  className="document-directory-path"
                  title={directory?.path}
                  aria-label={
                    directory
                      ? t("打开文稿目录：{0}", directory.path)
                      : t("正在读取文稿目录")
                  }
                  disabled={busy || !directory}
                  onClick={() => void run(false)}
                >
                  <FolderOpen size={15} />
                  <span>{directory?.path ?? t("读取中…")}</span>
                </button>
                <Button
                  disabled={busy || !directory}
                  onClick={() => void run(true)}
                >
                  {busy ? t("处理中…") : t("更改")}
                </Button>
              </div>
            )}
          </div>
        </div>
        {error && (
          <div className="settings-service-error" role="alert">
            {error}
            <Button disabled={busy} onClick={refresh}>
              {t("重试")}
            </Button>
          </div>
        )}
      </SettingGroup>
    </>
  );
}
