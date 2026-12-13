import { expect, it } from "vitest";
import {
  translationFormat,
  translationResult,
  translationSeparator,
} from "./translation";

it("uses both ends of the selected direction, including Chinese variants", () => {
  expect(translationFormat("zh-Hant", "ja", "zh-Hans")).toBe("expressions");
  expect(translationFormat("en", "zh-Hant", "zh-Hans")).toBe("reading");
  expect(translationFormat("en", "ja", "zh-Hans")).toBe("plain");
  expect(translationFormat("zh-Hant", "zh-Hans", "zh-Hans")).toBe("plain");
  expect(translationFormat(null, "en", "en")).toBe("reading");
  expect(translationFormat("ja", "fr", "ja")).toBe("expressions");
});

it("keeps the separator out of streaming text at every chunk boundary", () => {
  const primary = "see you\nsoon";
  const formal = "I look forward to seeing you soon.";
  const reply = primary + "\r\n" + translationSeparator + "\r\n" + formal;
  for (let i = 1; i <= reply.length; i++) {
    const partial = translationResult(reply.slice(0, i), "expressions", true);
    expect(partial.primary.trimEnd()).toBe(primary.slice(0, i).trimEnd());
    expect(formal.startsWith(partial.formal ?? "")).toBe(true);
  }
  expect(translationResult(reply, "expressions")).toEqual({ primary, formal });
});

it("separates reading notes from reusable text and accepts unstructured responses", () => {
  const primary = "方便的";
  const note = "/ˈhændi/ · It comes in handy.";
  const text = primary + "\n" + translationSeparator + "\n" + note;
  expect(translationResult(text, "reading")).toEqual({ primary, note });
  expect(translationResult(text, "plain")).toEqual({ primary: text });
  expect(translationResult(primary, "expressions")).toEqual({ primary });
});
