import type { ReactNode } from "react";
import { X } from "../components/icons";
import { Modal } from "../components/primitives";
import { useLanguage } from "../i18n/language";
import "./image-lightbox.css";

export function PreviewLightbox({
  title,
  description,
  variant,
  onClose,
  children,
}: {
  title: string;
  description: string;
  variant: "image" | "attachment";
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      hideHeader
      title={title}
      description={description}
      initialFocus="[data-close]"
      overlayClassName={
        variant === "image" ? "image-veil" : "image-veil attachment-veil"
      }
      className={
        variant === "image" ? "asset-image-lightbox" : "attachment-reader"
      }
    >
      <div className="image-dismiss" aria-hidden="true" onClick={onClose} />
      <button
        type="button"
        data-close
        className={variant + "-close"}
        aria-label={t("Close dialog")}
        onClick={onClose}
      >
        <X size={17} />
      </button>
      {children}
    </Modal>
  );
}
