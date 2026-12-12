import React, { memo, useMemo, useState } from "react";
import {
  hydrateStudyState,
  runStudyAction,
  setStudyValue,
} from "../../../packages/core/src/interactive/runtime";
import { parseInteractiveProgram } from "../../../packages/core/src/interactive/validate";
import { ContentLanguageProvider } from "../../../packages/ui/src/i18n/language";
import { InteractiveRenderer } from "../../../packages/ui/src/interactive/InteractiveRenderer";
import "../../../packages/ui/src/interactive/learning.css";
import "./interactiveSection.css";

export class BlockBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return <span role="status">{this.props.fallback}</span>;
    return this.props.children;
  }
}

export function InteractivePlayer({ source }) {
  const program = useMemo(() => parseInteractiveProgram(source), [source]);
  const [state, setState] = useState(() => hydrateStudyState(program));
  return (
    <InteractiveRenderer
      program={program}
      state={state}
      onSet={(key, value) =>
        setState((s) => setStudyValue(program, s, key, value))
      }
      onAction={(id) => setState((s) => runStudyAction(program, s, id))}
      onCommit={() => {}}
    />
  );
}

// A new definition starts with its own state. Re-rendering adjacent Markdown
// keeps the same player and its controls mounted.
export const InteractiveSection = memo(function InteractiveSection({ source }) {
  const english = document.documentElement.lang === "en";
  return (
    <aside
      className="manuscript-interactive"
      aria-label={english ? "Interactive block" : "交互块"}
    >
      <BlockBoundary
        key={source}
        fallback={
          english
            ? "Unable to display this interactive block."
            : "此交互块暂时无法显示。"
        }
      >
        <ContentLanguageProvider language={english ? "en" : "zh-Hans"}>
          <InteractivePlayer source={source} />
        </ContentLanguageProvider>
      </BlockBoundary>
    </aside>
  );
});
