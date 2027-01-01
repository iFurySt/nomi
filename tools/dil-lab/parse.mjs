// Markdown + DIL. Parse JavaScript expressions as data, never as executable text.
import { parsers } from "prettier/plugins/babel";
function expression(text) {
  const ast = parsers.babel.parse("(" + text + "\n)", {}).program.body;
  if (ast.length !== 1 || ast[0].type !== "ExpressionStatement")
    throw Error("Invalid expression");
  return JSON.parse(
    JSON.stringify(ast[0].expression, (k, v) =>
      ["start", "end", "loc", "extra", "comments", "tokens"].includes(k)
        ? undefined
        : v,
    ),
  );
}
export function parse(source) {
  if (source.length > 200000) throw Error("Source too large");
  let i = 0;
  const defs = [],
    diagnostics = [];
  const fail = (why) => {
    throw Error(
      why +
        " (line " +
        source.slice(0, i).split("\n").length +
        "): " +
        source.slice(i, i + 60),
    );
  };
  function take(re) {
    re.lastIndex = i;
    const m = re.exec(source);
    if (m) i = re.lastIndex;
    return m;
  }
  function eat(token) {
    if (!source.startsWith(token, i)) return false;
    i += token.length;
    return true;
  }
  function until(end) {
    const j = source.indexOf(end, i);
    if (j < 0) fail("Expected " + end);
    const value = source.slice(i, j);
    i = j + end.length;
    return value;
  }
  function brace(depth = 0) {
    if (depth > 64 || !eat("{")) fail("Expected expression");
    const start = i;
    while (i < source.length) {
      const c = source[i];
      if (c === "}") {
        i++;
        return source.slice(start, i - 1).trim();
      }
      if (c === "{") {
        brace(depth + 1);
        continue;
      }
      i++;
      if (['"', "'", "\x60"].includes(c)) {
        while (i < source.length) {
          if (eat(c)) break;
          if (eat("\\")) i++;
          else if (c === "\x60" && eat("$")) {
            if (source[i] === "{") brace(depth + 1);
          } else i++;
        }
      }
    }
    fail("Unclosed expression");
  }
  function tag(name, depth) {
    const attrs = Object.create(null);
    for (;;) {
      take(/\s*/y);
      if (eat("/>")) return { name, attrs, children: [] };
      if (eat(">")) break;
      const key = take(/[\w:-]+/y)?.[0];
      if (!key) fail("Expected attribute");
      take(/\s*/y);
      let val = true;
      if (eat("=")) {
        take(/\s*/y);
        const numeric = take(/-?[0-9]+(?:\.[0-9]+)?(?=[\s/>])/y);
        val = numeric
          ? Number(numeric[0])
          : eat('"')
            ? until('"')
            : eat("'")
              ? until("'")
              : { expr: expression(brace()) };
      }
      if (
        name === "math" &&
        key === "value" &&
        typeof val === "string" &&
        /\\\\[a-zA-Z]/.test(val)
      )
        val = val.replaceAll("\\\\", "\\");
      if (name === "card" && key === "align")
        diagnostics.push("card.align 已忽略");
      else attrs[key] = val;
    }
    if (name === "CodeBlock")
      return { name, attrs, raw: until("</CodeBlock>") };
    const children = sequence(depth + 1);
    if (!eat("</" + name + ">")) fail("Expected closing " + name);
    return { name, attrs, children };
  }
  function sequence(depth) {
    if (depth > 64) fail("Too deep");
    const out = [];
    let buffer = "";
    const flush = () => {
      if (buffer) out.push(buffer);
      buffer = "";
    };
    while (i < source.length) {
      if (source.startsWith("</", i) || /^\{[:/]/.test(source.slice(i, i + 2)))
        break;
      const fence = take(/(\x60{3,}|~{3,})([^\n]*)\n/y);
      if (fence) {
        flush();
        out.push({
          name: "CodeBlock",
          attrs: { language: fence[2].trim() },
          raw: until("\n" + fence[1]),
        });
        continue;
      }
      if (eat("\x60")) {
        buffer += "\x60" + until("\x60") + "\x60";
        continue;
      }
      if (eat("\\[")) {
        flush();
        out.push({
          name: "math",
          attrs: { block: true, value: until("\\]").trim() },
        });
        continue;
      }
      if (eat("\\(")) {
        flush();
        out.push({ name: "math", attrs: { value: until("\\)") } });
        continue;
      }
      const start = take(/<([a-zA-Z][\w-]*)(?=[\s/>])/y);
      if (start) {
        flush();
        out.push(tag(start[1], depth));
        continue;
      }
      if (source[i] !== "{") {
        buffer += source[i++];
        continue;
      }
      flush();
      const body = brace();
      if (body.startsWith("@body ")) {
        const def = /^@body\s+const\s+(\[[^\]]+\]|\w+)\s*=\s*([\s\S]+)$/.exec(
          body,
        );
        if (!def) fail("Unknown declaration");
        defs.push({ ids: def[1].match(/\w+/g), value: expression(def[2]) });
      } else if (body.startsWith("#each ")) {
        const match = /^#each\s+([\s\S]+)\s+as\s+(\w+)(?:\s*,\s*(\w+))?$/.exec(
          body,
        );
        if (!match) fail("Unknown loop");
        out.push({
          each: expression(match[1]),
          item: match[2],
          index: match[3],
          children: sequence(depth + 1),
        });
        if (!eat("{/each}")) fail("Unclosed each");
      } else if (body.startsWith("#if ")) {
        const branches = [];
        let condition = body.slice(4);
        for (;;) {
          branches.push({
            test: condition ? expression(condition) : null,
            children: sequence(depth + 1),
          });
          const end = brace();
          if (end === "/if") break;
          if (!/^:else(?: if .+)?$/.test(end)) fail("Bad branch");
          condition = end.slice(9);
        }
        out.push({ branches });
      } else out.push({ expr: expression(body) });
    }
    flush();
    return out;
  }
  const nodes = sequence(0);
  if (i !== source.length) fail("Unexpected end");
  return { defs, nodes, diagnostics };
}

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
