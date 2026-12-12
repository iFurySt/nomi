import { app } from "electron";

export const systemLocale = () =>
  app.getPreferredSystemLanguages()[0] ?? app.getLocale();

let language: "en" | "zh-Hans" | undefined;

export function setAppLanguage(next: "en" | "zh-Hans") {
  language = next;
}

export function usesChinese() {
  return language ? language === "zh-Hans" : /^zh(?:-|$)/i.test(systemLocale());
}

export function nativeText(english: string, chinese: string) {
  return usesChinese() ? chinese : english;
}
