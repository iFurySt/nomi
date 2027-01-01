import { expect, it } from "vitest";
import { temperatureProgram } from "@nomi/core";
import {
  interactiveClipboard,
  readInteractiveClipboard,
  interactiveErrorMessage,
} from "./clipboard";

it("recognizes raw and fenced DIL while ignoring ordinary text and JSON", () => {
  const { text } = interactiveClipboard(temperatureProgram);
  expect(text).toEqual(temperatureProgram.source);
  for (const source of [text, "```dil\n" + text + "\n```"])
    expect(readInteractiveClipboard(source)).toEqual(temperatureProgram);
  expect(
    readInteractiveClipboard(JSON.stringify(temperatureProgram)),
  ).toBeNull();
  expect(readInteractiveClipboard('{"text":"hello"}')).toBeNull();
  expect(readInteractiveClipboard("ordinary prose")).toBeNull();
});

it("does not silently downgrade recognized incompatible content to text", () => {
  expect(() =>
    readInteractiveClipboard("<card><FutureWidget/></card>"),
  ).toThrow();
  expect(
    interactiveErrorMessage(new Error("Unsupported component: Stepper")),
  ).toContain("请更新 Nomi");
  expect(interactiveErrorMessage(new SyntaxError())).toContain("格式有误");
});

it("escapes markup in the HTML clipboard while preserving portable plain text", () => {
  const program = { source: "<script>&" };
  const { text, html } = interactiveClipboard(program);
  expect(text).toEqual(program.source);
  expect(html).toContain("&lt;script&gt;&amp;");
  expect(html).not.toContain("<script>");
});
