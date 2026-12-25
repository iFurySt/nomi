import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as catalog from "./icons";
import * as artwork from "../assets/icons/openai";

describe("workspace icons", () => {
  it("ships only the OpenAI drawings used by the workspace catalog", () => {
    const selected = new Set(Object.values(catalog));
    for (const icon of Object.values(artwork))
      expect(selected.has(icon)).toBe(true);
  });

  it("draws every SDK icon at the requested size using the surrounding text color", () => {
    for (const [name, Icon] of Object.entries(artwork)) {
      const svg = renderToStaticMarkup(<Icon size={17} className="sample" />);
      expect(svg, name).toContain('aria-hidden="true"');
      expect(svg, name).toContain('class="sample"');
      expect(svg, name).toContain('width="17" height="17"');
      expect(svg, name).toContain('fill="currentColor"');
      expect(svg, name).toMatch(/<path [^>]*d="[Mm]/);
      expect(svg, name).not.toMatch(/fill="#|stroke=|<image|<use/);
    }
  });

  it("leaves explicit accessible names visible and distinguishes pin states", () => {
    const pin = renderToStaticMarkup(<catalog.Pin aria-label="Pinned item" />);
    expect(pin).not.toContain("aria-hidden");
    expect(pin).toContain('aria-label="Pinned item"');
    expect(catalog.Pin).not.toBe(catalog.PinFilled);
  });
});
