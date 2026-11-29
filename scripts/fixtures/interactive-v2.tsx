import { LanguageProvider } from "../../packages/ui/src/i18n/language";
import "./chinese-locale";
// Authored portable examples, isolated from accounts and user documents.
import React from "react";
import { createRoot } from "react-dom/client";
import {
  bpeProgram,
  bpeDiagramProgram,
  compactBpeProgram,
  waveProgram,
  temperatureProgram,
  parseInteractiveProgram,
} from "@nomi/core";
import { InteractiveBlock } from "../../packages/ui/src/canvas/InteractiveBlock";
import "../../packages/ui/src/styles.css";
import generatedBpe from "../../packages/core/src/interactive/fixtures/generated-bpe.json";
import generatedWave from "../../packages/core/src/interactive/fixtures/generated-wave.json";
import generatedSentence from "../../packages/core/src/interactive/fixtures/generated-bpe-sentence.json";
import generatedDiagram from "../../packages/core/src/interactive/fixtures/generated-bpe-diagram.json";
const programs = {
  generatedDiagram,
  diagram: bpeDiagramProgram,
  compact: compactBpeProgram,
  generatedSentence,
  generatedBpe,
  generatedWave,
  bpe: bpeProgram,
  wave: waveProgram,
  temperature: temperatureProgram,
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
            <EditableLab key={name} name={name} />
          </main>
        </LanguageProvider>,
      );
    },
  },
});
(window as any).labFixture.show("bpe");
