import { useLanguage } from "../i18n/language";
import { useState } from "react";
import { Check, Code2, Copy } from "../components/icons";
import { parseInteractiveProgram, type InteractiveProgram } from "@nomi/core";
import { Tooltip } from "../components/Tooltip";
import { Modal } from "../components/primitives";
import { interactiveClipboard } from "./clipboard";

/** Authoring edits are separate from the learner's temporary input/progress. */
export function InteractiveTools({
  program,
  onApply,
}: {
  program: InteractiveProgram;
  onApply?: (program: InteractiveProgram) => void;
}) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState<string>();
  const [base, setBase] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const serialized = program.source;
  return (
    <>
      <div
        className="interactive-author-tools action-surface action-row"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Tooltip
          label={
            copyError
              ? t("复制失败，请重试")
              : copied
                ? t("已复制")
                : t("复制交互块")
          }
        >
          <button
            className="icon-button"
            aria-label={t("复制交互块")}
            onMouseLeave={() => setCopied(false)}
            onClick={async () => {
              try {
                const { text, html } = interactiveClipboard(program);
                if (
                  navigator.clipboard.write &&
                  typeof ClipboardItem !== "undefined"
                ) {
                  await navigator.clipboard.write([
                    new ClipboardItem({
                      "text/plain": new Blob([text], { type: "text/plain" }),
                      "text/html": new Blob([html], { type: "text/html" }),
                    }),
                  ]);
                } else {
                  await navigator.clipboard.writeText(text);
                }
                setCopied(true);
                setCopyError(false);
              } catch {
                setCopyError(true);
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
          </button>
        </Tooltip>
        {onApply && (
          <Tooltip label={t("编辑 DIL")}>
            <button
              className="icon-button"
              aria-label={t("编辑 DIL")}
              onClick={() => {
                setBase(serialized);
                setDraft(serialized);
                setError("");
              }}
            >
              <Code2 size={16} />
            </button>
          </Tooltip>
        )}
      </div>
      <Modal
        open={draft !== undefined}
        onOpenChange={(open) => {
          if (!open) setDraft(undefined);
        }}
        title="DIL"
        className="interactive-dsl-dialog"
        initialFocus="textarea"
      >
        <div
          className="interactive-dsl-editor"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            // Preserve native textarea undo/select-all; canvas shortcuts must not run.
            if (e.key !== "Escape") e.stopPropagation();
          }}
          onCopy={(e) => e.stopPropagation()}
          onPaste={(e) => e.stopPropagation()}
        >
          <textarea
            aria-label={t("交互块 DIL")}
            value={draft ?? ""}
            spellCheck={false}
            onChange={(e) => {
              setDraft(e.target.value);
              setError("");
            }}
          />
          {error && <p role="alert">{error}</p>}
          <footer>
            <button
              className="button button-secondary"
              onClick={() => setDraft(undefined)}
            >
              {t("取消")}
            </button>
            <button
              className="button button-primary"
              onClick={() => {
                try {
                  if (serialized !== base)
                    throw Error(t("内容已更新，请关闭后重新编辑。"));
                  if ((draft?.length ?? 0) > 200_000)
                    throw Error(t("DIL 内容过大。"));
                  const next = parseInteractiveProgram(draft ?? "");
                  if (next.source !== program.source) onApply?.(next);
                  setDraft(undefined);
                } catch (e) {
                  setError(
                    e instanceof SyntaxError
                      ? t("DIL 格式有误，请检查。")
                      : (e as Error).message,
                  );
                }
              }}
            >
              {t("应用")}
            </button>
          </footer>
        </div>
      </Modal>
    </>
  );
}
