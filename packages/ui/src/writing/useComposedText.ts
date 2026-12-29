import {
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type FocusEvent,
} from "react";

type TextControl = HTMLInputElement | HTMLTextAreaElement;

// Keep marked text in the control. Only confirmed content belongs to the
// document, its undo history and the autosave queue.
export function useComposedText(
  value: string,
  onCommit: (text: string) => void,
  onBlur: () => void,
) {
  const [marked, setMarked] = useState<string>();
  return {
    value: marked ?? value,
    onCompositionStart(event: CompositionEvent<TextControl>) {
      setMarked(event.currentTarget.value);
    },
    onCompositionEnd(event: CompositionEvent<TextControl>) {
      setMarked(undefined);
      onCommit(event.currentTarget.value);
    },
    onChange(event: ChangeEvent<TextControl>) {
      // A selection reset can deliver a non-composing delete before
      // compositionend. Keep it local so React doesn't restore stale text.
      if (marked !== undefined || (event.nativeEvent as InputEvent).isComposing)
        setMarked(event.currentTarget.value);
      else onCommit(event.currentTarget.value);
    },
    onBlur(event: FocusEvent<TextControl>) {
      if (marked !== undefined) {
        setMarked(undefined);
        onCommit(event.currentTarget.value);
      }
      onBlur();
    },
  };
}
