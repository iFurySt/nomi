import { useLanguage } from "../i18n/language";
import { useLayoutEffect, useRef, useState } from "react";
import {
  canvasShapeTextColor,
  type CanvasBlock,
  type CanvasCommand,
} from "@nomi/core";
import { ShapeGlyph } from "./ShapeGlyph";
export function CanvasShapeContent({
  block: b,
  editing = false,
  onEdit = () => {},
  endGroup = () => {},
}: {
  block: Extract<CanvasBlock, { type: "shape" }>;
  editing?: boolean;
  onEdit?: (commands: CanvasCommand[], group?: string) => void;
  endGroup?: () => void;
}) {
  const { t } = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 100, height: 100 });
  useLayoutEffect(() => {
    const el = host.current!;
    const measure = () => {
      const width = el.clientWidth,
        height = el.clientHeight;
      if (width && height)
        setSize((old) =>
          old.width === width && old.height === height
            ? old
            : { width, height },
        );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const id = b.id;
  const s = b.shapeStyle ?? {},
    labelStyle = s.text ?? {};
  const textStyle = {
    fontSize: labelStyle.size ?? 14,
    fontWeight: labelStyle.bold ? 700 : 400,
    fontStyle: labelStyle.italic ? "italic" : undefined,
    textDecoration: [
      labelStyle.underline ? "underline" : "",
      labelStyle.strike ? "line-through" : "",
    ].join(" "),
    color: canvasShapeTextColor(s) ?? "var(--text)",
    textAlign: labelStyle.align ?? "center",
    transform: labelStyle.rotate ? "rotate(90deg)" : undefined,
  } as React.CSSProperties;
  const displayText =
    labelStyle.list === "bullet"
      ? b.text
          .split("\n")
          .map((v) => `• ${v}`)
          .join("\n")
      : labelStyle.list === "number"
        ? b.text
            .split("\n")
            .map((v, i) => `${i + 1}. ${v}`)
            .join("\n")
        : labelStyle.list === "quote"
          ? b.text
              .split("\n")
              .map((v) => `❝ ${v}`)
              .join("\n")
          : b.text;
  return (
    <div
      ref={host}
      key={b.id}
      className={`canvas-shape-content shape-tone-${b.tone}`}
      style={{
        alignItems:
          labelStyle.verticalAlign === "top"
            ? "flex-start"
            : labelStyle.verticalAlign === "bottom"
              ? "flex-end"
              : "center",
      }}
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        style={{
          fill: s.fill ?? "var(--shape-fill)",
          fillOpacity: s.fillOpacity ?? 1,
          stroke: s.stroke ?? "var(--muted)",
          strokeOpacity: s.strokeOpacity ?? 1,
          strokeWidth: s.strokeWidth ?? 1.25,
          strokeDasharray:
            s.strokeStyle === "dashed"
              ? "8 6"
              : s.strokeStyle === "dotted"
                ? "1 5"
                : undefined,
        }}
      >
        <ShapeGlyph shape={b.shape} style={s} size={size} />
      </svg>
      {editing ? (
        <textarea
          data-shape-text={id}
          aria-label={t("形状文字")}
          value={b.text}
          spellCheck={false}
          style={textStyle}
          onChange={(e) =>
            onEdit(
              [
                {
                  type: "set_shape",
                  block: { ...b, text: e.target.value },
                },
              ],
              b.id,
            )
          }
          onBlur={endGroup}
        />
      ) : (
        <span
          className={!b.text ? "is-placeholder" : undefined}
          style={textStyle}
        >
          {labelStyle.link && b.text ? (
            <a href={labelStyle.link} target="_blank" rel="noreferrer">
              {displayText}
            </a>
          ) : (
            displayText
          )}
        </span>
      )}
    </div>
  );
}
