import { LanguageProvider } from "../../packages/ui/src/i18n/language";
import "./chinese-locale";
// Authored DIL examples, isolated from accounts and user documents.
import React from "react";
import { createRoot } from "react-dom/client";
import { temperatureProgram, parseInteractiveProgram } from "@nomi/core";
import { InteractiveBlock } from "../../packages/ui/src/canvas/InteractiveBlock";
import "../../packages/ui/src/styles.css";
import "../../packages/ui/src/writing/writing.css";
import "../../packages/ui/src/canvas/canvas.css";
const programs = {
  temperature: temperatureProgram,
  layout: {
    source: `**水平布局**

<row gap={2}>
  {#each ["A","B","C"] as item}
    <box flex={1} background="surface-secondary" radius="md" padding={4} align="center">{item}</box>
  {/each}
</row>`,
  },
  mixed: {
    source: `<card><title>Agent Dashboard</title><caption>Personal AI Assistant</caption></card>

**表格**

<table>
  <table-row><table-cell>Model</table-cell><table-cell>Status</table-cell></table-row>
  <table-row><table-cell>Model A</table-cell><table-cell>Ready</table-cell></table-row>
</table>

**时间线**

<list connector="solid" marker="number">
  <list-item>Receive user request</list-item>
  <list-item>Analyze intent</list-item>
</list>`,
  },
  steps: {
    source:
      "{@body const [x,setX]=DIL.useState(0)}<card><button onClick={()=>setX(x+1)}>Next</button><text>{x}</text></card>",
  },
  diagram: {
    source:
      '<CodeBlock language="mermaid">flowchart TD\nA[Query] --> B[Attention]\nC[Key] --> B</CodeBlock>',
  },
};
function EditableLab({ name }: { name: keyof typeof programs }) {
  const [program, setProgram] = React.useState(() =>
    parseInteractiveProgram(programs[name]),
  );
  return (
    <InteractiveBlock
      program={program}
      profile="fixture"
      documentId="v2"
      blockId={name}
      onApply={setProgram}
    />
  );
}
const root = createRoot(document.getElementById("root")!);
Object.assign(window, {
  labFixture: {
    show: (name: keyof typeof programs) => {
      root.render(
        <LanguageProvider>
          <main style={{ padding: 24, maxWidth: 900, margin: "auto" }}>
            <p>上文</p>
            <InteractiveBlock
              profile="fixture"
              documentId="v2"
              blockId="old"
              program={{ schema: "nomi-interactive-ir/draft-2", nodes: [] }}
            />
            <div className="notes-main">
              <article
                className="writing-article"
                style={{ width: "100%", padding: 0 }}
              >
                <section className="writing-block writing-block-interactive">
                  <EditableLab key={name} name={name} />
                </section>
              </article>
            </div>
            <InteractiveBlock
              profile="fixture"
              documentId="v2"
              blockId="future"
              program={{ source: "<FutureWidget/>" }}
            />
            <p>下文</p>
          </main>
        </LanguageProvider>,
      );
    },
  },
});
(window as any).labFixture.show("temperature");
