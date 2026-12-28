import { useLayoutEffect, type ReactNode, type RefObject } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Captions,
  Crop,
  RotateCwSquare,
  Scaling,
  LoaderCircle,
  Copy,
  Download,
} from "../components/icons";
import type { ImageCrop } from "@nomi/core";
import { useCopyImage } from "../canvas/ImageMenu";
import { RestoreImageIcon } from "../components/RestoreImageIcon";
import { CompressImageIcon } from "../components/CompressImageIcon";
import { Tooltip } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";

type Align = "left" | "center" | "right";
export type ImageLineActions = {
  grouped: boolean;
  onBoundary: (direction: "previous" | "next") => boolean;
  align: Align;
  onCrop: (crop: ImageCrop | null) => void;
  onAlign: (value: Align) => void;
  onEnter: () => void;
  onRemove: () => void;
};

export function ImageToolbar({
  anchor,
  line,
  dismiss,
  crop,
  onCrop,
  onReset,
  cropping,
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
  crop?: ImageCrop;
  onCrop: () => void;
  onReset?: () => void;
  cropping?: { apply: () => void; cancel: () => void };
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
  const copy = useCopyImage(url, crop);
  useLayoutEffect(() => {
    if (!cropping) return;
    window.addEventListener("blur", dismiss);
    return () => window.removeEventListener("blur", dismiss);
  }, [cropping, dismiss]);

  function afterCrop(run?: () => void) {
    if (!cropping || !run) return run;
    return () => {
      cropping.apply();
      run();
    };
  }
  function action(
    className: string,
    label: string,
    icon: ReactNode,
    onClick?: () => void,
    pressed?: boolean,
  ) {
    return (
      onClick && (
        <Tooltip label={label} hoverOnly>
          <button
            type="button"
            aria-label={label}
            aria-pressed={pressed}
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
          onEscapeKeyDown={(e) => {
            if (cropping) {
              e.preventDefault();
              cropping.cancel();
            }
          }}
          onInteractOutside={(e) => {
            if (
              anchor.current?.contains(e.target as Node) ||
              (cropping &&
                anchor.current?.parentElement?.contains(e.target as Node))
            )
              e.preventDefault();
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
                onClick={afterCrop(() => line.onAlign(value))}
              >
                <Icon size={17} />
              </button>
            </Tooltip>
          ))}
          <span className="writing-toolbar-divider action-divider" />
          {action(
            "image-open-crop",
            t("裁剪图片"),
            <Crop size={17} />,
            cropping?.apply ?? onCrop,
            !!cropping,
          )}
          {action(
            "image-crop-reset",
            t("恢复完整图片"),
            <RestoreImageIcon size={18} />,
            onReset,
          )}
          {action(
            "image-add-caption",
            t(caption ? "编辑图片说明" : "添加图片说明"),
            <Captions size={17} />,
            afterCrop(onCaption),
          )}
          {action(
            "image-inline-rotate",
            t("顺时针旋转 90°"),
            rotating ? (
              <LoaderCircle className="image-spin" size={17} />
            ) : (
              <RotateCwSquare size={18} />
            ),
            afterCrop(onRotate),
          )}
          {action(
            "image-open-resize",
            t("调整图片尺寸"),
            <Scaling size={17} />,
            afterCrop(onResize),
          )}
          {action(
            "image-open-compress",
            t("压缩图片"),
            <CompressImageIcon size={17} />,
            afterCrop(onCompress),
          )}
          <span className="writing-toolbar-divider action-divider" />
          {action(
            "image-copy",
            t("复制图片"),
            <Copy size={17} />,
            afterCrop(copy),
          )}
          {action(
            "image-toolbar-download",
            t("下载原件"),
            <Download size={17} />,
            afterCrop(onDownload),
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
