import { CircleChevronDown, ListChecks, Plus, Text } from "../../../packages/ui/src/components/icons";
import {
  PropertyChip,
  PropertyStrip,
} from "../../../packages/ui/src/writing/PropertyStrip";
import React from "react";
import "./propertyRows.css";

const icons = {
  text: Text,
  select: CircleChevronDown,
  multi: ListChecks,
  add: Plus,
};
function Icon({ type }) {
  const Glyph = icons[type];
  return <Glyph aria-hidden="true" />;
}

export function PropertyRows({ fields, english, locked, edit }) {
  if (!fields.length) return null;
  return (
    <PropertyStrip
      className="note-fields"
      add={
        !locked && (
          <button
            type="button"
            className="field-add"
            aria-label={english ? "Add property" : "添加属性"}
            onClick={() => edit("")}
          >
            <Icon type="add" />
          </button>
        )
      }
      expand={english ? "Expand properties" : "展开文稿属性"}
      collapse={english ? "Collapse properties" : "收起文稿属性"}
      label={english ? "Properties" : "文稿属性"}
    >
      {fields.map(({ id, key, type, value, options, optionMeta }) => (
        <div className="field-row" key={id}>
          <button
            type="button"
            className="field-name"
            disabled={locked}
            aria-label={(english ? "Edit property " : "编辑属性 ") + key}
            onClick={() => edit(id, "definition")}
          >
            <Icon type={type} />
            <span>{key}</span>
          </button>
          <button
            type="button"
            className="field-input"
            disabled={locked}
            aria-label={
              key +
              " " +
              (value.length
                ? [value].flat().join(", ")
                : english
                  ? "Empty"
                  : "未填写")
            }
            onClick={() => edit(id, "value")}
          >
            {!value.length ? (
              <span className="field-empty">
                {english ? "Empty" : "未填写"}
              </span>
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
                  <PropertyChip
                    key={v}
                    value={v}
                    index={options.indexOf(v)}
                    meta={optionMeta}
                  />
                ))}
              </span>
            )}
          </button>
        </div>
      ))}
    </PropertyStrip>
  );
}
