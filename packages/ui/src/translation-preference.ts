import {
  validTranslationPreferences,
  type TranslationPreferences,
  isLanguageCode,
  sameLanguage,
  type LanguageCode,
  type TranslationLanguages,
} from "@nomi/core";

export const languagesKey = "nomi.translation-languages";
export function languagePreferences(): TranslationLanguages {
  try {
    const stored = localStorage.getItem(languagesKey);
    if (stored) {
      const value = JSON.parse(stored);
      if (isLanguageCode(value?.native) && Array.isArray(value.targets)) {
        const targets = [
          ...new Set<LanguageCode>(
            value.targets.filter(
              (code: unknown) =>
                isLanguageCode(code) && !sameLanguage(code, value.native),
            ),
          ),
        ];
        if (targets.length) return { native: value.native, targets };
      }
    }
    // Keep the old fixed destination as a preferred language on upgrade.
    const old = localStorage.getItem("nomi.translation-language");
    if (isLanguageCode(old))
      return sameLanguage(old, "zh")
        ? { native: old, targets: ["en"] }
        : { native: "zh-Hans", targets: [old] };
  } catch {
    // Storage may be disabled or malformed.
  }
  return { native: "zh-Hans", targets: ["en"] };
}
export function saveLanguagePreferences(value: TranslationLanguages) {
  localStorage.setItem(languagesKey, JSON.stringify(value));
}

const inferenceKey = "nomi.translation-inference";
export function translationPreferences(): TranslationPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(inferenceKey) ?? "{}");
    const legacy = value?.version !== 2;
    if (validTranslationPreferences(value)) {
      const { model, effort, prompt } = value;
      return {
        model,
        effort,
        prompt: !legacy
          ? prompt
          : prompt?.replace(
              /^Translate Chinese into English, other languages into Simplified Chinese\.\s*/,
              "",
            ),
      };
    }
  } catch {
    // Keep translation available with the built-in defaults.
  }
  return {};
}
export function saveTranslationPreferences(value: TranslationPreferences) {
  localStorage.setItem(inferenceKey, JSON.stringify({ ...value, version: 2 }));
}
