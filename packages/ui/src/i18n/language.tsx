import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import messages from "./messages.json";

type Language = "en" | "zh-Hans";
export type LanguagePreference = Language | "system";
const preferenceKey = "nomi.app-language";
const english = new Map(Object.entries(messages).map(([en, zh]) => [zh, en]));
type Translate = (message: string, ...values: (string | number)[]) => string;
function format(message: string, values: (string | number)[]) {
  return values.length
    ? message.replace(/\{(\d+)\}/g, (token, index) =>
        String(values[Number(index)] ?? token),
      )
    : message;
}
const translators: Record<Language, Translate> = {
  en: (message, ...values) => format(english.get(message) ?? message, values),
  "zh-Hans": (message, ...values) =>
    format(
      Object.hasOwn(messages, message)
        ? (messages as Record<string, string>)[message]
        : message,
      values,
    ),
};
function readPreference(): LanguagePreference {
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (saved === "en" || saved === "zh-Hans") return saved;
  } catch {
    /* Local preferences are optional. */
  }
  return "system";
}
function resolveLanguage(locale: string): Language {
  return /^zh(?:-|$)/i.test(locale) ? "zh-Hans" : "en";
}
function systemLanguage(): Language {
  return resolveLanguage(navigator.languages?.[0] || navigator.language);
}
const LanguageContext = createContext({
  preference: "system" as LanguagePreference,
  language: "en" as Language,
  setPreference: (_value: LanguagePreference) => {},
  t: translators.en,
});
/** Embedded content follows the host language without changing the document or preferences. */
export function ContentLanguageProvider({
  language,
  children,
}: {
  language: Language;
  children: ReactNode;
}) {
  const defaults = useContext(LanguageContext);
  return (
    <LanguageContext.Provider
      value={{ ...defaults, language, t: translators[language] }}
    >
      {children}
    </LanguageContext.Provider>
  );
}
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [preference, set] = useState(readPreference);
  const [system, setSystem] = useState(systemLanguage);
  const language = preference === "system" ? system : preference;
  useEffect(() => {
    let generation = 0;
    const changed = () => {
      const current = ++generation;
      const nativeLocale = window.nomiDesktop?.getSystemLocale?.();
      if (!nativeLocale) {
        setSystem(systemLanguage());
        return;
      }
      void nativeLocale.then(
        (locale) => {
          if (current === generation) setSystem(resolveLanguage(locale));
        },
        () => {
          if (current === generation) setSystem(systemLanguage());
        },
      );
    };
    changed();
    const sync = (event: StorageEvent) => {
      if (event.key === preferenceKey || event.key === null)
        set(readPreference());
    };
    window.addEventListener("languagechange", changed);
    window.addEventListener("storage", sync);
    return () => {
      generation++;
      window.removeEventListener("languagechange", changed);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    window.nomiDesktop?.setMenuLanguage?.(language);
  }, [language]);
  function setPreference(next: LanguagePreference) {
    set(next);
    try {
      localStorage.setItem(preferenceKey, next);
    } catch {
      /* Keep the session preference. */
    }
  }
  return (
    <LanguageContext.Provider
      value={{ preference, setPreference, language, t: translators[language] }}
    >
      {children}
    </LanguageContext.Provider>
  );
}
export const useLanguage = () => useContext(LanguageContext);
