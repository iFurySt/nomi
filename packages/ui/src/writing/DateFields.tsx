import { useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "../components/icons";
import { validScalar } from "@nomi/core";
import { Select } from "../components/Select";
import { useLanguage } from "../i18n/language";

const pad = (n: number) => String(n).padStart(2, "0");
export function localNow(date = new Date()) {
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

// Calendar arithmetic uses UTC throughout so a DST transition cannot skip
// or repeat a day. The selected value remains a local calendar date.
function shift(iso: string, days: number, months = 0) {
  const date = new Date(iso);
  date.setUTCMonth(date.getUTCMonth() + months, date.getUTCDate() + days);
  if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return "";
  return date.toISOString().slice(0, 10);
}
export function calendarDays(month: string, monday: boolean) {
  const first = month + "-01";
  const offset = (new Date(first).getUTCDay() + (monday ? 6 : 0)) % 7;
  const last = shift(first, -1, 1);
  const count = last ? Number(last.slice(-2)) : 31;
  return Array.from({ length: Math.ceil((count + offset) / 7) * 7 }, (_, i) =>
    shift(first, i - offset),
  );
}

type FieldProps = { value: string; change: (value: string) => void };
export function DateField({ value, change }: FieldProps) {
  const { language, t } = useLanguage();
  const today = localNow().date;
  const valid = !!value && validScalar("date", value);
  const [month, setMonth] = useState(() => (valid ? value : today).slice(0, 7));
  const grid = useRef<HTMLDivElement>(null);
  const monday = language === "zh-Hans";
  const days = calendarDays(month, monday);
  const first = month + "-01";
  const previous = shift(first, 0, -1);
  const next = shift(first, 0, 1);
  const tabStop =
    [value, today].find(
      (d) => d.startsWith(month + "-") && validScalar("date", d),
    ) || first;
  const title = new Date(first).toLocaleDateString(language, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const weekday = new Intl.DateTimeFormat(language, {
    weekday: monday ? "narrow" : "short",
    timeZone: "UTC",
  });
  function choose(date: string) {
    change(date);
    if (date && validScalar("date", date)) setMonth(date.slice(0, 7));
  }
  function navigate(event: KeyboardEvent, day: string) {
    const delta: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    if (!(event.key in delta)) return;
    event.preventDefault();
    const dest = shift(day, delta[event.key]);
    if (!dest) return;
    if (!dest.startsWith(month)) setMonth(dest.slice(0, 7));
    requestAnimationFrame(() =>
      grid.current
        ?.querySelector<HTMLButtonElement>(`[data-day="${dest}"]`)
        ?.focus(),
    );
  }
  return (
    <>
      <div className="column-date-line">
        <label>
          <CalendarDays size={15} />
          <input
            type="text"
            aria-label={t("Date")}
            placeholder="YYYY-MM-DD"
            maxLength={10}
            autoComplete="off"
            spellCheck={false}
            value={value}
            aria-invalid={!!value && !valid}
            onChange={(e) => choose(e.target.value)}
          />
        </label>
        <button type="button" onClick={() => choose(today)}>
          {t("Today")}
        </button>
      </div>
      <div className="column-month">
        <button
          type="button"
          aria-label={t("Previous month")}
          disabled={!previous}
          onClick={() => setMonth(previous.slice(0, 7))}
        >
          <ChevronLeft size={16} />
        </button>
        <strong aria-live="polite">{title}</strong>
        <button
          type="button"
          aria-label={t("Next month")}
          disabled={!next}
          onClick={() => setMonth(next.slice(0, 7))}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="column-days" role="group" aria-label={title} ref={grid}>
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} aria-hidden>
            {weekday.format(Date.UTC(2023, 0, i + (monday ? 2 : 1)))}
          </span>
        ))}
        {days.map((day, i) =>
          day ? (
            <button
              key={day}
              type="button"
              data-day={day}
              data-outside={!day.startsWith(month) || undefined}
              aria-label={day}
              aria-pressed={day === value}
              aria-current={day === today ? "date" : undefined}
              tabIndex={tabStop === day ? 0 : -1}
              onKeyDown={(e) => navigate(e, day)}
              onClick={() => choose(day)}
            >
              {Number(day.slice(-2))}
            </button>
          ) : (
            <span key={i + "-blank"} />
          ),
        )}
      </div>
    </>
  );
}

const minutes = Array.from({ length: 60 }, (_, i) => ({
  value: pad(i),
  label: pad(i),
}));
const hours = minutes.slice(0, 24);
export function TimeField({
  value,
  change,
  seconds,
}: FieldProps & { seconds: boolean }) {
  const { t } = useLanguage();
  const parts = value.split(":");
  return (
    <div className="column-time-line">
      <Clock size={15} />
      <span>{t("Time")}</span>
      {["Hour", "Minute", "Second"]
        .slice(0, seconds ? 3 : 2)
        .map((label, i) => (
          <div key={label}>
            {i > 0 && <span>:</span>}
            <Select
              label={t(label)}
              value={parts[i] ?? ""}
              placeholder="– –"
              options={i === 0 ? hours : minutes}
              popoverClassName="column-time-options"
              onValueChange={(part) => {
                const next = (value || (seconds ? "00:00:00" : "00:00")).split(
                  ":",
                );
                next[i] = part;
                change(next.join(":"));
              }}
            />
          </div>
        ))}
    </div>
  );
}
