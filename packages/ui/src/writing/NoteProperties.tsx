import { useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, Plus, Trash2, X } from "../components/icons";
import { columnKinds, ColumnValueEditor, formatCell } from "./ColumnValue";
import {
  newCanvasId,
  propertyFormat,
  resolvedProperty,
  noteProperties,
  propertyKey,
  propertyValues,
  withPropertyValues,
  writeNoteProperties,
  type CanvasCommand,
  type CanvasDocument,
  type CanvasNote,
  type NoteProperty,
} from "@nomi/core";
import { useLanguage } from "../i18n/language";
import { Select } from "../components/Select";
import { Tooltip } from "../components/Tooltip";
import { propertyImport } from "./propertyImport";
import { PropertyStrip, PropertyChip, PropertyChoices } from "./PropertyStrip";
import "./note-properties.css";

type Edit = (commands: CanvasCommand[], group?: string) => void;
type Context = {
  note: CanvasNote;
  doc: CanvasDocument;
  fields: NoteProperty[];
  edit: Edit;
  onFields?: (fields: NoteProperty[]) => void;
};

function PropertyForm({
  note,
  doc,
  fields,
  edit,
  field,
  onFields,
}: Context & { field?: NoteProperty }) {
  const { t } = useLanguage();
  const [key, setKey] = useState(field?.key ?? "");
  const [type, setType] = useState<keyof typeof columnKinds>(
    propertyFormat(field) ?? field?.type ?? "text",
  );
  const values = propertyValues(field);
  const value = values.join(", ");
  const [options, setOptions] = useState(
    field && field.type !== "text" ? field.options.join("\n") : value,
  );
  const choices = [
    ...new Set(
      options
        .split("\n")
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  ];
  const duplicate = fields.some(
    (p) => p.id !== field?.id && propertyKey(p.key) === propertyKey(key),
  );
  const choice = type === "multi" || type === "select";
  const automatic = type === "created" || type === "edited";
  const missing =
    (choice && values.some((v) => !choices.includes(v))) ||
    ((type === "select" || automatic) && values.length > 1);
  const valid =
    key.trim() &&
    !duplicate &&
    !missing &&
    (!choice || (choices.length && choices.every((o) => o.length <= 10000)));
  const preview =
    !onFields && !field && !key && type === "text"
      ? propertyImport(doc, note, fields)
      : undefined;
  function save(property: NoteProperty, remove = false) {
    if (onFields) {
      onFields(
        remove
          ? fields.filter((f) => f.id !== property.id)
          : field
            ? fields.map((f) => (f.id === property.id ? property : f))
            : [...fields, property],
      );
      return;
    }
    edit([
      {
        type: "set_note_properties",
        id: note.id,
        properties: writeNoteProperties(
          note,
          fields,
          [property],
          remove ? property.id : undefined,
        ),
      },
    ]);
  }
  return (
    <form
      className="property-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        const base = {
          id: field?.id ?? newCanvasId("property"),
          key: key.trim(),
          value,
        };
        save(
          !choice
            ? {
                ...base,
                type: "text",
                ...(type !== "text" ? { format: type } : {}),
              }
            : type === "multi"
              ? { ...base, type, options: choices, value: values }
              : { ...base, type, options: choices },
        );
      }}
    >
      <div className="property-title">
        <input
          aria-label={t("Property name")}
          placeholder={t("Property name")}
          maxLength={200}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        {field && (
          <button
            type="button"
            className="property-delete"
            aria-label={t("Delete property")}
            title={t("Delete property")}
            onClick={() => save(field, true)}
          >
            <Trash2 size={16} aria-hidden />
          </button>
        )}
      </div>
      {automatic && (
        <span className="property-hint">{t("Automatic · Read-only")}</span>
      )}
      {choice && (
        <textarea
          rows={3}
          value={options}
          aria-label={t("Options, one per line")}
          placeholder={t("Options, one per line")}
          onChange={(e) => setOptions(e.target.value)}
        />
      )}
      {(duplicate || missing) && (
        <small role="alert">
          {duplicate
            ? t("This property already exists.")
            : t("Keep the selected option or clear the value first.")}
        </small>
      )}
      <div className="property-toolbar">
        <Select
          label={t("Property type")}
          searchable
          searchPlaceholder={t("Search property types…")}
          className="property-kind"
          popoverClassName="property-kind-menu"
          align="start"
          sideOffset={14}
          value={type}
          options={(
            Object.keys(columnKinds) as (keyof typeof columnKinds)[]
          ).map((value) => {
            const { label, icon: Icon } = columnKinds[value];
            return {
              value,
              label: t(label),
              keywords: label,
              icon: <Icon size={15} aria-hidden />,
            };
          })}
          onValueChange={(kind) => {
            setType(kind);
            if (!field && (!key.trim() || key === t(columnKinds[type].label)))
              setKey(t(columnKinds[kind].label));
          }}
        />
        <div className="property-actions">
          <Popover.Close
            type="button"
            className="property-cancel"
            aria-label={t("Cancel")}
            title={t("Cancel")}
          >
            <X size={18} aria-hidden />
          </Popover.Close>
          <button
            type="submit"
            className="property-save"
            disabled={!valid}
            aria-label={t("Save")}
            title={t("Save")}
          >
            <Check size={19} aria-hidden />
          </button>
        </div>
      </div>
      {preview && (
        <div className="property-import">
          <strong>{t("From the start of this note")}</strong>
          {preview.properties.map((p) => (
            <span key={p.id}>
              {p.key}: {propertyValues(p).join(", ")}
            </span>
          ))}
          <button type="button" onClick={() => edit(preview.commands)}>
            {t("Move to properties")}
          </button>
        </div>
      )}
    </form>
  );
}

