import { HintButton } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";
import { useEffect, useState, useRef } from "react";
import { ListOrdered, WrapText } from "../components/icons";
import { Select } from "../components/Select";
import { codeLanguages } from "./codeLanguages";
import { CodeCopy } from "./CodeCopy";
import "./code.css";

export function CodeToolbar({
  source,
  language,
  caption,
  wrap,
  lineNumbers,
  collapsed,
  onChange,
  readOnlyCaption = false,
}: {
  source: string;
  readOnlyCaption?: boolean;
  language?: string | null;
  caption: string;
  wrap: boolean;
  lineNumbers: boolean;
  collapsed: boolean;
  onChange: (attrs: Record<string, unknown>) => void;
}) {
  const { t } = useLanguage();
  const cancelCaption = useRef(false);
  const [draft, setDraft] = useState(caption);
  const [editingCaption, setEditingCaption] = useState(false);
  useEffect(() => setDraft(caption), [caption]);
  const { value, options } = codeLanguages(language);
  return (
    <div className="code-toolbar" contentEditable={false}>
      <HintButton
        type="button"
        className="code-tool code-fold"
        aria-label={collapsed ? t("展开代码") : t("折叠代码")}
        aria-expanded={!collapsed}
        onClick={(event) => {
          // Reserve the current viewport before removing the code, otherwise
          // the browser clamps scrollTop when the document gets shorter.
          if (!collapsed) {
            const block = event.currentTarget.closest(".writing-code-block");
            const article = block?.closest<HTMLElement>(".writing-article");
            const pane = article?.closest<HTMLElement>(".notes-scroll");
            if (block && article && pane && pane.scrollTop > 0) {
              const below = pane.scrollHeight - pane.clientHeight - pane.scrollTop;
              if (block.getBoundingClientRect().height > below)
                article.style.setProperty("--fold-offset", `${pane.scrollTop}px`);
            }
          }
          onChange({ collapsed: !collapsed });
        }}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1 2.5h8L5 7.5Z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" />
        </svg>
      </HintButton>
      <input
        className="code-caption"
        aria-label={t("代码块说明")}
        placeholder={
          editingCaption && !readOnlyCaption
            ? t("Please enter the code block name")
            : t("Code block")
        }
        onFocus={() => setEditingCaption(true)}
        value={draft}
        readOnly={readOnlyCaption}
        tabIndex={readOnlyCaption ? -1 : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditingCaption(false);
          if (cancelCaption.current) {
            cancelCaption.current = false;
            return;
          }
          if (draft !== caption) onChange({ caption: draft });
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (!e.nativeEvent.isComposing && e.key === "Enter")
            e.currentTarget.blur();
          if (e.key === "Escape") {
            cancelCaption.current = true;
            setDraft(caption);
            e.currentTarget.blur();
          }
        }}
      />
      <Select
        className="code-language"
        label={t("代码语言")}
        value={value}
        options={options}
        searchable
        variant="subtle"
        onValueChange={(language) => onChange({ language: language || null })}
      />
      {!collapsed && (
        <>
          <span className="code-tool-divider" />
          <HintButton
            type="button"
            className="code-tool"
            aria-label={t("代码自动换行")}
            title={t("自动换行")}
            aria-pressed={wrap}
            onClick={() => onChange({ wrap: !wrap })}
          >
            <WrapText size={16} />
          </HintButton>
          <HintButton
            type="button"
            className="code-tool"
            aria-label={t("显示行号")}
            title={t("显示行号")}
            aria-pressed={lineNumbers}
            onClick={() => onChange({ lineNumbers: !lineNumbers })}
          >
            <ListOrdered size={16} />
          </HintButton>
        </>
      )}
      <span className="code-tool-divider" />
      <CodeCopy source={source} />
    </div>
  );
}
/** Same text metrics as the editable code, including wrapped logical lines. */
export function CodeGutter({ source }: { source: string }) {
  return (
    <div className="code-gutter" aria-hidden="true" contentEditable={false}>
      {source.split("\n").map((line, i) => (
        <div className="code-gutter-line" key={i} data-line={i + 1}>
          {line || "\u200b"}
        </div>
      ))}
    </div>
  );
}
