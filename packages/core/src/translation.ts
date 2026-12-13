import {
  chatGPTEfforts,
  type ChatGPTEffort,
  type ChatGPTModel,
} from "./chatgpt";

export const translationLanguages = {
  auto: "Auto",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  en: "English",
  ja: "日本語",
  ko: "한국어",
  fr: "Français",
  de: "Deutsch",
  es: "Español",
  it: "Italiano",
  pt: "Português",
  ru: "Русский",
  ar: "العربية",
  hi: "हिन्दी",
  th: "ไทย",
  vi: "Tiếng Việt",
  id: "Bahasa Indonesia",
};
export type TranslationLanguage = keyof typeof translationLanguages;
export const isTranslationLanguage = (
  value: unknown,
): value is TranslationLanguage =>
  typeof value === "string" && Object.hasOwn(translationLanguages, value);

export type LanguageCode = Exclude<TranslationLanguage, "auto">;
export const isLanguageCode = (code: unknown): code is LanguageCode =>
  isTranslationLanguage(code) && code !== "auto";
export const languageCodes =
  Object.keys(translationLanguages).filter(isLanguageCode);

export interface TranslationLanguages {
  native: LanguageCode;
  targets: LanguageCode[];
}
export function sameLanguage(a: string, b: string) {
  return a.split("-")[0] === b.split("-")[0];
}
export function automaticTarget(
  source: string,
  { native, targets }: TranslationLanguages,
): LanguageCode {
  return sameLanguage(source, native) ? targets[0] : native;
}

export const translationLimit = 12000;
export interface TranslationSelection {
  text: string;
  tooLong?: boolean;
  pinned?: boolean;
  language: "en" | "zh-Hans";
}
export type TranslationEvent =
  | { type: "delta"; text: string }
  | { type: "done"; text: string }
  | { type: "connect" | "busy" | "failed" };

export const translationPromptLimit = 4000;
export const defaultTranslationPrompt =
  "Translate naturally, as a native speaker would. Preserve meaning, formatting, code and URLs.";

export type TranslationFormat = "plain" | "reading" | "expressions";
export function translationFormat(
  source: string | null,
  target: LanguageCode,
  native: LanguageCode,
): TranslationFormat {
  if (source && sameLanguage(source, target)) return "plain";
  if (sameLanguage(target, native)) return "reading";
  return source && sameLanguage(source, native) ? "expressions" : "plain";
}

export type TranslationCopy = { source: string } | "primary" | "formal";
export interface TranslationResult {
  primary: string;
  formal?: string;
  note?: string;
}

// Stream the first translation immediately, even for models without JSON mode.
export const translationSeparator = "[[NEXT]]";
export function translationResult(
  text: string,
  format: TranslationFormat,
  streaming = false,
): TranslationResult {
  if (format === "plain") return { primary: text };
  const index = text.indexOf(translationSeparator);
  if (index < 0) {
    // A chunk can end anywhere inside the separator.
    if (streaming) {
      for (let i = translationSeparator.length - 1; i > 0; i--) {
        if (text.endsWith(translationSeparator.slice(0, i)))
          return { primary: text.slice(0, -i).trimEnd() };
      }
    }
    return { primary: text };
  }
  const primary = text.slice(0, index).trimEnd();
  const extra = text.slice(index + translationSeparator.length).trimStart();
  return format === "expressions"
    ? { primary, formal: extra }
    : { primary, note: extra };
}

export interface TranslationPreferences {
  model?: string;
  effort?: ChatGPTEffort;
  prompt?: string;
}
export interface TranslationOptions extends TranslationPreferences {
  source: TranslationLanguage;
  target: LanguageCode;
  format: TranslationFormat;
}

export function validTranslationPreferences(
  value: unknown,
): value is TranslationPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { model, effort, prompt } = value as TranslationPreferences;
  return (
    (model === undefined ||
      (typeof model === "string" && /^[a-zA-Z0-9._:-]{1,160}$/.test(model))) &&
    (effort === undefined || chatGPTEfforts.includes(effort)) &&
    (prompt === undefined ||
      (typeof prompt === "string" && prompt.length <= translationPromptLimit))
  );
}
export function translationModel(models: ChatGPTModel[], slug?: string) {
  return (
    models.find((m) => m.slug === slug) ??
    models.find((m) => /-nano(?:-|$)/.test(m.slug)) ??
    models.find((m) => /-mini(?:-|$)/.test(m.slug)) ??
    models.find((m) => m.slug === "gpt-6.2-sol") ??
    models[0]
  );
}
export function translationEfforts(model?: ChatGPTModel) {
  return chatGPTEfforts.filter((level) =>
    model?.reasoningEfforts?.includes(level),
  );
}
