import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { pdfAssetsVitePlugin } from "../../scripts/pdf-assets.mjs";

// Build the public entry separately. It has no desktop bridge or app bootstrap.
export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [
    react(),
    tailwind(),
    pdfAssetsVitePlugin(),
    {
      name: "reader-licenses",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "openai-apps-sdk-ui.txt",
          source: readFileSync(
            new URL("./public/licenses/openai-apps-sdk-ui.txt", import.meta.url),
          ),
        });
        for (const name of ["dm-sans", "spectral"])
          this.emitFile({
            type: "asset",
            fileName: name + "-OFL.txt",
            source: readFileSync(
              new URL(
                "../../packages/ui/src/assets/fonts/" + name + "/OFL.txt",
                import.meta.url,
              ),
            ),
          });
      },
    },
  ],
  build: {
    outDir: "../sync-server/internal/syncserver/reader/dist",
    emptyOutDir: true,
    cssCodeSplit: false,
    rolldownOptions: {
      input: "../../packages/ui/src/reader/index.tsx",
      output: {
        entryFileNames: "reader.js",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".css"))
            ? "reader.css"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
});
