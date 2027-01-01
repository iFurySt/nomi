import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
await build({
  entryPoints: [path("./reader.jsx")],
  // Ship the SDK artwork notice with the offline reader, including minified builds.
  banner: {
    js: `/*!\n${readFileSync(path("../../web/public/licenses/openai-apps-sdk-ui.txt"), "utf8")}\n*/`,
  },
  outfile: process.argv[2],
  bundle: true,
  minify: true,
  jsx: "automatic",
  // WebKit displays KaTeX's MathML directly, as it does in manuscript text.
  alias: { "katex/dist/katex.min.css": path("./nativeMath.css") },
  nodePaths: [path("../../../packages/ui/node_modules")],
  define: { "process.env.NODE_ENV": '"production"' },
  target: "safari18",
});

// The search actor runs this offline bundle without a WebView or a DOM.
await build({
  entryPoints: [path("./search.js")],
  outfile: join(dirname(process.argv[2]), "manuscript-search.js"),
  bundle: true,
  minify: true,
  globalName: "manuscriptSearch",
  target: "safari18",
});

// JavaScriptCore has no DOM. The sync parser clones only validated JSON and
// only needs the UTF-8 byte count for its document and interactive limits.
await build({
  entryPoints: [path("./sync.js")],
  outfile: join(dirname(process.argv[2]), "manuscript-sync.js"),
  bundle: true,
  minify: true,
  globalName: "manuscriptSync",
  target: "safari18",
  inject: [path("./sync-runtime.js")],
});
