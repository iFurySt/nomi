import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GripVertical, X } from "../components/icons";
import {
  languageCodes,
  sameLanguage,
  translationLanguages,
  type LanguageCode,
  type TranslationLanguages,
} from "@nomi/core";
import { Select } from "../components/Select";
import { Tooltip } from "../components/Tooltip";
import { useLanguage } from "../i18n/language";
import { languageOption } from "../i18n/language-option";
import {
  languagePreferences,
  saveLanguagePreferences,
} from "../translation-preference";
import { useWorkspace } from "../workspace-context";

const options = languageCodes.map(languageOption);

export function TranslationLanguageSettings() {
  const { t } = useLanguage();
  const { notify } = useWorkspace();
  const [{ native, targets }, setLanguages] = useState(languagePreferences);
  const preview = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{
    from: number;
    over: number;
    pointerId: number;
    x: number;
    y: number;
    bounds: DOMRect;
    moved: boolean;
  }>();
  useEffect(() => {
    const cancel = () => setDrag(undefined);
    window.addEventListener("blur", cancel);
    return () => window.removeEventListener("blur", cancel);
  }, []);
  const available = options.filter(
    ({ value }) => !sameLanguage(value, native) && !targets.includes(value),
  );
  function save(next: TranslationLanguages) {
    try {
      saveLanguagePreferences(next);
      setLanguages(next);
    } catch {
      notify(t("Couldn’t save language preference."));
    }
  }
  function changeNative(next: LanguageCode) {
    // When a target becomes the native language, exchange the two.
    const updated = targets.map((code) =>
      sameLanguage(code, next) ? native : code,
    );
    save({ native: next, targets: [...new Set(updated)] });
  }
  function targetAt(x: number, y: number) {
    const item = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>(".translation-target");
    return targets.findIndex((code) => code === item?.dataset.code);
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= targets.length) return;
    const ordered = targets.slice();
    ordered.splice(to, 0, ordered.splice(from, 1)[0]);
    save({ native, targets: ordered });
  }
  return (
    <>
      <div className="setting-row">
        <strong>{t("Native language")}</strong>
        <div className="setting-control">
          <Select
            label={t("Native language")}
            searchable
            searchPlaceholder={t("Search languages")}
            value={native}
            options={options}
            onValueChange={changeNative}
          />
        </div>
      </div>
      <div className="setting-row">
        <strong>{t("Target languages")}</strong>
        <div
          className="setting-control translation-targets"
          role="group"
          aria-label={t("Target languages")}
          onPointerMove={(event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) < 4) return;
            if (preview.current)
              preview.current.style.transform = `translate(${dx}px, ${dy}px)`;
            const over = targetAt(event.clientX, event.clientY);
            if (!drag.moved || over !== drag.over)
              setDrag({ ...drag, over, moved: true });
          }}
          onPointerUp={(event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            // A macOS window can receive the release on a different button
            // when the drag starts before the window has keyboard focus.
            const over = targetAt(event.clientX, event.clientY);
            setDrag(undefined);
            move(drag.from, !drag.moved && over === drag.from ? 0 : over);
          }}
          onPointerCancel={() => setDrag(undefined)}
          onLostPointerCapture={() => setDrag(undefined)}
        >
          {targets.map((code, index) => {
            const name = translationLanguages[code];
            const multiple = targets.length > 1;
            return (
              <div
                className="translation-target"
                key={multiple ? code : "single"}
                data-code={code}
                data-dragging={drag?.from === index || undefined}
                data-drop={
                  drag?.over === index && drag.from !== index
                    ? drag.from > index
                      ? "before"
                      : "after"
                    : undefined
                }
                data-multiple={multiple || undefined}
              >
                {multiple ? (
                  <>
                    <Tooltip
                      label={t("Drag to reorder")}
                      hoverOnly
                      disabled={!!drag}
                    >
                      <button
                        className="translation-grip"
                        aria-label={t("Reorder {0}", name)}
                        onPointerDown={(event) => {
                          if (event.button !== 0 || !event.isPrimary) return;
                          event.currentTarget.setPointerCapture(
                            event.pointerId,
                          );
                          setDrag({
                            from: index,
                            over: index,
                            pointerId: event.pointerId,
                            x: event.clientX,
                            y: event.clientY,
                            bounds:
                              event.currentTarget.parentElement!.getBoundingClientRect(),
                            moved: false,
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setDrag(undefined);
                          if (drag) return;
                          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                            e.preventDefault();
                            move(
                              index,
                              index + (e.key === "ArrowLeft" ? -1 : 1),
                            );
                          }
                        }}
                        onClick={(e) => {
                          if (e.detail === 0) move(index, 0);
                        }}
                      >
                        <GripVertical size={13} />
                        {name}
                        {index === 0 && <small>{t("Default")}</small>}
                      </button>
                    </Tooltip>
                    <button
                      className="translation-remove"
                      aria-label={t("Remove {0}", name)}
                      onClick={() =>
                        save({
                          native,
                          targets: targets.filter((item) => item !== code),
                        })
                      }
                    >
                      <X size={12} />
                    </button>
                  </>
                ) : (
                  <Select
                    label={t("Target language")}
                    searchable
                    searchPlaceholder={t("Search languages")}
                    value={code}
                    options={options.filter(
                      ({ value }) => !sameLanguage(native, value),
                    )}
                    onValueChange={(next) => save({ native, targets: [next] })}
                  />
                )}
              </div>
            );
          })}
          {available.length > 0 && (
            <Select<LanguageCode | "">
              className="translation-add"
              label={t("Add language")}
              searchable
              searchPlaceholder={t("Search languages")}
              triggerLabel="+"
              value=""
              options={available}
              onValueChange={(code) => {
                if (code) save({ native, targets: [...targets, code] });
              }}
            />
          )}
        </div>
      </div>
      {drag &&
        createPortal(
          <div
            ref={preview}
            aria-hidden="true"
            className="translation-target translation-target-preview"
            data-multiple
            style={{
              left: drag.bounds.left,
              top: drag.bounds.top,
              width: drag.bounds.width,
              height: drag.bounds.height,
            }}
          >
            <span className="translation-grip">
              <GripVertical size={13} />
              {translationLanguages[targets[drag.from]]}
              {drag.from === 0 && <small>{t("Default")}</small>}
            </span>
            <span className="translation-remove">
              <X size={12} />
            </span>
          </div>,
          document.body,
        )}
    </>
  );
}
