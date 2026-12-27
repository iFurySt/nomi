// Keep fixture bundles aligned with the renderer's local image and KaTeX fonts.
export const uiFixtureAssetLoaders = {
  ".png": "file",
  ".svg": "file",
  ".woff2": "file",
  ".woff": "file",
  ".ttf": "file",
};

// The full App includes the offline article exporter, even in unrelated routes.
import { build as esbuild } from "esbuild";
import { noteRuntimeEsbuildPlugin } from "./note-export-runtime.mjs";
import { copyPdfAssets } from "./pdf-assets.mjs";
import { dirname, join, resolve } from "node:path";
export function build(options) {
  return esbuild({
    ...options,
    plugins: [
      ...(options.plugins ?? []),
      noteRuntimeEsbuildPlugin(),
      {
        name: "nomi-image-worker",
        setup(build) {
          build.onResolve({ filter: /\?worker$/ }, (args) => ({
            path: resolve(args.resolveDir, args.path.split("?")[0]),
            namespace: "image-worker",
          }));
          build.onLoad(
            { filter: /.*/, namespace: "image-worker" },
            async ({ path }) => {
              await esbuild({
                entryPoints: [path],
                bundle: true,
                format: "esm",
                loader: { ".wasm": "dataurl" },
                outfile: join(dirname(options.outfile), "image.worker.js"),
              });
              return {
                contents: `export default class extends Worker {
                  constructor() { super("./image.worker.js", { type: "module" }); }
                }`,
              };
            },
          );
        },
      },
      {
        name: "nomi-pdf-fixture-assets",
        setup(build) {
          let used = false;
          build.onResolve({ filter: /^pdfjs-dist$/ }, () => {
            used = true;
          });
          build.onEnd(async (result) => {
            if (used && !result.errors.length && options.outfile)
              await copyPdfAssets(dirname(options.outfile));
          });
        },
      },
    ],
  });
}
