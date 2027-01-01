import { Component, useId, useState, type ReactNode } from "react";
import {
  prepareDil,
  readableInteractiveProgram,
  type InteractiveProgram,
  type StudyState,
} from "../../../core/src/interactive";
import { Document } from "./render.jsx";

type Props = {
  program: InteractiveProgram;
  state?: StudyState;
  onChange?: (next: (old: StudyState) => StudyState) => void;
};
const english = () => document.documentElement.lang.startsWith("en");

class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <span role="status">
          {english()
            ? "Unable to display this DIL block."
            : "此 DIL 交互块暂时无法显示。"}
        </span>
      );
    return this.props.children;
  }
}

function Player({ program, state, onChange }: Props) {
  const id = useId().replace(/\W/g, "");
  const [message, show] = useState("");
  const unavailable = () =>
    show(
      english()
        ? "This action is unavailable offline."
        : "离线交互块不支持此操作。",
    );
  const host = {
    openUrl: unavailable,
    issueNewTurn: unavailable,
    detail: (value: string) => show(String(value)),
    copy: async (value: string) => {
      try {
        await navigator.clipboard.writeText(String(value));
        show(english() ? "Copied" : "已复制");
      } catch {
        unavailable();
      }
    },
    error: () =>
      show(english() ? "Unable to update this block." : "交互块更新失败。"),
  };
  return (
    <>
      <Document
        program={prepareDil(program)}
        id={id}
        host={host}
        state={state}
        onChange={onChange}
      />
      {message && <div role="status">{message}</div>}
    </>
  );
}
export function IncompatibleInteractiveBlock() {
  return (
    <span role="status">
      {english()
        ? "This interactive block is incompatible with this version."
        : "此交互块与当前版本不兼容。"}
    </span>
  );
}

export function DilPlayer(
  props: Omit<Props, "program"> & { program: unknown },
) {
  const program = readableInteractiveProgram(props.program);
  if (!program) return <IncompatibleInteractiveBlock />;
  return (
    <Boundary key={program.source}>
      <Player {...props} program={program} />
    </Boundary>
  );
}
