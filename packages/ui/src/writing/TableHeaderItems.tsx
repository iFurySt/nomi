import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { PanelLeft, PanelTop } from "../components/icons";
import { useLanguage } from "../i18n/language";

export function TableHeaderItems({
  editor,
  pos,
}: {
  editor: Editor;
  pos: number;
}) {
  const { t } = useLanguage();
  const table = editor.state.doc.nodeAt(pos);
  if (table?.type.name !== "table") return null;
  const { headers } = table.attrs;
  const row = headers === "row" || headers === "both";
  const column = headers === "column" || headers === "both";
  const setHeaders = (top: boolean, left: boolean) => {
    if (editor.isDestroyed || editor.state.doc.nodeAt(pos) !== table) return;
    const value = top ? (left ? "both" : "row") : left ? "column" : "none";
    editor.view.dispatch(
      closeHistory(editor.state.tr.setNodeAttribute(pos, "headers", value)),
    );
  };
  return (
    <>
      {(
        [
          ["表头行", PanelTop, row, () => setHeaders(!row, column)],
          ["表头列", PanelLeft, column, () => setHeaders(row, !column)],
        ] as const
      ).map(([label, Icon, checked, toggle]) => (
        <DropdownMenu.CheckboxItem
          className="dropdown-item writing-table-header-item"
          key={label}
          checked={checked}
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={toggle}
        >
          <Icon size={15} />
          {t(label)}
          <span aria-hidden className="writing-menu-switch" />
        </DropdownMenu.CheckboxItem>
      ))}
    </>
  );
}
