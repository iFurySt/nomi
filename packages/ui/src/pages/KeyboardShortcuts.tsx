import { HintButton } from "../components/Tooltip";
import { SettingGroup } from "./SettingGroup";
import { useEffect, useState, type KeyboardEvent } from "react";
import { Keyboard, Pencil, RotateCcw, Search, Trash2, X } from "../components/icons";
import {
  shortcutFromInput,
  validShortcut,
  type ShortcutAction,
} from "@nomi/core";
import {
  defaults,
  formatShortcut,
  macKeys,
  saveShortcuts,
  useShortcuts,
  visibleShortcuts,
} from "../components/workspace-shortcuts";
import { useLanguage } from "../i18n/language";
import "./keyboard-shortcuts.css";

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/command|cmd|⌘/g, "⌘")
    .replace(/option|alt|⌥/g, "⌥")
    .replace(/control|ctrl|⌃/g, "⌃")
    .replace(/shift|⇧/g, "⇧")
    .replace(/[+\s]/g, "");
}

type Recorder = ShortcutAction | "filter";
export function KeyboardShortcuts() {
  const { t } = useLanguage();
  const { bindings, unavailable } = useShortcuts();
  const [query, setQuery] = useState("");
  const [exact, setExact] = useState(false);
  const [group, setGroup] = useState("All");
  const [recording, setRecording] = useState<Recorder>();
  const [error, setError] = useState<{ action: Recorder; message: string }>();
  const commands = visibleShortcuts();
  const groups = [...new Set(commands.map((item) => item.group))];
  const needle = normalize(query);
  const matches = commands.filter(
    ({ action, label, group: category }) =>
      (group === "All" || group === category) &&
      (exact
        ? formatShortcut(bindings[action]) === query
        : [
            t(label),
            label,
            formatShortcut(bindings[action]),
            bindings[action] ?? "",
          ].some((value) => normalize(value).includes(needle))),
  );

  useEffect(() => {
    if (!recording) return;
    const cancel = () => setRecording(undefined);
    window.nomiDesktop?.recordShortcut?.(true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      window.nomiDesktop?.recordShortcut?.(false);
    };
  }, [recording]);

  async function assign(action: ShortcutAction, value: string | null) {
    setError(undefined);
    const taken =
      value &&
      commands.find(
        (row) => row.action !== action && bindings[row.action] === value,
      );
    if (taken) {
      setError({ action, message: t("Used by {0}", t(taken.label)) });
      return;
    }
    setRecording(undefined);
    try {
      if (!(await saveShortcuts({ ...bindings, [action]: value })))
        setError({ action, message: t("Shortcut unavailable. Try another.") });
    } catch {
      setError({ action, message: t("Couldn’t save shortcut.") });
    }
  }
  function capture(action: Recorder) {
    const active = recording === action;
    return {
      "aria-pressed": active,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        event.currentTarget.focus();
        setError(undefined);
        setRecording(active ? undefined : action);
      },
      onBlur: () => {
        if (active) {
          setRecording(undefined);
          setError(undefined);
        }
      },
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
        if (!active || event.key === "Tab") return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          setRecording(undefined);
          setError(undefined);
          return;
        }
        if (["Meta", "Control", "Shift", "Alt"].includes(event.key)) return;
        const key = shortcutFromInput(event.nativeEvent);
        if (!key || !validShortcut(key, macKeys)) {
          setError({ action, message: t("Try another key combination.") });
          return;
        }
        if (action === "filter") {
          setError(undefined);
          setExact(true);
          setQuery(formatShortcut(key));
          setRecording(undefined);
        } else void assign(action, key);
      },
    };
  }
  function search(text: string) {
    setExact(false);
    setQuery(text);
  }
  const filtering = recording === "filter";
  return (
    <div className="keyboard-shortcuts">
      <div className="shortcut-search">
        <Search size={16} />
        <input
          aria-label={t("Search shortcuts")}
          placeholder={t(filtering ? "Press shortcut…" : "Search shortcuts")}
          value={filtering ? "" : query}
          onChange={(event) => search(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") search("");
          }}
        />
        {query && !filtering && (
          <HintButton aria-label={t("Clear search")} onClick={() => search("")}>
            <X size={14} />
          </HintButton>
        )}
        <HintButton
          aria-label={t("Search by key")}
          title={t("Search by key")}
          {...capture("filter")}
        >
          <Keyboard size={17} />
        </HintButton>
      </div>
      {error?.action === "filter" && <p role="alert">{error.message}</p>}
      <div className="shortcut-filters">
        {["All", ...groups].map((category) => (
          <button
            key={category}
            aria-pressed={category === group}
            onClick={() => setGroup(category)}
          >
            {t(category)}
          </button>
        ))}
      </div>
      {groups.map((category) => {
        const rows = matches.filter((row) => row.group === category);
        if (!rows.length) return null;
        return (
          <SettingGroup key={category} title={t(category)}>
            {rows.map(({ action, label }) => {
              const key = bindings[action];
              const name = t(label);
              const active = recording === action;
              const problem =
                error?.action === action
                  ? error.message
                  : action === "translate" && unavailable
                    ? t("Shortcut in use by another app.")
                    : null;
              return (
                <div className="shortcut-row" key={action} data-action={action}>
                  <span>{name}</span>
                  <button
                    className="shortcut-edit"
                    aria-label={t("Edit shortcut for {0}", name)}
                    {...capture(action)}
                  >
                    {active ? (
                      <kbd>{t("Press shortcut…")}</kbd>
                    ) : key ? (
                      <kbd>{formatShortcut(key)}</kbd>
                    ) : (
                      <span>{t("Not set")}</span>
                    )}
                    {!active && <Pencil size={14} />}
                  </button>
                  <div className="shortcut-tools">
                    {key !== defaults[action] && (
                      <HintButton
                        title={t("Restore default")}
                        aria-label={t("Restore shortcut for {0}", name)}
                        onClick={() => void assign(action, defaults[action])}
                      >
                        <RotateCcw size={15} />
                      </HintButton>
                    )}
                    {key && (
                      <HintButton
                        title={t("Remove shortcut")}
                        aria-label={t("Remove shortcut for {0}", name)}
                        onClick={() => void assign(action, null)}
                      >
                        <Trash2 size={15} />
                      </HintButton>
                    )}
                  </div>
                  {problem && <p role="alert">{problem}</p>}
                </div>
              );
            })}
          </SettingGroup>
        );
      })}
      {!matches.length && (
        <div className="shortcut-empty">{t("No matches.")}</div>
      )}
    </div>
  );
}
