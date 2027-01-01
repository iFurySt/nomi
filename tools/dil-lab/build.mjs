import { build } from "esbuild";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { compile, compileLessons } from "./parse.mjs";
import { frame } from "./evaluate.mjs";
const here = dirname(fileURLToPath(import.meta.url));
const [input, output, reference] = process.argv.slice(2);
if (!output)
  throw Error(
    "node tools/dil-lab/build.mjs source.dil.txt preview.html [reference-directory]",
  );
const source = readFileSync(input, "utf8"),
  book = input.endsWith(".lessons.json") ? JSON.parse(source) : null,
  programs = book ? compileLessons(book.lessons) : compile(source);
const bookTitle = book?.title;
const refs = [],
  media = {};
if (reference) {
  const files = readdirSync(reference);
  const image = (file) =>
    "data:image/jpeg;base64," +
    readFileSync(resolve(reference, file)).toString("base64");
  if (book) {
    for (const program of programs) {
      refs.push(
        program.examples.map(({ images = [] }) =>
          images.map((file) => {
            if (!files.includes(file) || !file.endsWith(".jpg"))
              throw Error("Invalid reference");
            return image(file);
          }),
        ),
      );
    }
  } else
    for (const [i, program] of programs.entries()) {
      const parts = files
        .filter((n) => n.startsWith(i + 1 + "-") && n.endsWith(".jpg"))
        .sort((a, b) => parseInt(a.split("-")[1]) - parseInt(b.split("-")[1]));
      if (!parts.length) throw Error("Missing reference for " + program.title);
      refs.push(parts.map(image));
    }
  // The private gallery's host responses are separate from the DIL input.
  if (files.includes("media.json")) {
    const {
      images = {},
      map,
      spots,
    } = JSON.parse(readFileSync(resolve(reference, "media.json"), "utf8"));
    const asset = (file) => {
      if (!files.includes(file) || !file.endsWith(".jpg"))
        throw Error("Unknown JPEG asset");
      return image(file);
    };
    media.images = Object.fromEntries(
      Object.entries(images).map(([key, file]) => [key, asset(file)]),
    );
    if (map) {
      media.map = asset(map);
      media.spots = spots;
    }
  }
}
for (const program of programs) {
  for (const state of program.saved ? [{}, program.saved] : [{}])
    frame(program, state, () => {}, { issueNewTurn: () => {} });
}
const ui = resolve(here, "../../packages/ui/node_modules");
const result = await build({
  entryPoints: [resolve(here, "app.jsx")],
  nodePaths: [ui],
  alias: {
    "highlight.js": dirname(
      createRequire(
        createRequire(resolve(ui, "lowlight/index.js")).resolve("lowlight"),
      ).resolve("highlight.js/package.json"),
    ),
  },
  bundle: true,
  minify: true,
  jsx: "automatic",
  write: false,
  outfile: "bundle.js",
  loader: { ".woff": "dataurl", ".woff2": "dataurl", ".ttf": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"' },
});
const data = JSON.stringify({ programs, refs, media, bookTitle }).replaceAll(
  "<",
  "\\u003c",
);
const part = (ext) => result.outputFiles.find((f) => f.path.endsWith(ext)).text;
writeFileSync(
  output,
  '<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'"><title>DIL · 组件对照</title><style>' +
    part(".css") +
    '</style><div id="app"></div><script type="application/json" id="payload">' +
    data +
    "</script><script>" +
    part(".js").replace(/<\/script/gi, "<\\/script") +
    "</script></html>",
  { mode: 0o600 },
);
console.log(
  programs.length +
    " sections · " +
    refs.length +
    " references · " +
    programs.flatMap((p) => p.diagnostics).join(", "),
);
