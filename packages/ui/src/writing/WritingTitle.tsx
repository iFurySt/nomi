import { useState, type Ref, type KeyboardEventHandler } from "react";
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
  const [marked, setMarked] = useState<string>();
  return (
    <input
      ref={ref}
      className="writing-title"
      aria-label={t("文稿标题")}
      placeholder={t("未命名文稿")}
      value={marked ?? value}
      onKeyDown={onKeyDown}
      onCompositionStart={(event) => setMarked(event.currentTarget.value)}
      onCompositionEnd={(event) => {
        setMarked(undefined);
        onCommit(event.currentTarget.value);
      }}
      onChange={(event) => {
        // A selection reset during composition can make Chromium deliver a
        // non-composing delete before compositionend. Keep that value local
        // so React does not restore stale marked text on cancellation.
        if (
          marked !== undefined ||
          (event.nativeEvent as InputEvent).isComposing
        )
          setMarked(event.currentTarget.value);
        else onCommit(event.currentTarget.value);
      }}
      onBlur={(event) => {
        if (marked !== undefined) {
          setMarked(undefined);
          onCommit(event.currentTarget.value);
        }
        onBlur();
      }}
    />
  );
}
