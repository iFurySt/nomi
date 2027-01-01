import { useLanguage } from "../i18n/language";
import { memo, useEffect, useRef, useState } from "react";
import {
  readableInteractiveProgram,
  type StoredInteractiveProgram,
  type InteractiveProgram,
  type StudyState,
} from "@nomi/core";
import {
  readLearningState,
  saveLearningState,
  type StoragePort,
} from "@nomi/platform";
import { DilPlayer, IncompatibleInteractiveBlock } from "../dil/DilPlayer";
import "../interactive/author.css";
import { InteractiveTools } from "../interactive/InteractiveTools";
const storage: StoragePort = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};
export function InteractiveBlock(
  props: Omit<Parameters<typeof StatefulBlock>[0], "program"> & {
    program: StoredInteractiveProgram;
  },
) {
  const program = readableInteractiveProgram(props.program);
  if (!program)
    return (
      <div className="canvas-interactive">
        <IncompatibleInteractiveBlock />
      </div>
    );
  return (
    <StatefulBlock
      key={JSON.stringify([
        props.profile,
        props.documentId,
        props.blockId,
        program.source,
      ])}
      {...props}
      program={program}
    />
  );
}
const StatefulBlock = memo(
  function InteractiveBlock({
    program,
    profile,
    documentId,
    blockId,
    onApply,
  }: {
    program: InteractiveProgram;
    profile: string;
    documentId: string;
    blockId: string;
    onApply?: (program: InteractiveProgram) => void;
  }) {
    const { t } = useLanguage();
    // Stable document + block scope means two placements share one learner state.
    const scope = JSON.stringify([profile, documentId, blockId]);
    const [loaded] = useState(() => readLearningState(storage, scope, program));
    const [state, setState] = useState(loaded.state),
      [error, setError] = useState(loaded.error);
    const current = useRef({
      state,
      program,
      blocked: !!loaded.error,
      dirty: false,
    });
    const apply = (value: StudyState) => {
      current.current.state = value;
      current.current.dirty = true;
      setState(value);
    };
    const commit = () => {
      const c = current.current;
      if (!c.dirty || c.blocked) return;
      const error = saveLearningState(storage, scope, c.program, c.state);
      setError(error);
      if (!error) {
        c.dirty = false;
        window.dispatchEvent(
          new CustomEvent("nomi-study-change", { detail: scope }),
        );
      }
    };
    useEffect(() => {
      const flush = () => {
        const c = current.current;
        if (c.dirty && !c.blocked)
          saveLearningState(storage, scope, c.program, c.state);
      };
      const update = (event: Event) => {
        if ((event as CustomEvent).detail !== scope) return;
        const next = readLearningState(storage, scope, current.current.program);
        current.current.state = next.state;
        current.current.blocked = !!next.error;
        setState(next.state);
        setError(next.error);
      };
      window.addEventListener("pagehide", flush);
      window.addEventListener("nomi-study-change", update);
      return () => {
        flush();
        window.removeEventListener("pagehide", flush);
        window.removeEventListener("nomi-study-change", update);
      };
    }, [scope]);
    return (
      <div className="canvas-interactive interactive-authorable">
        <InteractiveTools program={program} onApply={onApply} />
        {error && (
          <div className="learning-alert" role="alert">
            {error}
            <button
              onClick={() => {
                apply({});
                current.current.blocked = false;
                commit();
              }}
            >
              {t("恢复默认进度")}
            </button>
          </div>
        )}
        <DilPlayer
          program={program}
          state={state}
          onChange={(next) => {
            apply(next(current.current.state));
            commit();
          }}
        />
      </div>
    );
  },
  (a, b) =>
    a.onApply === b.onApply &&
    a.profile === b.profile &&
    a.documentId === b.documentId &&
    a.blockId === b.blockId &&
    (a.program === b.program ||
      JSON.stringify(a.program) === JSON.stringify(b.program)),
);
