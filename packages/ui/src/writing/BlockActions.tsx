import { useLanguage } from "../i18n/language";
import {
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  type PointerEvent,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Plus,
  Table2,
  Sigma,
  LayoutDashboard,
  GripVertical,
  Type,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Code,
  Minus,
  ImagePlus,
  FlaskConical,
  ArrowUp,
  ArrowDown,
  Trash2,
  ChevronRight,
  FileText,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Copy,
  Download,
  Check,
} from "../components/icons";
import type { MathAlignment } from "./mathSource";
import { textFormats, type TextFormat } from "./SelectionToolbar";
export type InsertKind =
  | "collection"
  | "canvas"
  | "note-reference"
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "blockquote"
  | "codeBlock"
  | "horizontalRule"
  | "asset"
  | "experiment"
  | "table"
  | "formula";
export const blockChoices = [
  ["paragraph", "正文", Type],
  ["heading1", "标题 1", Heading1],
  ["heading2", "标题 2", Heading2],
  ["heading3", "标题 3", Heading3],
  ["heading4", "标题 4", Heading4],
  ["heading5", "标题 5", Heading5],
  ["heading6", "标题 6", Heading6],
  ["bulletList", "项目列表", List],
  ["orderedList", "编号列表", ListOrdered],
  ["taskList", "待办事项", ListTodo],
  ["blockquote", "引用", Quote],
  ["codeBlock", "代码块", Code],
  ["horizontalRule", "分割线", Minus],
  ["table", "表格", Table2],
  ["formula", "公式", Sigma],
  ["note-reference", "文稿", FileText],
  ["collection", "文稿集合", Table2],
  ["canvas", "画布", LayoutDashboard],
  ["asset", "图片 / 附件", ImagePlus],
  ["experiment", "交互块", FlaskConical],
] as const;

// Radix cancels pointerdown when opening, which prevents Chromium's native
// drag. Keep its keyboard and focus handling, but wait for a click on handles.
function BlockMenuButton({
  onPointerDown,
  ...props
}: ComponentPropsWithRef<"button">) {
  return (
    <button
      {...props}
      onPointerDown={props.draggable ? undefined : onPointerDown}
    />
  );
}

