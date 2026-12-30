import { useLanguage } from "../i18n/language";
import { normalizeMathMarkdown } from "../writing/mathDelimiters";
import { remarkCodeMetadata } from "../writing/codeMetadata";
import {
  createContext,
  memo,
  useContext,
  useDeferredValue,
  useId,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import { setMarkdownTaskChecked } from "../writing/markdownTask";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { remarkAlignment } from "../writing/remarkAlignment";
import { remarkMathAlignment } from "../writing/mathSource";
import { remarkManuscriptLines } from "../writing/manuscriptLines";
import { remarkTableBreaks } from "../writing/tableMarkdown";
import "../writing/math.css";
import { MarkdownCodeBlock } from "../writing/CodeContent";
import "katex/dist/katex.min.css";
const mathOptions = {
  trust: false,
  strict: "error",
  throwOnError: false,
  maxExpand: 200,
  maxSize: 10,
};
type TaskChange = (listStart: number, checked: boolean) => void;
const ChangeTask = createContext<TaskChange | undefined>(undefined);
const TaskItem = createContext<{ start: number; labelId: string } | undefined>(
  undefined,
);

const taskComponents = {
  li({ node, children, ...props }) {
    const labelId = useId();
    const start = node?.position?.start.offset;
    if (
      !props.className?.split(" ").includes("task-list-item") ||
      start === undefined
    )
      return <li {...props}>{children}</li>;
    return (
      <li {...props} id={labelId}>
        <TaskItem.Provider value={{ start, labelId }}>
          {children}
        </TaskItem.Provider>
      </li>
    );
  },
  input({ node: _node, ...props }) {
    const item = useContext(TaskItem);
    const change = useContext(ChangeTask);
    if (!item || !change || props.type !== "checkbox")
      return <input {...props} />;
    return (
      <input
        {...props}
        aria-labelledby={item.labelId}
        disabled={false}
        onChange={(e) => change(item.start, e.currentTarget.checked)}
      />
    );
  },
} satisfies Components;

export const Markdown = memo(function Markdown({
  source,
  onTaskChange,
  renderReference,
  manuscript,
}: {
  manuscript?: boolean;
  source: string;
  onTaskChange?: (updated: string) => void;
  renderReference?: (source: string) => ReactNode;
}) {
  const { t } = useLanguage();
  const deferred = useDeferredValue(source);
  const value = onTaskChange ? source : deferred;
  return (
    <div className="canvas-markdown">
      <ChangeTask.Provider
        value={
          onTaskChange &&
          ((start, checked) => {
            const updated = setMarkdownTaskChecked(source, start, checked);
            if (updated !== source) onTaskChange(updated);
          })
        }
      >
        <ReactMarkdown
          remarkPlugins={[
            remarkGfm,
            remarkMath,
            remarkMathAlignment,
            remarkAlignment,
            remarkTableBreaks,
            remarkCodeMetadata,
            ...(manuscript ? [remarkManuscriptLines] : []),
          ]}
          rehypePlugins={[[rehypeKatex, mathOptions]]}
          components={{
            ...(onTaskChange ? taskComponents : {}),
            pre: MarkdownCodeBlock,
            img: ({ alt }) => (
              <span className="canvas-inline-image-hint">
                {alt || "图片"}
                {t("（请通过图片工具添加原件）")}
              </span>
            ),
            a: ({ href, children, node }) => {
              if (
                renderReference &&
                href?.startsWith("#nomi-note/") &&
                node?.position
              ) {
                const { start, end } = node.position;
                const link = renderReference(
                  value.slice(start.offset, end.offset),
                );
                if (link) return link;
              }
              return /^(https?:|mailto:)/i.test(href ?? "") ? (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              ) : (
                <span>{children}</span>
              );
            },
          }}
        >
          {normalizeMathMarkdown(value)}
        </ReactMarkdown>
      </ChangeTask.Provider>
    </div>
  );
});
