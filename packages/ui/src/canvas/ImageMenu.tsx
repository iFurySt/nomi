import * as ContextMenu from "@radix-ui/react-context-menu";
import { Captions, Copy, Download, RotateCcw } from "../components/icons";
import { useContext, useRef, type ReactElement } from "react";
import { useLanguage } from "../i18n/language";
import { WorkspaceContext } from "../workspace-context";

// Clipboard consumers expect pixels, not an internal blob URL or an HTML fragment.
async function png(image: HTMLImageElement) {
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw Error("Canvas unavailable");
  context.drawImage(image, 0, 0);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject()), "image/png"),
  );
}

export function useCopyImage(url: string) {
  const { t } = useLanguage();
  const workspace = useContext(WorkspaceContext);
  return async function copy() {
    try {
      const image = new Image();
      image.src = url;
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": png(image) }),
      ]);
      workspace?.notify(t("图片已复制"));
    } catch {
      workspace?.notify(t("复制失败，请重试。"));
    }
  };
}

export function ImageMenu({
  children,
  name,
  url,
  onAddCaption,
  onReset,
}: {
  children: ReactElement;
  name: string;
  url: string;
  onAddCaption?: () => void;
  onReset?: () => void;
}) {
  const { t } = useLanguage();
  const addingCaption = useRef(false);
  const copy = useCopyImage(url);
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          className="dropdown-menu asset-image-menu"
          aria-label={name}
          collisionPadding={8}
          onCloseAutoFocus={(event) => {
            if (!addingCaption.current) return;
            addingCaption.current = false;
            event.preventDefault();
            onAddCaption?.();
          }}
        >
          <ContextMenu.Item className="dropdown-item" onSelect={copy}>
            <Copy size={15} />
            {t("复制图片")}
          </ContextMenu.Item>
          <ContextMenu.Item className="dropdown-item" asChild>
            <a href={url} download={name}>
              <Download size={15} />
              {t("下载原件")}
            </a>
          </ContextMenu.Item>
          {onAddCaption && (
            <ContextMenu.Item
              className="dropdown-item"
              onSelect={() => {
                addingCaption.current = true;
              }}
            >
              <Captions size={15} />
              {t("添加图片说明")}
            </ContextMenu.Item>
          )}
          {onReset && (
            <ContextMenu.Item className="dropdown-item" onSelect={onReset}>
              <RotateCcw size={15} />
              {t("恢复原始大小")}
            </ContextMenu.Item>
          )}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