export function BlockActions({
  anchor,
  kind = "paragraph",
  onConvert,
  onRemove,
  onInsert,
  onDragStart,
  onDragEnd,
  onMove,
  onOpenChange,
  empty = false,
  onFormat,
  onCanvas,
  onAI,
  tableActions,
  tableHeaders,
  tableOutput,
  mathAlignment,
  paragraphAlignment,
}: {
  empty?: boolean;
  onFormat?: (format: TextFormat) => void;
  onCanvas?: () => void;
  onAI?: () => void;
  tableHeaders?: ReactNode;
  tableActions?: { label: string; run: () => void }[];
  tableOutput?: { copy: () => Promise<void>; download: () => void };
  paragraphAlignment?: {
    value?: MathAlignment;
    change: (value: MathAlignment) => void;
  };
  mathAlignment?: {
    value: MathAlignment;
    change: (alignment: MathAlignment) => void;
  };
  anchor?: { top: number; left: number; height: number };
  kind?: string;
  onConvert?: (kind: InsertKind) => void;
  onRemove: () => void;
  onInsert: (kind: InsertKind) => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onMove: (direction: -1 | 1) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useLanguage();
  const alignment = paragraphAlignment ?? mathAlignment;
  const [open, setOpen] = useState(false);
  const [copyState, setCopyState] = useState<"copied" | "error">();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closedByClick = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const changeOpen = (value: boolean) => {
    cancel();
    setOpen(value);
    if (!value) setCopyState(undefined);
    onOpenChange?.(value);
  };
  const hover = (value: boolean) => {
    cancel();
    timer.current = setTimeout(() => changeOpen(value), value ? 140 : 240);
  };
  const leave = (event: PointerEvent) => {
    if (
      (event.relatedTarget as HTMLElement | null)?.closest?.(
        ".writing-block-gutter,.writing-block-menu,.writing-add-menu",
      )
    )
      return;
    hover(false);
  };
  const selected = blockChoices.find((c) => c[0] === kind);
  const Icon =
    selected?.[2] ??
    (kind === "blockMath"
      ? Sigma
      : kind === "image"
        ? ImagePlus
        : kind === "interactive"
          ? FlaskConical
          : FileText);
  const name =
    selected?.[1] ??
    ({
      image: "图片",
      interactive: "交互块",
      file: "附件",
      table: "表格",
      blockMath: "公式",
      markdown: "Markdown",
    }[kind] ||
      t("内容块"));
  const basic = blockChoices.filter(
    ([value]) =>
      ![
        "asset",
        "experiment",
        "table",
        "formula",
        "note-reference",
        "collection",
        "canvas",
      ].includes(value),
  );
  const common = blockChoices.filter(([value]) =>
    [
      "asset",
      "experiment",
      "table",
      "formula",
      "note-reference",
      "collection",
      "canvas",
    ].includes(value),
  );
  const insertChoices = (
    <>
      <DropdownMenu.Label className="writing-menu-label">
        {t("基础")}
      </DropdownMenu.Label>
      <div
        className="writing-type-grid"
        role="group"
        aria-label={t("插入内容类型")}
      >
        {basic.map(([value, label, TypeIcon]) => (
          <DropdownMenu.Item
            key={value}
            className="writing-type-choice"
            title={t(label)}
            aria-label={t("插入{0}", t(label))}
            onSelect={() => onInsert(value)}
          >
            <TypeIcon size={19} />
          </DropdownMenu.Item>
        ))}
      </div>
      <DropdownMenu.Separator className="dropdown-separator" />
      <DropdownMenu.Label className="writing-menu-label">
        {t("内容")}
      </DropdownMenu.Label>
      {common.map(([value, label, TypeIcon]) => (
        <DropdownMenu.Item
          key={value}
          className="dropdown-item"
          onSelect={() => onInsert(value)}
        >
          <TypeIcon size={15} />
          {t(label)}
        </DropdownMenu.Item>
      ))}
    </>
  );
  const formats = onFormat && (
    <>
      <div
        className="writing-type-grid writing-mark-grid"
        role="group"
        aria-label={t("块文字样式")}
      >
        {textFormats.map(([value, label, TypeIcon]) => (
          <DropdownMenu.Item
            key={value}
            className="writing-type-choice"
            aria-label={t(label)}
            title={t(label)}
            onSelect={() => onFormat(value)}
          >
            <TypeIcon size={17} />
          </DropdownMenu.Item>
        ))}
      </div>
    </>
  );
  return (
    <div
      className="writing-block-gutter"
      style={
        anchor &&
        ({
          "--block-offset": `${anchor.top}px`,
          "--block-left": `${anchor.left}px`,
          "--block-middle": `${anchor.height / 2}px`,
        } as CSSProperties)
      }
      data-table-block={kind === "table" || undefined}
      data-open={open || undefined}
      onPointerLeave={leave}
    >
      <DropdownMenu.Root open={open} modal={false} onOpenChange={changeOpen}>
        <DropdownMenu.Trigger asChild>
          <BlockMenuButton
            draggable={empty ? undefined : true}
            aria-description={
              empty ? undefined : t("拖动调整顺序（也可在属性菜单中上下移动）")
            }
            onPointerEnter={(event) =>
              event.pointerType === "mouse" &&
              !event.buttons &&
              !closedByClick.current &&
              hover(true)
            }
            onPointerLeave={(event) => {
              closedByClick.current = false;
              if (event.buttons) return changeOpen(false);
              leave(event);
            }}
            onPointerDownCapture={(event) => {
              if (event.button !== 0 || event.ctrlKey) return;
              cancel();
              closedByClick.current = open;
              if (open) {
                if (empty) event.preventDefault();
                changeOpen(false);
              }
            }}
            onClick={(event) => {
              if (!empty && !event.ctrlKey && !closedByClick.current)
                changeOpen(true);
            }}
            onDragStart={(event) => {
              changeOpen(false);
              onDragStart(event);
            }}
            onDragEnd={onDragEnd}
            data-add-content={empty || undefined}
            aria-label={empty ? t("添加内容") : t("{0}属性", name)}
            title={empty ? t("添加内容") : t("{0}属性", name)}
          >
            {empty ? (
              <Plus size={18} />
            ) : (
              <>
                <Icon size={17} />
                <GripVertical size={15} />
              </>
            )}
          </BlockMenuButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="dropdown-menu writing-block-menu"
            side={empty ? "bottom" : "left"}
            align="start"
            sideOffset={5}
            collisionPadding={8}
            onPointerEnter={cancel}
            onPointerLeave={leave}
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            {empty ? (
              <>
                {insertChoices}
                {formats}
              </>
            ) : (
              <>
                <DropdownMenu.Label className="writing-menu-label">
                  {name}
                </DropdownMenu.Label>
                {alignment && (
                  <div
                    className="writing-menu-icons action-row"
                    role="group"
                    aria-label={
                      paragraphAlignment ? t("段落对齐") : t("公式对齐")
                    }
                  >
                    {(
                      [
                        ["left", "左对齐", AlignLeft],
                        ["center", "居中对齐", AlignCenter],
                        ["right", "右对齐", AlignRight],
                      ] as const
                    ).map(([value, label, AlignIcon]) => (
                      <DropdownMenu.Item
                        key={value}
                        className="writing-type-choice"
                        aria-label={t(label)}
                        title={t(label)}
                        data-active={alignment.value === value || undefined}
                        onSelect={() => alignment.change(value)}
                      >
                        <AlignIcon size={17} />
                      </DropdownMenu.Item>
                    ))}
                  </div>
                )}
                {tableOutput && (
                  <div
                    className="writing-menu-icons action-row"
                    role="group"
                    aria-label={t("表格输出")}
                  >
                    <DropdownMenu.Item
                      className="writing-type-choice"
                      aria-label={t("复制表格文本")}
                      title={
                        copyState === "copied" ? t("已复制") : t("复制表格文本")
                      }
                      data-copied={copyState === "copied" || undefined}
                      onSelect={(event) => {
                        event.preventDefault();
                        void tableOutput
                          .copy()
                          .then(() => setCopyState("copied"))
                          .catch(() => setCopyState("error"));
                      }}
                    >
                      {copyState === "copied" ? (
                        <Check size={17} />
                      ) : (
                        <Copy size={17} />
                      )}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      className="writing-type-choice"
                      aria-label={t("下载 CSV")}
                      title={t("下载 CSV")}
                      onSelect={tableOutput.download}
                    >
                      <Download size={17} />
                    </DropdownMenu.Item>
                    {copyState === "error" && (
                      <small role="status">{t("复制失败，请重试")}</small>
                    )}
                  </div>
                )}
                {onConvert && (
                  <>
                    <div
                      className="writing-type-grid"
                      role="group"
                      aria-label={t("转换块类型")}
                    >
                      {blockChoices
                        .filter(
                          ([value]) =>
                            ![
                              "collection",
                              "canvas",
                              "note-reference",
                              "asset",
                              "experiment",
                              "horizontalRule",
                              "table",
                              "formula",
                            ].includes(value),
                        )
                        .map(([value, label, TypeIcon]) => (
                          <DropdownMenu.Item
                            key={value}
                            className="writing-type-choice"
                            aria-label={t("转换为{0}", t(label))}
                            title={t(label)}
                            data-active={kind === value || undefined}
                            onSelect={() => onConvert(value)}
                          >
                            <TypeIcon size={19} />
                          </DropdownMenu.Item>
                        ))}
                    </div>
                    <DropdownMenu.Separator className="dropdown-separator" />
                  </>
                )}
                {formats}
                {formats && (
                  <DropdownMenu.Separator className="dropdown-separator" />
                )}
                {tableHeaders && (
                  <>
                    {tableHeaders}
                    <DropdownMenu.Separator className="dropdown-separator" />
                  </>
                )}
                {tableActions?.map((action) => (
                  <DropdownMenu.Item
                    className="dropdown-item"
                    key={action.label}
                    onSelect={action.run}
                  >
                    {t(action.label)}
                  </DropdownMenu.Item>
                ))}
                <DropdownMenu.Item
                  className="dropdown-item"
                  onSelect={() => onMove(-1)}
                >
                  <ArrowUp size={15} />
                  {t("上移")}
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className="dropdown-item"
                  onSelect={() => onMove(1)}
                >
                  <ArrowDown size={15} />
                  {t("下移")}
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className="dropdown-item danger"
                  onSelect={onRemove}
                >
                  <Trash2 size={15} />
                  {[
                    "collection",
                    "canvas",
                    "note-reference",
                    "image",
                    "interactive",
                    "file",
                    "markdown",
                  ].includes(kind)
                    ? t("移出文稿")
                    : t("删除当前块")}
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="dropdown-separator" />
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger className="dropdown-item">
                    {t("在下方插入")}
                    <ChevronRight size={14} />
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.SubContent
                      className="dropdown-menu writing-add-menu"
                      sideOffset={4}
                      collisionPadding={8}
                      onPointerEnter={cancel}
                      onPointerLeave={leave}
                    >
                      {insertChoices}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>
              </>
            )}
            {onAI && (
              <DropdownMenu.Item className="dropdown-item" onSelect={onAI}>
                <Quote size={15} />
                {t("添加到 AI 对话")}
              </DropdownMenu.Item>
            )}
            {onCanvas && (
              <>
                <DropdownMenu.Separator className="dropdown-separator" />
                <DropdownMenu.Item
                  className="dropdown-item"
                  onSelect={onCanvas}
                >
                  <LayoutDashboard size={15} />
                  {t("放到画布")}
                </DropdownMenu.Item>
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
