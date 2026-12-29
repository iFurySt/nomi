import { useComposedText } from "./useComposedText";
import type { Ref, KeyboardEventHandler } from "react";
import { useLanguage } from "../i18n/language";

// The input owns marked text until the IME commits it. The article is keyed
// by note ID, so a draft cannot leak into the next title on navigation.
export function WritingTitle({
  ref,
  value,
  onCommit,
  onBlur,
  onKeyDown,
}: {
  ref: Ref<HTMLInputElement>;
  value: string;
  onCommit: (title: string) => void;
  onBlur: () => void;
  onKeyDown: KeyboardEventHandler<HTMLInputElement>;
}) {
  const { t } = useLanguage();
  const input = useComposedText(value, onCommit, onBlur);
  return (
    <input
      ref={ref}
      className="writing-title"
      aria-label={t("文稿标题")}
      placeholder={t("未命名文稿")}
      {...input}
      onKeyDown={onKeyDown}
    />
  );
}
