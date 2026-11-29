import { app } from "electron";

export const systemLocale = () =>
  app.getPreferredSystemLanguages()[0] ?? app.getLocale();

let language: "en" | "zh-Hans" | undefined;

export function setAppLanguage(next: "en" | "zh-Hans") {
  language = next;
}

export function nativeText(english: string, chinese: string) {
  const useChinese = language
    ? language === "zh-Hans"
    : /^zh(?:-|$)/i.test(systemLocale());
  return useChinese ? chinese : english;
}
