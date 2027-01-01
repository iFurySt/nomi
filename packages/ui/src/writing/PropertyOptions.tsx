import { useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Ellipsis,
  GripVertical,
  Plus,
  Trash2,
} from "../components/icons";
import {
  newCanvasId,
  optionDetails,
  propertyTone,
  type NoteProperty,
} from "@nomi/core";
import { useLanguage } from "../i18n/language";
import { PropertyChip } from "./PropertyStrip";
import "./property-options.css";

export type ChoiceField = Exclude<NoteProperty, { type: "text" }>;
type Option = ReturnType<typeof optionDetails>[number];
type ListProps = {
  items: Option[];
  values: string[];
  update?: (items: Option[], values: string[]) => void;
  choose?: (value: string) => void;
  multiple?: boolean;
};
const colors = [
  "Gray",
  "Purple",
  "Blue",
  "Red",
  "Green",
  "Brown",
  "Orange",
  "Yellow",
  "Pink",
  "Default",
];

function OptionEditor({
  item,
  items,
  save,
  remove,
}: {
  item: Option;
  items: Option[];
  save: (name: string, tone: number, to?: number) => void;
  remove: () => void;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState(item.name);
  const [tone, setTone] = useState(item.tone);
  const [deleting, setDeleting] = useState(false);
  const label = name.trim();
  const duplicate = items.some((o) => o.id !== item.id && o.name === label);
  const index = items.indexOf(item);
  return (
    <Popover.Portal>
      <Popover.Content
        className="property-option-editor"
        side="right"
        align="start"
        sideOffset={6}
        collisionPadding={12}
        aria-label={t("Edit option")}
        onKeyDown={(e) => {
          if (e.key !== "Escape") e.stopPropagation();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (label && !duplicate) save(label, tone);
          }}
        >
          <div className="option-title">
            <input
              aria-label={t("Option name")}
              maxLength={10000}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="submit"
              aria-label={t("Save")}
              disabled={!label || duplicate}
            >
              <Check size={16} />
            </button>
          </div>
          {duplicate && (
            <small role="alert">{t("Option already exists")}</small>
          )}
          <div className="option-colors" aria-label={t("Color")}>
            {[9, 0, 5, 6, 7, 4, 2, 1, 8, 3].map((n) => (
              <button
                key={n}
                type="button"
                aria-label={t(colors[n])}
                title={t(colors[n])}
                aria-pressed={tone === n}
                data-tone={n}
                onClick={() => setTone(n)}
              >
                {tone === n && <Check size={14} />}
              </button>
            ))}
          </div>
          {([-1, 1] as const).map((d) => {
            const Icon = d < 0 ? ArrowUp : ArrowDown;
            return (
              <button
                type="button"
                key={d}
                disabled={!items[index + d] || !label || duplicate}
                onClick={() => save(label, tone, index + d)}
              >
                <Icon size={15} />
                {t(d < 0 ? "Move up" : "Move down")}
              </button>
            );
          })}
          <button
            className="option-remove"
            type="button"
            disabled={items.length === 1}
            title={
              items.length === 1 ? t("Keep at least one option") : undefined
            }
            onClick={() => (deleting ? remove() : setDeleting(true))}
          >
            <Trash2 size={15} />
            {t(deleting ? "Confirm deletion" : "Delete option")}
          </button>
        </form>
      </Popover.Content>
    </Popover.Portal>
  );
}

export function OptionList({
  items,
  values,
  update,
  choose,
  multiple,
}: ListProps) {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState("");
  const [drag, setDrag] = useState("");
  const [over, setOver] = useState("");
  const text = query.trim();
  const existing = items.find((o) => o.name === text);
  const visible = items.filter((o) =>
    o.name.toLowerCase().includes(text.toLowerCase()),
  );
  const add = () => {
    if (!text || !update || existing) return;
    const item = {
      name: text,
      id: newCanvasId("option"),
      tone: propertyTone(text, items.length),
    };
    update(
      [...items, item],
      choose ? (multiple ? [...values, text] : [text]) : values,
    );
    setQuery("");
  };
  function apply(item: Option, to: number, name = item.name, tone = item.tone) {
    const next = items.slice();
    next.splice(items.indexOf(item), 1);
    next.splice(to, 0, { ...item, name, tone });
    update?.(
      next,
      values.map((v) => (v === item.name ? name : v)),
    );
    setEditing("");
    setQuery("");
  }
  const row = (item: Option) => {
    const selected = values.includes(item.name);
    const chip = <PropertyChip value={item.name} index={0} meta={[item]} />;
    return (
      <div
        className="option-row"
        key={item.id}
        data-over={over === item.id}
        data-editing={editing === item.id}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault();
          e.stopPropagation();
          setOver(item.id);
        }}
        onDrop={(e) => {
          const source = items.find((o) => o.id === drag);
          if (!source) return;
          e.stopPropagation();
          e.preventDefault();
          apply(source, items.indexOf(item));
          setDrag("");
          setOver("");
        }}
      >
        {update && (
          <span
            className="option-grip"
            draggable={!text}
            aria-hidden="true"
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("application/x-nomi-option", item.id);
              setDrag(item.id);
            }}
            onDragEnd={() => {
              setDrag("");
              setOver("");
            }}
          >
            <GripVertical size={15} />
          </span>
        )}
        {choose ? (
          <button
            type="button"
            className="option-select"
            aria-pressed={selected}
            onClick={() => choose(item.name)}
          >
            {chip}
            {selected && <Check size={15} />}
          </button>
        ) : (
          <div className="option-select">{chip}</div>
        )}
        {update && (
          <Popover.Root
            open={editing === item.id}
            onOpenChange={(open) => setEditing(open ? item.id : "")}
          >
            <Popover.Trigger asChild>
              <button
                className="option-more"
                type="button"
                aria-label={t("Edit option") + " · " + item.name}
              >
                <Ellipsis size={16} />
              </button>
            </Popover.Trigger>
            <OptionEditor
              item={item}
              items={items}
              save={(name, tone, to = items.indexOf(item)) =>
                apply(item, to, name, tone)
              }
              remove={() => {
                update(
                  items.filter((o) => o !== item),
                  values.filter((v) => v !== item.name),
                );
                setEditing("");
              }}
            />
          </Popover.Root>
        )}
      </div>
    );
  };
  return (
    <div
      className="property-option-list"
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const buttons = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>(
            ".option-select:is(button),.option-create",
          ),
        );
        if (!buttons.length) return;
        e.preventDefault();
        const at = buttons.indexOf(e.target as HTMLButtonElement);
        buttons[
          at < 0
            ? e.key === "ArrowDown"
              ? 0
              : buttons.length - 1
            : (at + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
              buttons.length
        ].focus();
      }}
    >
      <div className="option-search">
        <input
          type="text"
          maxLength={10000}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t("Search options")}
          placeholder={t(
            update ? "Search or create an option…" : "Search options",
          )}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (existing) choose?.(existing.name);
            else if (update) add();
            else if (visible.length === 1) choose?.(visible[0].name);
          }}
        />
        {update && (
          <button
            type="button"
            aria-label={t("Add option")}
            disabled={!text || !!existing}
            onClick={add}
          >
            <Plus size={16} />
          </button>
        )}
      </div>
      <div className="option-results">
        {visible.map(row)}
        {text && !existing && update ? (
          <button className="option-create" type="button" onClick={add}>
            <Plus size={15} />
            {t("Create “{0}”", text)}
          </button>
        ) : (
          !visible.length && (
            <small>
              {t(update ? "Add at least one option" : "No results")}
            </small>
          )
        )}
      </div>
    </div>
  );
}

export function ChoicePicker({
  field,
  values,
  manage,
  change,
  children,
}: {
  field: ChoiceField;
  values: string[];
  manage: boolean;
  change: (field: NoteProperty) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const multiple = field.type === "multi";
  const items = optionDetails(field.options, field.optionMeta);
  const retired = values.filter((v) => !field.options.includes(v));
  function commit(next: string[], options?: Option[]) {
    const definition = options
      ? {
          options: options.map((o) => o.name),
          optionMeta: options.map(({ id, tone }) => ({ id, tone })),
        }
      : {};
    change(
      field.type === "multi"
        ? { ...field, ...definition, value: next }
        : { ...field, ...definition, value: next[0] ?? "" },
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="property-choices property-picker"
          align="start"
          sideOffset={5}
          collisionPadding={12}
          aria-label={field.key}
        >
          <OptionList
            items={
              retired.length ? [...items, ...optionDetails(retired)] : items
            }
            values={values}
            multiple={multiple}
            update={manage ? (next, v) => commit(v, next) : undefined}
            choose={(v) => {
              commit(
                values.includes(v)
                  ? values.filter((x) => x !== v)
                  : multiple
                    ? [...values, v]
                    : [v],
              );
              if (!multiple) setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
