import { SettingGroup } from "./SettingGroup";
import { useState } from "react";
import {
  defaultTranslationPrompt,
  translationPromptLimit,
  translationModel,
  translationEfforts,
  type ChatGPTEffort,
  type TranslationPreferences,
} from "@nomi/core";
import { useChatGPT } from "../chatgpt-context";
import { Select } from "../components/Select";
import { useLanguage } from "../i18n/language";
import {
  translationPreferences,
  saveTranslationPreferences,
} from "../translation-preference";
import { useWorkspace } from "../workspace-context";
import { TranslationLanguageSettings } from "./TranslationLanguages";
import "./translate-settings.css";

const effortLabels: Record<ChatGPTEffort, string> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

export function TranslateSettings() {
  const { t } = useLanguage();
  const { notify } = useWorkspace();
  const { models, modelsLoading } = useChatGPT();
  const [preferences, setPreferences] = useState(translationPreferences);
  const automatic = translationModel(models);
  const model = translationModel(models, preferences.model);
  const efforts = translationEfforts(model);
  const selectedEffort =
    preferences.effort && efforts.includes(preferences.effort)
      ? preferences.effort
      : "auto";
  function save(next: TranslationPreferences) {
    try {
      saveTranslationPreferences(next);
      setPreferences(next);
    } catch {
      notify(t("Couldn’t save translation settings."));
    }
  }
  return (
    <>
      <SettingGroup title={t("Languages")} className="translate-settings">
        <div className="setting-card">
          <TranslationLanguageSettings />
        </div>
      </SettingGroup>
      <SettingGroup
        title={t("Model and prompt")}
        className="translate-settings"
      >
        <div className="setting-card">
          <div className="setting-row">
            <strong>{t("Model")}</strong>
            <div className="setting-control">
              <Select
                label={t("Model")}
                searchable
                searchPlaceholder={t("Search models")}
                value={
                  model && preferences.model === model.slug ? model.slug : ""
                }
                loading={modelsLoading}
                disabled={!models.length}
                options={[
                  {
                    value: "",
                    label: automatic
                      ? t("Auto") + " · " + automatic.displayName
                      : t("Auto"),
                  },
                  ...models.map((m) => ({
                    value: m.slug,
                    label: m.displayName,
                  })),
                ]}
                onValueChange={(slug) => {
                  const supported = translationEfforts(
                    translationModel(models, slug),
                  );
                  save({
                    ...preferences,
                    model: slug || undefined,
                    effort:
                      preferences.effort &&
                      supported.includes(preferences.effort)
                        ? preferences.effort
                        : undefined,
                  });
                }}
              />
            </div>
          </div>
          <div className="setting-row">
            <strong>{t("Reasoning effort")}</strong>
            <div className="setting-control">
              <Select<ChatGPTEffort | "auto">
                label={t("Reasoning effort")}
                value={selectedEffort}
                disabled={!efforts.length}
                loading={modelsLoading}
                options={[
                  {
                    value: "auto",
                    label: efforts.length
                      ? t("Auto") + " · " + t(effortLabels[efforts[0]])
                      : t("Auto"),
                  },
                  ...efforts.map((level) => ({
                    value: level,
                    label: t(effortLabels[level]),
                  })),
                ]}
                onValueChange={(next) =>
                  save({
                    ...preferences,
                    effort: next === "auto" ? undefined : next,
                  })
                }
              />
            </div>
          </div>
          <div className="setting-row translate-prompt">
            <div>
              <label htmlFor="translate-prompt">
                <strong>{t("System prompt")}</strong>
              </label>
              <button
                disabled={preferences.prompt === undefined}
                onClick={() => save({ ...preferences, prompt: undefined })}
              >
                {t("Restore default")}
              </button>
            </div>
            <textarea
              id="translate-prompt"
              rows={3}
              spellCheck={false}
              dir="auto"
              maxLength={translationPromptLimit}
              value={preferences.prompt ?? defaultTranslationPrompt}
              onChange={(e) =>
                save({
                  ...preferences,
                  prompt:
                    e.target.value === defaultTranslationPrompt
                      ? undefined
                      : e.target.value,
                })
              }
              onBlur={() => {
                if (
                  preferences.prompt !== undefined &&
                  !preferences.prompt.trim()
                )
                  save({ ...preferences, prompt: undefined });
              }}
            />
          </div>
        </div>
      </SettingGroup>
    </>
  );
}
