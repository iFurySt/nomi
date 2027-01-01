import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as catalog from "./icons";
import * as artwork from "../assets/icons/openai";

describe("workspace icons", () => {
  it("shares the same SDK actions across toolbar, content and reader", () => {
    expect(catalog.Share).toBe(artwork.Share);
    expect(catalog.Send).toBe(artwork.Messaging);
    expect(catalog.Link2Off).toBe(artwork.Unlink);
    expect(catalog.Link2).toBe(catalog.Link);
    expect(catalog.CodeXml).toBe(catalog.Code);
    expect(catalog.Expand).toBe(catalog.Maximize2);
  });

  it("keeps Lucide imports inside the catalog and specialist image drawings", () => {
    const exceptions = new Set([
      "components/icons.ts",
      "components/CompressImageIcon.ts",
      "components/RestoreImageIcon.ts",
    ]);
    for (const relative of [
      "../",
      "../../../../apps/ios/Reader/",
      "../../../../apps/web/src/",
    ]) {
      const root = fileURLToPath(new URL(relative, import.meta.url));
      for (const file of readdirSync(root, {
        recursive: true,
        encoding: "utf8",
      })) {
        if (
          !/\.[jt]sx?$/.test(file) ||
          (relative === "../" && exceptions.has(file))
        )
          continue;
        const source = readFileSync(join(root, file), "utf8");
        expect(source, file).not.toMatch(/from\s+["']lucide-react(?:\/|["'])/);
      }
    }
  });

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
