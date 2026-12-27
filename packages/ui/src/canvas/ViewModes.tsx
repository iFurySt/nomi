import { Tooltip } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";

const paths = {
  Inline: "M3 10h2m4 0h8",
  Card: "M3 3.5h14M3 16.5h14M3 7h14v6H3z",
  Preview: "M3 16.5h14M3 4h14v9H3z",
};
export type ViewMode = keyof typeof paths;
const modes = [
  ["Inline", "Inline view"],
  ["Card", "Card view"],
  ["Preview", "Preview view"],
] as const;

export function ViewModeIcon({ mode }: { mode: ViewMode }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={paths[mode]} />
    </svg>
  );
}

export function ViewModes({
  mode,
  onChange,
  canPreview,
  online = false,
  disabled = false,
}: {
  mode: ViewMode;
  onChange: (mode: ViewMode) => void;
  canPreview: boolean;
  online?: boolean;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <>
      {modes.map(([key, label]) => {
        if (key === "Preview" && !canPreview) return null;
        const text = t(online && key === "Preview" ? "Online preview" : label);
        return (
          <Tooltip label={text} key={key}>
            <button
              type="button"
              className="attachment-action"
              data-mode={key}
              aria-label={text}
              disabled={disabled}
              aria-pressed={key === mode}
              onClick={() => onChange(key)}
            >
              <ViewModeIcon mode={key} />
            </button>
          </Tooltip>
        );
      })}
    </>
  );
}
