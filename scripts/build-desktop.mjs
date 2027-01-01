import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { cpSync, copyFileSync, mkdirSync, readFileSync } from "node:fs";

const root = fileURLToPath(new URL("../", import.meta.url));
await import("./build-mcp.mjs");
await build({
  entryPoints: {
    main: resolve(root, "apps/desktop/src/main.ts"),
    documents: resolve(root, "apps/desktop/src/document-worker.ts"),
    translation: resolve(root, "apps/desktop/src/translation-preload.ts"),
    preload: resolve(root, "apps/desktop/src/preload.ts"),
  },
  outdir: resolve(root, "apps/desktop/dist"),
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
  outExtension: { ".js": ".cjs" },
});

const brandDir = resolve(root, "apps/desktop/dist/brand");
mkdirSync(brandDir, { recursive: true });
cpSync(
  resolve(root, "packages/ui/src/assets/fonts/spectral"),
  resolve(brandDir, "spectral"),
  { recursive: true },
);
copyFileSync(
  resolve(
    root,
    `packages/ui/src/assets/brand/nomi-companion-v1/${process.platform === "darwin" ? "app-icon-macos-1024.png" : "app-icon-dark-512.png"}`,
  ),
  resolve(brandDir, "app-icon.png"),
);

copyFileSync(
  resolve(root, "apps/mcp/dist/main.mjs"),
  resolve(root, "apps/desktop/dist/mcp.mjs"),
);

copyFileSync(
  resolve(root, "apps/mcp/dist/LICENSES.txt"),
  resolve(root, "apps/desktop/dist/mcp-LICENSES.txt"),
);

if (process.platform === "darwin") {
  const headers =
    process.env.NOMI_NODE_HEADERS ||
    resolve(dirname(process.execPath), "../include/node");
  const { minimumSystemVersion } = JSON.parse(
    readFileSync(resolve(root, "apps/desktop/packaging/config.json"), "utf8"),
  );
  execFileSync(
    "xcrun",
    [
      "clang++",
      "-std=c++17",
      "-fobjc-arc",
      "-shared",
      "-undefined",
      "dynamic_lookup",
      "-DNAPI_VERSION=8",
      `-mmacosx-version-min=${minimumSystemVersion}`,
      "-arch",
      process.arch === "x64" ? "x86_64" : "arm64",
      "-I",
      headers,
      "-framework",
      "Cocoa",
      "-framework",
      "ApplicationServices",
      "-framework",
      "Carbon",
      "-framework",
      "NaturalLanguage",
      "-framework",
      "ImageIO",
      "-framework",
      "CoreGraphics",
      resolve(root, "apps/desktop/native/heic-preview.mm"),
      resolve(root, "apps/desktop/native/selection.mm"),
      "-o",
      resolve(root, "apps/desktop/dist/selection.node"),
    ],
    { stdio: "inherit" },
  );
}
