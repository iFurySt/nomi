import { parse } from "../../packages/core/src/dil/parse.mjs";
export { parse };
export function compile(source) {
  const headings = [...source.matchAll(/^# (\d+)\. (.+)$/gm)];
  if (!headings.length) return [{ title: "DIL", source, ...parse(source) }];
  return headings.map((m, i) => {
    const summary = source.indexOf("\n# 能力总结", m.index);
    const raw = source
      .slice(
        m.index,
        headings[i + 1]?.index ?? (summary < 0 ? source.length : summary),
      )
      .trimEnd();
    const body = raw.slice(m[0].length).replace(/\n---\s*$/, "");
    return { title: m[2], source: raw, ...parse(body) };
  });
}

// Cards in one answer share all @body bindings, including those used by a later diagram.
export function compileLessons(lessons) {
  return lessons.map(({ title, declarations, examples, progress = {} }) => {
    const body = parse(declarations);
    const parts = examples.map(({ source }) => parse(source));
    if (
      parts.some(
        (p) => p.nodes.length !== 1 || !p.nodes[0].name || p.defs.length,
      )
    )
      throw Error("Expected a single component per example");
    const saved = Object.fromEntries(
      body.defs
        .filter(
          ({ ids }) => ids.length === 2 && Object.hasOwn(progress, ids[0]),
        )
        .map(({ ids }) => [ids[0], progress[ids[0]]]),
    );
    return {
      title,
      declarations,
      examples,
      saved,
      defs: body.defs,
      nodes: parts.map((p) => p.nodes[0]),
      diagnostics: parts.flatMap((p) => p.diagnostics),
    };
  });
}
