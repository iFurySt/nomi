import React, { memo } from "react";
import { DilPlayer } from "../../../packages/ui/src/dil/DilPlayer";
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
  return (
    <DilPlayer program={typeof source === "string" ? { source } : source} />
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
        <InteractivePlayer source={source} />
      </BlockBoundary>
    </aside>
  );
});
