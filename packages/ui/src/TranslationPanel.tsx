import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  Pin,
  PinFilled,
  RotateCw,
  Settings,
  X,
} from "./components/icons";
import {
  translationLimit,
  translationFormat,
  translationResult,
  type TranslationFormat,
  type TranslationCopy,
  automaticTarget,
  languageCodes,
  type LanguageCode,
  isTranslationLanguage,
  translationLanguages,
  type TranslationLanguage,
  type TranslationEvent,
  type TranslationSelection,
  type Theme,
} from "@nomi/core";
import { workspaceKey } from "@nomi/platform";
import { ContentLanguageProvider, useLanguage } from "./i18n/language";
import { useResolvedTheme } from "./use-resolved-theme";
import {
  languagePreferences,
  languagesKey,
  translationPreferences,
} from "./translation-preference";
import { Tooltip } from "./components/Tooltip";
import { Skeleton } from "./components/Skeleton";
import "./translation-panel.css";

type Bridge = NonNullable<Window["nomiTranslation"]>;

function panelTheme(): Theme {
  try {
    const theme = JSON.parse(localStorage.getItem(workspaceKey) ?? "{}").theme;
    if (theme === "system" || theme === "dark") return theme;
  } catch {
    /* Default workbench palette. */
  }
  return "light";
}

export function TranslationPanel({ bridge }: { bridge: Bridge }) {
  const [initial, setInitial] = useState<TranslationSelection>();
  useEffect(() => {
    void bridge.selection().then(setInitial);
  }, [bridge]);
  if (!initial) return null;
  return (
    <ContentLanguageProvider language={initial.language}>
      <Translation bridge={bridge} initial={initial} />
    </ContentLanguageProvider>
  );
}

function LanguagePicker({
  languages,
  label,
  value,
  hint,
  onChange,
}: {
  languages: LanguageCode[];
  label: string;
  value: TranslationLanguage;
  hint?: string;
  onChange: (value: TranslationLanguage) => void;
}) {
  const { t } = useLanguage();
  const display = value === "auto" ? t("Auto") : translationLanguages[value];
  return (
    <label className="translation-language">
      <span>{display}</span>
      {value === "auto" && hint && (
        <span className="translation-hint">{hint}</span>
      )}
      <ChevronDown size={12} />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => {
          if (isTranslationLanguage(e.target.value)) onChange(e.target.value);
        }}
      >
        <option value="auto">{t("Auto")}</option>
        {languages.map((code) => (
          <option key={code} value={code}>
            {translationLanguages[code]}
          </option>
        ))}
      </select>
    </label>
  );
}

function CopyButton({
  bridge,
  item,
  label,
}: {
  bridge: Bridge;
  item: TranslationCopy;
  label: string;
}) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const value = typeof item === "string" ? item : item.source;
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timeout);
  }, [copied]);
  useEffect(() => setCopied(false), [value]);
  return (
    <Tooltip label={copied ? t("Copied") : label} side="left">
      <button
        className="translation-reveal"
        aria-label={label}
        onClick={async () => setCopied(await bridge.copy(item))}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </Tooltip>
  );
}

function TranslationRow({
  bridge,
  text,
  register,
  done,
}: {
  bridge: Bridge;
  text: string;
  register?: "Casual" | "Formal";
  done: boolean;
}) {
  const { t } = useLanguage();
  const label =
    register === "Formal"
      ? t("Copy formal translation")
      : register === "Casual"
        ? t("Copy casual translation")
        : t("Copy translation");
  return (
    <div className="translation-row">
      <div>
        {register && <div className="translation-register">{t(register)}</div>}
        <div data-selectable-content dir="auto">
          {text}
        </div>
      </div>
      {done && (
        <CopyButton
          bridge={bridge}
          item={register === "Formal" ? "formal" : "primary"}
          label={label}
        />
      )}
    </div>
  );
}

