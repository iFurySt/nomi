import { useRef, useState, useLayoutEffect } from "react";
import { recordParts } from "./recordInline";
import { RecordEditor, type EditPoint } from "./RecordEditor";

export function RecordContent({
  value,
  edit,
}: {
  value: string;
  edit?: (pos: number) => void;
}) {
  if (!value.includes("](")) return value;
  let offset = 1;
  return recordParts(value).map(({ text, href }) => {
    const pos = offset;
    offset += text.length;
    if (!href) return text;
    return (
      <a
        key={pos}
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => {
          e.stopPropagation();
          if (edit && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            edit(pos);
          }
        }}
      >
        {text}
      </a>
    );
  });
}

export function RecordText({
  label,
  value,
  placeholder,
  change,
  maxLength,
  onBlur,
  autoFocus,
  onFocus,
}: {
  label: string;
  value: string;
  placeholder: string;
  maxLength: number;
  change: (text: string) => void;
  onBlur: () => void;
  autoFocus?: boolean;
  onFocus?: () => void;
}) {
  const cell = useRef<HTMLDivElement>(null);
  const [point, setPoint] = useState<EditPoint>();
  useLayoutEffect(() => {
    if (autoFocus && cell.current) {
      cell.current.scrollIntoView({ block: "nearest", inline: "nearest" });
      setPoint({});
      onFocus?.();
    }
  }, [autoFocus, onFocus]);
  return (
    <div
      className="record-cell"
      data-editing={point ? "" : undefined}
      ref={cell}
    >
      <div
        className="record-preview"
        role="textbox"
        aria-label={label}
        aria-multiline="true"
        tabIndex={0}
        onClick={(e) =>
          setPoint(e.detail ? { left: e.clientX, top: e.clientY } : {})
        }
        onKeyDown={(e) => {
          if (
            e.target === e.currentTarget &&
            ["Enter", " ", "F2"].includes(e.key)
          ) {
            e.preventDefault();
            setPoint({});
          }
        }}
      >
        {value ? (
          <RecordContent value={value} edit={(link) => setPoint({ link })} />
        ) : (
          <span className="record-empty">{placeholder}</span>
        )}
      </div>
      {point && cell.current && (
        <RecordEditor
          anchor={cell.current}
          point={point}
          label={label}
          value={value}
          maxLength={maxLength}
          close={(next) => {
            setPoint(undefined);
            if (next !== undefined && next !== value) change(next);
            onBlur();
          }}
        />
      )}
    </div>
  );
}