export function PropertyEditor({
  children,
  align = "start",
  ...props
}: Context & {
  field?: NoteProperty;
  children: ReactNode;
  align?: "start" | "end";
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="property-popover property-editor"
          align={align}
          sideOffset={5}
          collisionPadding={12}
          aria-label={t(props.field ? "Edit property" : "Add property")}
        >
          <PropertyForm
            {...props}
            onFields={
              props.onFields &&
              ((fields) => {
                props.onFields!(fields);
                setOpen(false);
              })
            }
            edit={(commands) => {
              props.edit(commands);
              setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function NoteProperties({
  note,
  doc,
  edit,
  endEditing,
  showProperties,
  addIcon,
}: Omit<Context, "fields"> & {
  endEditing: () => void;
  showProperties: boolean;
  addIcon?: ReactNode;
}) {
  const { t } = useLanguage();
  const { fields, inherited } = noteProperties(doc.notes, note);
  const context = { note, doc, fields, edit };
  function change(field: NoteProperty) {
    const properties = writeNoteProperties(
      note,
      fields,
      [field],
      inherited.has(field.id) && !propertyValues(field).length
        ? field.id
        : undefined,
    );
    edit(
      [{ type: "set_note_properties", id: note.id, properties }],
      field.type === "text"
        ? "property:" + note.id + ":" + field.id
        : undefined,
    );
  }
  const add = (
    <PropertyEditor {...context} align={fields.length ? "end" : "start"}>
      <button
        className="property-add"
        aria-label={t("Add property")}
        title={t("Add property")}
      >
        <Plus size={15} />
        {!fields.length && t("Add property")}
      </button>
    </PropertyEditor>
  );
  return (
    <>
      <div className="writing-heading-actions">
        {addIcon}
        {showProperties && !fields.length && add}
      </div>
      {showProperties && fields.length > 0 && (
        <PropertyStrip
          key={note.id}
          className="note-properties"
          add={add}
          label={t("Properties")}
          expand={t("Expand properties")}
          collapse={t("Collapse properties")}
        >
          {fields.map((field) => {
            const Icon = columnKinds[propertyFormat(field) ?? field.type].icon;
            const label = (
              <>
                <Icon size={15} />
                <span>{field.key}</span>
              </>
            );
            return (
              <div className="property-row" key={field.id}>
                {inherited.has(field.id) ? (
                  <Tooltip label={t("Inherited from a parent note")}>
                    <span className="property-name">{label}</span>
                  </Tooltip>
                ) : (
                  <PropertyEditor {...context} field={field}>
                    <button className="property-name">{label}</button>
                  </PropertyEditor>
                )}
                <PropertyInput
                  field={resolvedProperty(field, note)}
                  change={change}
                  endEditing={endEditing}
                />
              </div>
            );
          })}
        </PropertyStrip>
      )}
    </>
  );
}

export function PropertyInput({
  field,
  change,
  endEditing,
  emptyLabel,
}: {
  field: NoteProperty;
  emptyLabel?: string;
  change: (field: NoteProperty) => void;
  endEditing: () => void;
}) {
  const { t } = useLanguage();
  if (field.type !== "text") {
    const values = propertyValues(field);
    return (
      <PropertyChoices
        label={field.key}
        options={field.options}
        values={values}
        multiple={field.type === "multi"}
        onChange={(next) => change(withPropertyValues(field, next))}
      >
        <button
          type="button"
          className={"property-choice property-" + field.type}
          data-extra={values.length > 1 ? values.length - 1 : undefined}
          aria-label={field.key}
        >
          {values.length ? (
            values.map((v) => (
              <PropertyChip
                key={v}
                value={v}
                index={field.options.indexOf(v)}
              />
            ))
          ) : (
            <span className="property-empty">{emptyLabel ?? t("Empty")}</span>
          )}
        </button>
      </PropertyChoices>
    );
  }
  const { format, value } = field;
  if (format) {
    const display = formatCell(value, format);
    if (format === "created" || format === "edited")
      return (
        <span
          className="property-time"
          aria-label={field.key}
          title={display || t("Automatic · Read-only")}
        >
          {display || "—"}
        </span>
      );
    return (
      <ColumnValueEditor
        format={format}
        label={field.key}
        value={value}
        change={(next) => {
          change({ ...field, value: next });
          endEditing();
        }}
      >
        <button
          type="button"
          className="property-choice property-scalar"
          aria-label={field.key}
          data-format={format}
          title={emptyLabel ? field.key : display}
        >
          {display || (
            <span className="property-empty">{emptyLabel ?? t("Empty")}</span>
          )}
        </button>
      </ColumnValueEditor>
    );
  }
  return (
    <input
      aria-label={field.key}
      value={field.value}
      placeholder={t("Empty")}
      maxLength={10000}
      onChange={(e) => change(withPropertyValues(field, [e.target.value]))}
      onBlur={endEditing}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing)
          e.currentTarget.blur();
      }}
    />
  );
}