function Translation({
  bridge,
  initial,
}: {
  bridge: Bridge;
  initial: TranslationSelection;
}) {
  const [names] = useState(
    () => new Intl.DisplayNames(initial.language, { type: "language" }),
  );
  const [mode] = useState(panelTheme);
  const theme = useResolvedTheme(mode);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.add("translation-window");
  }, [theme]);
  const { t } = useLanguage();
  const [text, setText] = useState(initial.text);
  const [edited, setEdited] = useState(false);
  const [phase, setPhase] = useState<TranslationEvent["type"] | "idle">("idle");
  const [output, setOutput] = useState("");
  const [format, setFormat] = useState<TranslationFormat>("plain");
  const { primary, formal, note } = translationResult(
    output,
    format,
    phase === "delta",
  );
  const expressions =
    format === "expressions" && (phase === "delta" || !!formal);
  const [pinned, setPinned] = useState(initial.pinned ?? false);
  const [from, setFrom] = useState<TranslationLanguage>("auto");
  const [to, setTo] = useState<TranslationLanguage>("auto");
  const [languages, setLanguages] = useState(languagePreferences);
  const [detected, setDetected] = useState<string>();
  const [requestedTarget, setRequestedTarget] = useState<LanguageCode>();
  const ordered = [
    ...new Set([languages.native, ...languages.targets, ...languageCodes]),
  ];
  const resolvedFrom = from === "auto" ? detected : from;
  const resolvedTo =
    to !== "auto"
      ? to
      : (requestedTarget ??
        (resolvedFrom ? automaticTarget(resolvedFrom, languages) : undefined));
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === languagesKey || event.key === null)
        setLanguages(languagePreferences());
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  // While editing, update only the language hints. Enter submits the text.
  useEffect(() => {
    if (
      phase !== "idle" ||
      from !== "auto" ||
      !edited ||
      !text.trim() ||
      text.length > translationLimit
    )
      return;
    let active = true;
    const timer = setTimeout(() => {
      void bridge
        .detect(text)
        .then((code) => {
          if (active && code) setDetected(code);
        })
        .catch(() => {});
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [phase, from, text, edited, bridge]);
  const pinLabel = t(pinned ? "Unpin" : "Pin");
  const request = useRef(0);
  const panel = useRef<HTMLElement>(null);
  const source = useRef<HTMLTextAreaElement>(null);
  const tooLong =
    text.length > translationLimit || (!edited && initial.tooLong);

  useLayoutEffect(() => {
    const field = source.current!;
    const end = field.value.length;
    field.setSelectionRange(end, end);
  }, []);

  async function run(input = text, sourceLanguage = from, targetLanguage = to) {
    if (!input.trim() || input.length > translationLimit) return;
    const id = ++request.current;
    if (phase === "delta") bridge.cancel();
    setOutput("");
    setPhase("delta");
    setRequestedTarget(undefined);
    const code =
      sourceLanguage === "auto"
        ? await bridge.detect(input).catch(() => null)
        : sourceLanguage;
    if (id !== request.current) return;
    setDetected(code ?? undefined);
    const target =
      targetLanguage !== "auto"
        ? targetLanguage
        : automaticTarget(code ?? "", languages);
    const nextFormat = translationFormat(code, target, languages.native);
    setFormat(nextFormat);
    setRequestedTarget(target);
    bridge.translate(id, input, {
      ...translationPreferences(),
      source: sourceLanguage,
      format: nextFormat,
      target,
    });
  }
  function changeLanguages(
    nextFrom: TranslationLanguage,
    nextTo: TranslationLanguage,
    input = text,
  ) {
    setDetected(undefined);
    setFrom(nextFrom);
    setTo(nextTo);
    run(input, nextFrom, nextTo);
  }
  function swap() {
    const nextFrom = isTranslationLanguage(resolvedTo) ? resolvedTo : "auto";
    const nextTo = isTranslationLanguage(resolvedFrom) ? resolvedFrom : "auto";
    const nextText = phase === "done" && primary ? primary : text;
    setText(nextText);
    setEdited(true);
    changeLanguages(nextFrom, nextTo, nextText);
  }
  useLayoutEffect(() => {
    const root = panel.current!;
    bridge.resize(root.offsetHeight);
    const observer = new ResizeObserver(() => bridge.resize(root.offsetHeight));
    observer.observe(root);
    return () => observer.disconnect();
  }, [bridge]);
  useEffect(() => {
    const unsubscribe = bridge.onResult((id, event) => {
      if (id !== request.current) return;
      setPhase(event.type);
      if (event.type === "delta")
        setOutput((previous) => previous + event.text);
      else setOutput(event.type === "done" ? event.text : "");
    });
    const close = (e: KeyboardEvent) => {
      if (!e.isComposing && e.key === "Escape") bridge.close();
    };
    window.addEventListener("keydown", close);
    // A Strict Mode re-subscription must not repeat the initial request.
    if (!request.current) run();
    return () => {
      unsubscribe();
      window.removeEventListener("keydown", close);
    };
  }, [bridge]);

  const retry = phase === "failed" || phase === "busy";
  return (
    <main className="translation-panel" ref={panel} lang={initial.language}>
      <header className="translation-toolbar">
        <Tooltip label={pinLabel} side="bottom">
          <button
            aria-label={pinLabel}
            aria-pressed={pinned}
            onClick={() => {
              bridge.pin(!pinned);
              setPinned(!pinned);
            }}
          >
            {pinned ? <PinFilled size={14} /> : <Pin size={14} />}
          </button>
        </Tooltip>
        <LanguagePicker
          languages={ordered}
          label={t("Source language")}
          value={from}
          hint={detected ? names.of(detected.split("-")[0]) : undefined}
          onChange={(next) => changeLanguages(next, to)}
        />
        <Tooltip label={t("Swap languages")} side="bottom">
          <button
            aria-label={t("Swap languages")}
            disabled={
              (!resolvedFrom && !resolvedTo) ||
              (phase === "done" && primary.length > translationLimit)
            }
            onClick={swap}
          >
            <ArrowLeftRight size={14} />
          </button>
        </Tooltip>
        <LanguagePicker
          languages={ordered}
          label={t("Target language")}
          value={to}
          hint={resolvedTo ? names.of(resolvedTo.split("-")[0]) : undefined}
          onChange={(next) => changeLanguages(from, next)}
        />
        <Tooltip label={t("Translation settings")} side="bottom">
          <button
            className="translation-reveal"
            aria-label={t("Translation settings")}
            onClick={() => bridge.settings("translate")}
          >
            <Settings size={15} />
          </button>
        </Tooltip>
        <Tooltip label={t("Close")} side="bottom">
          <button aria-label={t("Close")} onClick={bridge.close}>
            <X size={14} />
          </button>
        </Tooltip>
      </header>
      <div className="translation-source">
        <textarea
          ref={source}
          aria-label={t("Source text")}
          placeholder={t("Enter text")}
          dir="auto"
          rows={1}
          autoFocus
          spellCheck={false}
          value={text}
          onChange={(e) => {
            request.current++;
            bridge.cancel();
            setEdited(true);
            setDetected(undefined);
            setRequestedTarget(undefined);
            setText(e.target.value);
            setOutput("");
            setPhase("idle");
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.key !== "Enter" || e.shiftKey)
              return;
            e.preventDefault();
            if (phase !== "delta" && phase !== "done") run();
          }}
        />
        {text && !tooLong && (
          <CopyButton
            bridge={bridge}
            item={{ source: text }}
            label={t("Copy source")}
          />
        )}
      </div>
      <div className="translation-output">
        <div
          className="translation-text"
          aria-live="polite"
          aria-busy={phase === "delta"}
          aria-label={t("Translation")}
        >
          {primary ? (
            <>
              <TranslationRow
                bridge={bridge}
                text={primary}
                register={expressions ? "Casual" : undefined}
                done={phase === "done"}
              />
              {note && (
                <div
                  className="translation-note"
                  dir="auto"
                  data-selectable-content
                >
                  {note}
                </div>
              )}
              {formal && (
                <TranslationRow
                  bridge={bridge}
                  text={formal}
                  register="Formal"
                  done={phase === "done"}
                />
              )}
            </>
          ) : phase === "delta" ? (
            <Skeleton width="52%" height={12} />
          ) : phase === "connect" ? (
            <button
              className="translation-action"
              onClick={() => bridge.settings("chatgpt")}
            >
              {t("Connect ChatGPT")}
            </button>
          ) : tooLong ? (
            <span>{t("Select a shorter passage.")}</span>
          ) : retry ? (
            <span>
              {phase === "busy"
                ? t("ChatGPT is busy.")
                : t("Translation failed.")}
            </span>
          ) : (
            <span>{t("Translation")}</span>
          )}
        </div>
        {(retry || phase === "idle") && text.trim() && !tooLong ? (
          <Tooltip label={t(retry ? "Retry" : "Translate")} side="left">
            <button
              aria-label={t(retry ? "Retry" : "Translate")}
              onClick={() => run()}
            >
              {retry ? <RotateCw size={14} /> : <ArrowRight size={15} />}
            </button>
          </Tooltip>
        ) : null}
      </div>
    </main>
  );
}
