import { useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  ListChecks,
  PanelsTopLeft,
  CircleChevronDown,
  Plus,
  Text,
  Trash2,
} from "../components/icons";
import {
  newCanvasId,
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
};

function PropertyForm({
  note,
  doc,
  fields,
  edit,
  field,
}: Context & { field?: NoteProperty }) {
  const { t } = useLanguage();
  const [key, setKey] = useState(field?.key ?? "");
  const [type, setType] = useState(field?.type ?? "text");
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
  const missing =
    (type !== "text" && values.some((v) => !choices.includes(v))) ||
    (type === "select" && values.length > 1);
  const valid =
    key.trim() &&
    !duplicate &&
    !missing &&
    (type === "text" ||
      (choices.length && choices.every((o) => o.length <= 10000)));
  const preview =
    !field && !key && type === "text"
      ? propertyImport(doc, note, fields)
      : undefined;
  function save(property: NoteProperty, remove = false) {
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
          type === "text"
            ? { ...base, type }
            : type === "multi"
              ? { ...base, type, options: choices, value: values }
              : { ...base, type, options: choices },
        );
      }}
    >
      <input
        aria-label={t("Property name")}
        placeholder={t("Property name")}
        maxLength={200}
        value={key}
        onChange={(e) => setKey(e.target.value)}
      />
      <div className="property-types">
        <button
          type="button"
          aria-pressed={type === "text"}
          onClick={() => setType("text")}
        >
          <Text size={15} />
          {t("Text")}
        </button>
        <button
          type="button"
          aria-pressed={type === "select"}
          onClick={() => setType("select")}
        >
          <CircleChevronDown size={14} />
          {t("Single select")}
        </button>
        <button
          type="button"
          aria-pressed={type === "multi"}
          onClick={() => setType("multi")}
        >
          <ListChecks size={15} />
          {t("Multi-select")}
        </button>
      </div>
      {type !== "text" && (
        <textarea
          rows={4}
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
      <div className="property-actions">
        {field && (
          <button
            type="button"
            className="property-delete"
            onClick={() => save(field, true)}
          >
            <Trash2 size={14} />
            {t("Delete")}
          </button>
        )}
        <Popover.Close type="button">{t("Cancel")}</Popover.Close>
        <button className="property-save" disabled={!valid}>
          {t("Save")}
        </button>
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
  ...props
}: Context & { field?: NoteProperty; children: ReactNode }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="property-popover"
          align="start"
          sideOffset={5}
          collisionPadding={12}
          aria-label={t(props.field ? "Edit property" : "Add property")}
        >
          <PropertyForm
            {...props}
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
  onIndex,
}: Omit<Context, "fields"> & {
  endEditing: () => void;
  showProperties: boolean;
  addIcon?: ReactNode;
  onIndex?: () => void;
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
    <PropertyEditor {...context}>
      <button className="property-add">
        <Plus size={15} />
        {t("Add property")}
      </button>
    </PropertyEditor>
  );
  return (
    <>
      <div className="writing-heading-actions">
        {addIcon}
        {showProperties && !fields.length && add}
        {onIndex && (
          <button className="index-toggle" onClick={onIndex}>
            <PanelsTopLeft size={14} />
            {t("Index page")}
          </button>
        )}
      </div>
      {showProperties && fields.length > 0 && (
        <PropertyStrip
          key={note.id}
          className="note-properties"
          label={t("Properties")}
          expand={t("Expand properties")}
          collapse={t("Collapse properties")}
        >
          {fields.map((field) => {
            const Icon =
              field.type === "text"
                ? Text
                : field.type === "multi"
                  ? ListChecks
                  : CircleChevronDown;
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
                  field={field}
                  change={change}
                  endEditing={endEditing}
                />
              </div>
            );
          })}
          {add}
        </PropertyStrip>
      )}
    </>
  );
}

export function PropertyInput({
  field,
  change,
  endEditing,
}: {
  field: NoteProperty;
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
            <span className="property-empty">{t("Empty")}</span>
          )}
        </button>
      </PropertyChoices>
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
