import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { noteRuntimeVitePlugin } from "../../scripts/note-export-runtime.mjs";
import { pdfAssetsVitePlugin } from "../../scripts/pdf-assets.mjs";

export default defineConfig(({ command }) => ({
  base: "./",
  // An open desktop window starts an image worker on demand, even after
  // another build has cleaned dist. Version this URL with the message protocol.
  worker: {
    rolldownOptions: {
      output: {
        entryFileNames: ({ name }) =>
          name === "image.worker"
            ? "assets/image.worker-v1.js"
            : "assets/[name]-[hash].js",
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,p8,p12,mobileprovision}",
        "**/.apple/**",
        "**/.harness/**",
        "**/.nomi/**",
        "**/.git/**",
        "**/nomi-vault.*",
        "**/chatgpt/**",
        "**/*.sqlite*",
        "**/.artifacts/**",
      ],
    },
  },
  preview: { host: "127.0.0.1" },
  plugins: [
    noteRuntimeVitePlugin(),
    pdfAssetsVitePlugin(),
    {
      name: "nomi-font-licenses",
      apply: "build",
      generateBundle() {
        for (const [family, folder] of [
          ["Spectral", "spectral"],
          ["DM-Sans", "dm-sans"],
        ]) {
          const license = new URL(
            `../../packages/ui/src/assets/fonts/${folder}/OFL.txt`,
            import.meta.url,
          );
          this.emitFile({
            type: "asset",
            fileName: `assets/${family}-OFL.txt`,
            source: readFileSync(license),
          });
        }
      },
    },
    react(),
    tailwind(),
    {
      name: "nomi-content-security-policy",
      transformIndexHtml(html) {
        const policy = [
          "default-src 'self'",
          command === "serve"
            ? "script-src 'self' 'unsafe-inline'"
            : "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "media-src 'self' blob:",
          "img-src 'self' data: blob:",
          "worker-src 'self' blob:",
          "font-src 'self' data: blob:",
          command === "serve"
            ? "connect-src 'self' ws://127.0.0.1:5173"
            : "connect-src 'self'",
          "object-src 'none'",
          "base-uri 'none'",
          "frame-src https://www.openstreetmap.org https://maps.google.com https://www.youtube-nocookie.com https://player.bilibili.com https://open.spotify.com https://embed.music.apple.com https://embed.podcasts.apple.com https://embed.figma.com https://docs.google.com",
        ].join("; ");
        return html.replace("__NOMI_CSP__", policy);
      },
    },
  ],
}));
