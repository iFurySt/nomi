import { PropertyChoices, PropertyChip } from "./PropertyStrip";
import { useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Columns3, List, Table2, Trash2 } from "../components/icons";
import {
  newCanvasId,
  type CollectionView,
  type NoteProperty,
} from "@nomi/core";
import { useLanguage } from "../i18n/language";

export const layouts = {
  list: { icon: List, label: "List" },
  table: { icon: Table2, label: "Table" },
  board: { icon: Columns3, label: "Board" },
};

type Props = {
  fields: NoteProperty[];
  view?: CollectionView;
  onSave: (view: CollectionView) => void;
  onRemove?: () => void;
};

function ViewForm({ fields, view, onSave, onRemove }: Props) {
  const { t } = useLanguage();
  const [name, setName] = useState(view?.name ?? "");
  const [layout, setLayout] = useState(view?.layout ?? "board");
  const [group, setGroup] = useState(view?.group ?? "");
  const [sort, setSort] = useState(view?.sort?.field ?? "");
  const [desc, setDesc] = useState(view?.sort?.descending ?? false);
  const [filter, setFilter] = useState(view?.filter?.field ?? "");
  const [query, setQuery] = useState(view?.filter?.value ?? "");
  const [hidden, setHidden] = useState(view?.hidden ?? []);
  const byId = (id: string) => fields.find((f) => f.id === id);
  const condition = byId(filter);
  const options = fields.map((f) => (
    <option value={f.id} key={f.id}>
      {f.key}
    </option>
  ));
  return (
    <form
      className="collection-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          id: view?.id ?? newCanvasId("view"),
          layout,
          ...(name.trim() ? { name: name.trim() } : {}),
          ...(layout === "board" && byId(group) ? { group } : {}),
          ...(sort === "$title" || byId(sort)
            ? { sort: { field: sort, descending: desc } }
            : {}),
          ...(condition ? { filter: { field: filter, value: query } } : {}),
          ...(hidden.length ? { hidden: hidden.filter((id) => byId(id)) } : {}),
        });
      }}
    >
      <input
        aria-label={t("View name")}
        maxLength={100}
        placeholder={t(layouts[layout].label)}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="property-types">
        {(Object.keys(layouts) as CollectionView["layout"][]).map((key) => {
          const { icon: Icon, label } = layouts[key];
          return (
            <button
              type="button"
              key={key}
              aria-pressed={layout === key}
              onClick={() => setLayout(key)}
            >
              <Icon size={14} />
              {t(label)}
            </button>
          );
        })}
      </div>
      {layout === "board" && (
        <label>
          {t("Group by")}
          <select
            value={byId(group)?.id ?? ""}
            onChange={(e) => setGroup(e.target.value)}
          >
            <option value="">{t("Automatic")}</option>
            {options}
          </select>
        </label>
      )}
      <label>
        {t("Sort by")}
        <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="">{t("Sidebar order")}</option>
          <option value="$title">{t("Note title")}</option>
          {options}
        </select>
      </label>
      {sort && (
        <select
          aria-label={t("Sort direction")}
          value={desc ? "desc" : "asc"}
          onChange={(e) => setDesc(e.target.value === "desc")}
        >
          <option value="asc">{t("Ascending")}</option>
          <option value="desc">{t("Descending")}</option>
        </select>
      )}
      <label>
        {t("Filter")}
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setQuery("");
          }}
        >
          <option value="">{t("No filter")}</option>
          {options}
        </select>
      </label>
      {condition &&
        (condition.type === "text" ? (
          <input
            aria-label={t("Contains")}
            placeholder={t("Contains (blank for empty)")}
            value={query}
            maxLength={10000}
            onChange={(e) => setQuery(e.target.value)}
          />
        ) : (
          <PropertyChoices
            label={t("Filter value")}
            options={condition.options}
            values={query ? [query] : []}
            onChange={([value]) => setQuery(value ?? "")}
          >
            <button
              className="property-choice"
              type="button"
              aria-label={t("Filter value")}
            >
              {query ? (
                <PropertyChip
                  value={query}
                  index={condition.options.indexOf(query)}
                />
              ) : (
                t("Empty")
              )}
            </button>
          </PropertyChoices>
        ))}
      {!!fields.length && (
        <fieldset>
          <legend>{t("Visible properties")}</legend>
          {fields.map((f) => (
            <label key={f.id}>
              <input
                type="checkbox"
                checked={!hidden.includes(f.id)}
                onChange={(e) =>
                  setHidden(
                    e.target.checked
                      ? hidden.filter((id) => id !== f.id)
                      : [...hidden, f.id],
                  )
                }
              />
              {f.key}
            </label>
          ))}
        </fieldset>
      )}
      <div className="property-actions">
        {onRemove && (
          <button className="property-delete" type="button" onClick={onRemove}>
            <Trash2 size={14} />
            {t("Delete view")}
          </button>
        )}
        <Popover.Close type="button">{t("Cancel")}</Popover.Close>
        <button className="property-save" type="submit">
          {t("Save")}
        </button>
      </div>
    </form>
  );
}

export function CollectionViewEditor({
  children,
  ...props
}: Props & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { t } = useLanguage();
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="property-popover property-form collection-options"
          align="end"
          collisionPadding={12}
          sideOffset={6}
          aria-label={t(props.view ? "View settings" : "New view")}
        >
          <ViewForm
            {...props}
            onSave={(v) => {
              props.onSave(v);
              setOpen(false);
            }}
            onRemove={
              props.onRemove
                ? () => {
                    props.onRemove?.();
                    setOpen(false);
                  }
                : undefined
            }
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
