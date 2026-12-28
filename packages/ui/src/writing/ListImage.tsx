import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { CanvasCommand, ImageListItem } from "@nomi/core";
import { isList, listEntries } from "./textStructure";

// The line below an item is shared by two targets. Moving toward the marker
// keeps the existing full-width block drop, toward the text nests the image.
export function listImageDrop(editor: Editor, x: number, y: number) {
  let best;
  for (const [index, { pos }] of listEntries(editor.state.doc).entries()) {
    const li = editor.view.nodeDOM(pos);
    if (!(li instanceof HTMLElement) || !li.offsetHeight) continue;
    const text = li.querySelector(":scope > p, :scope > div > p");
    if (!text) continue;
    const box = text.getBoundingClientRect();
    const bottom =
      li
        .querySelector(":scope > :is(ul,ol),:scope > div > :is(ul,ol)")
        ?.getBoundingClientRect().top || li.getBoundingClientRect().bottom;
    const distance = y - bottom;
    if (
      distance < -Math.min(14, box.height / 2) ||
      distance > 18 ||
      (best && Math.abs(distance) >= Math.abs(best.distance))
    )
      continue;
    best = {
      item: index + 1,
      top: box.top,
      bottom,
      left: box.left,
      edge: li.parentElement!.getBoundingClientRect().left,
      inside: x >= box.left && x <= box.right,
      distance,
    };
  }
  return best;
}

// Register one noneditable widget per attached image. The original React
// image keeps its tools, asset, caption and resize handles outside Markdown.
export class ListImages extends EventTarget {
  readonly slots = new Map<
    string,
    { owner: string; item: number; key: PluginKey<number> }
  >();
  constructor(readonly editors: Map<string, Editor>) {
    super();
  }

  changes(owner: string): CanvasCommand[] {
    const editor = this.editors.get(owner);
    if (!editor || editor.isDestroyed) return [];
    const commands: CanvasCommand[] = [];
    for (const [id, slot] of this.slots) {
      if (slot.owner !== owner) continue;
      const item = slot.key.getState(editor.state);
      if (item !== undefined && item !== slot.item)
        commands.push({
          type: "set_image_list_item",
          id,
          anchor: item ? { block: owner, item } : null,
        });
    }
    return commands;
  }
}

export function ListImage({
  id,
  anchor,
  registry,
  children,
}: {
  id: string;
  anchor: ImageListItem;
  registry: ListImages;
  children: ReactNode;
}) {
  const { block, item } = anchor;
  const [host, setHost] = useState<HTMLElement>();
  useLayoutEffect(() => {
    const attach = () => {
      const editor = registry.editors.get(block);
      if (!editor || editor.isDestroyed) {
        setHost(undefined);
        return;
      }
      const key = new PluginKey<number>("listImage");
      const element = document.createElement("div");
      element.className = "writing-list-image";
      element.contentEditable = "false";
      const plugin = new Plugin<number>({
        key,
        state: {
          init: () => item,
          apply(tr, current) {
            if (!tr.docChanged) return current;
            if (tr.getMeta("preventUpdate")) return item;
            const old = listEntries(tr.before)[current - 1];
            if (!old) return 0;
            const next = listEntries(tr.doc);
            const retained = next.findIndex((entry) => entry.node === old.node);
            if (retained >= 0) return retained + 1;
            const mapped = tr.mapping.mapResult(old.pos + 1);
            return mapped.deletedAcross
              ? 0
              : next.findIndex((entry) => entry.pos + 1 === mapped.pos) + 1;
          },
        },
        props: {
          decorations(state) {
            const target = listEntries(state.doc)[
              (key.getState(state) ?? 0) - 1
            ];
            if (!target) return null;
            let at = target.pos + 1;
            for (const child of target.node.children) {
              if (isList(child)) break;
              at += child.nodeSize;
            }
            return DecorationSet.create(state.doc, [
              Decoration.widget(at, element, {
                key: id,
                stopEvent: () => true,
                ignoreSelection: true,
              }),
            ]);
          },
        },
      });
      registry.slots.set(id, { owner: block, key, item });
      editor.registerPlugin(plugin);
      const refresh = () => setHost(element.isConnected ? element : undefined);
      refresh();
      editor.on("transaction", refresh);
      return () => {
        registry.slots.delete(id);
        editor.off("transaction", refresh);
        if (!editor.isDestroyed) editor.unregisterPlugin(key);
      };
    };
    let detach = attach();
    const sync = () => {
      detach?.();
      detach = attach();
    };
    registry.addEventListener(block, sync);
    return () => {
      registry.removeEventListener(block, sync);
      detach?.();
    };
  }, [block, item, id, registry]);
  return host ? createPortal(children, host) : children;
}
