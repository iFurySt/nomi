import { afterEach, expect, it, vi } from "vitest";
import { automaticTarget, type TranslationLanguages } from "@nomi/core";
import {
  languagePreferences,
  languagesKey,
  translationPreferences,
} from "./translation-preference";

afterEach(() => vi.unstubAllGlobals());

function storage(values: Record<string, string>) {
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values[key] ?? null,
  });
}

it("chooses one preferred language for native text and the native language for everything else", () => {
  const prefs: TranslationLanguages = {
    native: "zh-Hant",
    targets: ["ja", "en"],
  };
  expect(automaticTarget("zh-Hans", prefs)).toBe("ja");
  expect(automaticTarget("zh-Hant", prefs)).toBe("ja");
  expect(automaticTarget("ja", prefs)).toBe("zh-Hant");
  expect(automaticTarget("de", prefs)).toBe("zh-Hant");
  expect(automaticTarget("", prefs)).toBe("zh-Hant");
});

it("keeps the prior language choice until the user saves an ordered list", () => {
  storage({ "nomi.translation-language": "ja" });
  expect(languagePreferences()).toEqual({ native: "zh-Hans", targets: ["ja"] });
  storage({ "nomi.translation-language": "zh-Hant" });
  expect(languagePreferences()).toEqual({ native: "zh-Hant", targets: ["en"] });
  storage({
    "nomi.translation-language": "ja",
    [languagesKey]: JSON.stringify({
      native: "fr",
      targets: ["auto", "__proto__", "en", "fr", "en", "ja"],
    }),
  });
  expect(languagePreferences()).toEqual({
    native: "fr",
    targets: ["en", "ja"],
  });
  for (const value of [
    "invalid",
    '{"native":"auto","targets":["ja"]}',
    '{"native":"en","targets":[]}',
  ]) {
    storage({ [languagesKey]: value });
    expect(languagePreferences()).toEqual({
      native: "zh-Hans",
      targets: ["en"],
    });
  }
});

it("removes the former built-in direction without replacing custom instructions", () => {
  const prefix =
    "Translate Chinese into English, other languages into Simplified Chinese. ";
  const prompt = prefix + "Keep punctuation.";
  storage({
    "nomi.translation-inference": JSON.stringify({ model: "example", prompt }),
  });
  expect(translationPreferences()).toMatchObject({
    model: "example",
    prompt: "Keep punctuation.",
  });
  storage({
    "nomi.translation-inference": JSON.stringify({ version: 2, prompt }),
  });
  expect(translationPreferences().prompt).toBe(prompt);
});
