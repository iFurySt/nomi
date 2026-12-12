import {
  PropertyChip,
  PropertyStrip,
} from "../../../packages/ui/src/writing/PropertyStrip";
import React from "react";
import "./propertyRows.css";

const paths = {
  text: "M3 5h18M3 10h13M3 15h18M3 20h10",
  select: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M8 11l4 4 4-4",
  multi: "M2 6l2 2 4-4M11 6h10M2 16l2 2 4-4M11 16h10",
  add: "M4 12h16M12 4v16",
};

function Icon({ type }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[type]} />
    </svg>
  );
}

export function PropertyRows({ fields, english, locked, edit }) {
  if (!fields.length) return null;
  return (
    <PropertyStrip
      className="note-fields"
      expand={english ? "Expand properties" : "展开文稿属性"}
      collapse={english ? "Collapse properties" : "收起文稿属性"}
      label={english ? "Properties" : "文稿属性"}
    >
      {fields.map(({ id, key, type, value, options }) => (
        <button
          className="field-row"
          key={id}
          type="button"
          disabled={locked}
          onClick={() => edit(id)}
        >
          <span className="field-name">
            <Icon type={type} />
            <span>{key}</span>
          </span>
          {!value.length ? (
            <span className="field-empty">{english ? "Empty" : "空"}</span>
          ) : type === "text" ? (
            <span className="field-value">{value}</span>
          ) : (
            <span
              className="field-choices"
              data-extra={
                type === "multi" && value.length > 1
                  ? value.length - 1
                  : undefined
              }
            >
              {[value].flat().map((v) => (
                <PropertyChip key={v} value={v} index={options.indexOf(v)} />
              ))}
            </span>
          )}
        </button>
      ))}
      {!locked && (
        <button type="button" className="field-add" onClick={() => edit("")}>
          <Icon type="add" />
          {english ? "Add property" : "添加属性"}
        </button>
      )}
    </PropertyStrip>
  );
}
