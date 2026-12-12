import { codeHighlight } from "./highlight";

const names: Record<string, string> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  python: "Python",
  cpp: "C++",
  csharp: "C#",
  css: "CSS",
  xml: "HTML / XML",
  json: "JSON",
  bash: "Bash",
  go: "Go",
  java: "Java",
  sql: "SQL",
  swift: "Swift",
  rust: "Rust",
  markdown: "Markdown",
  yaml: "YAML",
  plaintext: "Plain text",
};
const aliases: Record<string, string> = {
  js: "javascript",
  ts: "typescript",
  py: "python",
  html: "xml",
  sh: "bash",
  yml: "yaml",
  md: "markdown",
  text: "plaintext",
};

export function codeLanguages(language?: string | null) {
  const value = aliases[language ?? ""] ?? language ?? "";
  const options = [
    { value: "", label: "Auto" },
    ...[
      ...new Set([
        "plaintext",
        ...codeHighlight.listLanguages(),
        ...(value ? [value] : []),
      ]),
    ].map((value) => ({
      value,
      label: names[value] ?? value,
      keywords: value,
    })),
  ];
  return { value, options };
}
