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
import { dirname, resolve } from "node:path";
export function build(options) {
  return esbuild({
    ...options,
    plugins: [
      ...(options.plugins ?? []),
      noteRuntimeEsbuildPlugin(),
      {
        name: "nomi-inline-worker",
        setup(build) {
          build.onResolve({ filter: /\?worker&inline$/ }, (args) => ({
            path: resolve(args.resolveDir, args.path.split("?")[0]),
            namespace: "inline-worker",
          }));
          build.onLoad(
            { filter: /.*/, namespace: "inline-worker" },
            async ({ path }) => {
              const result = await esbuild({
                entryPoints: [path],
                bundle: true,
                write: false,
              });
              return {
                contents: `export default class extends Worker {
              constructor(){
                const url = URL.createObjectURL(new Blob([${JSON.stringify(result.outputFiles[0].text)}],{type:"text/javascript"}));
                try { super(url); } finally { URL.revokeObjectURL(url); }
              }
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
