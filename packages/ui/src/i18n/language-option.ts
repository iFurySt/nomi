import { translationLanguages, type LanguageCode } from "@nomi/core";

const english = new Intl.DisplayNames("en", { type: "language" });
const chinese = new Intl.DisplayNames("zh-Hans", { type: "language" });

/** Keep the native label while accepting names in either UI language. */
export function languageOption<T extends LanguageCode>(value: T) {
  return {
    value,
    label: translationLanguages[value],
    keywords: [value, english.of(value), chinese.of(value)].join(" "),
  };
}
