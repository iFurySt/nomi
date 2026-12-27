import type { ReactNode, RefObject } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Captions,
  RotateCwSquare,
  Scaling,
  LoaderCircle,
  Copy,
  Download,
} from "../components/icons";
import { useCopyImage } from "../canvas/ImageMenu";
import { CompressImageIcon } from "../components/CompressImageIcon";
import { Tooltip } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";

type Align = "left" | "center" | "right";
export type ImageLineActions = {
  grouped: boolean;
  align: Align;
  onAlign: (value: Align) => void;
  onEnter: () => void;
};

export function ImageToolbar({
  anchor,
  line,
  dismiss,
  caption,
  onCaption,
  onRotate,
  rotating,
  onCompress,
  onResize,
  url,
  onDownload,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  line: ImageLineActions;
  dismiss: () => void;
  caption?: string;
  onCaption?: () => void;
  onRotate?: () => void;
  rotating: boolean;
  onCompress?: () => void;
  onResize?: () => void;
  url: string;
  onDownload: () => void;
}) {
  const { t } = useLanguage();
  const copy = useCopyImage(url);
  function action(
    className: string,
    label: string,
    icon: ReactNode,
    onClick?: () => void,
  ) {
    return (
      onClick && (
        <Tooltip label={label} hoverOnly>
          <button
            type="button"
            aria-label={label}
            className={className}
            onClick={onClick}
            disabled={rotating}
          >
            {icon}
          </button>
        </Tooltip>
      )
    );
  }
  return (
    <Popover.Root open onOpenChange={(open) => !open && dismiss()}>
      <Popover.Anchor virtualRef={anchor} />
      <Popover.Portal>
        <Popover.Content
          role="toolbar"
          className="action-surface action-row writing-selection-toolbar writing-image-toolbar"
          aria-label={t("图片操作")}
          side="top"
          sideOffset={8}
          collisionPadding={12}
          hideWhenDetached
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onPointerDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (anchor.current?.contains(e.target as Node)) e.preventDefault();
          }}
        >
          {(
            [
              ["left", "左对齐", AlignLeft],
              ["center", "居中对齐", AlignCenter],
              ["right", "右对齐", AlignRight],
            ] as const
          ).map(([value, text, Icon]) => (
            <Tooltip key={value} label={t(text)} hoverOnly>
              <button
                type="button"
                aria-label={t(text)}
                aria-pressed={line.align === value}
                data-align={value}
                onClick={() => line.onAlign(value)}
              >
                <Icon size={17} />
              </button>
            </Tooltip>
          ))}
          {(onCaption || onRotate || onCompress || onResize) && (
            <span className="writing-toolbar-divider action-divider" />
          )}
          {action(
            "image-add-caption",
            t(caption ? "编辑图片说明" : "添加图片说明"),
            <Captions size={17} />,
            onCaption,
          )}
          {action(
            "image-inline-rotate",
            t("顺时针旋转 90°"),
            rotating ? (
              <LoaderCircle className="image-spin" size={17} />
            ) : (
              <RotateCwSquare size={18} />
            ),
            onRotate,
          )}
          {action(
            "image-open-resize",
            t("调整图片尺寸"),
            <Scaling size={17} />,
            onResize,
          )}
          {action(
            "image-open-compress",
            t("压缩图片"),
            <CompressImageIcon size={17} />,
            onCompress,
          )}
          <span className="writing-toolbar-divider action-divider" />
          {action("image-copy", t("复制图片"), <Copy size={17} />, copy)}
          {action(
            "image-toolbar-download",
            t("下载原件"),
            <Download size={17} />,
            onDownload,
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
