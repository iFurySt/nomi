import { useState, type ReactElement } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  Eraser,
  CalendarDays,
  CalendarClock,
  Clock,
  ClockPlus,
  History,
  Hash,
  Text,
  ListChecks,
  CircleChevronDown,
} from "../components/icons";
import {
  isSystemFormat,
  validScalar,
  type ColumnFormat,
  type ScalarFormat,
} from "@nomi/core";
import { DateField, TimeField, localNow } from "./DateFields";
import "./column-value.css";
import { useLanguage } from "../i18n/language";

export const columnKinds = {
  text: { label: "Text", icon: Text },
  select: { label: "Single select", icon: CircleChevronDown },
  multi: { label: "Multi-select", icon: ListChecks },
  number: { label: "Number", icon: Hash },
  date: { label: "Date", icon: CalendarDays },
  time: { label: "Time", icon: Clock },
  datetime: { label: "Date and time", icon: CalendarClock },
  created: { label: "Created time", icon: ClockPlus },
  edited: { label: "Last edited time", icon: History },
};

export function formatCell(value: string, format?: ColumnFormat) {
  if (isSystemFormat(format) && /^\d{4}-\d\d-\d\dT.*Z$/.test(value)) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) {
      const pad = (n: number) => String(n).padStart(2, "0");
      return (
        date.getFullYear() +
        "-" +
        pad(date.getMonth() + 1) +
        "-" +
        pad(date.getDate()) +
        " " +
        pad(date.getHours()) +
        ":" +
        pad(date.getMinutes())
      );
    }
  }
  return format === "datetime" && validScalar(format, value)
    ? value.replace("T", " ")
    : value;
}

export function ColumnValueEditor({
  format,
  value,
  label,
  change,
  children,
  onOpenChange,
}: {
  format: ScalarFormat;
  value: string;
  label: string;
  change: (value: string) => void;
  children: ReactElement;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);

  const toggle = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="property-popover column-value"
          data-format={format}
          align="center"
          sideOffset={7}
          collisionPadding={10}
          onOpenAutoFocus={(event) => {
            if (format === "number") return;
            event.preventDefault();
            (event.target as HTMLElement).focus({ preventScroll: true });
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={label}
        >
          <ValueForm
            format={format}
            value={value}
            label={label}
            save={(next) => {
              if (next !== value) change(next);
              toggle(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

// Keep edits local to the open popover. Escape, Cancel and outside clicks
// discard the entire draft, including a pending clear.
function ValueForm({
  format,
  value,
  label,
  save,
}: {
  format: ScalarFormat;
  value: string;
  label: string;
  save: (next: string) => void;
}) {
  const { t } = useLanguage();
  const valid = validScalar(format, value);
  const initial = valid ? value : "";
  const hasDate = format === "datetime" || format === "date";
  const hasTime = format === "datetime" || format === "time";
  const [date, setDate] = useState(hasDate ? initial.slice(0, 10) : "");
  const [time, setTime] = useState(() =>
    format === "time" ? initial : initial.slice(11) || localNow().time,
  );
  const [number, setNumber] = useState(initial);
  const [cleared, setCleared] = useState(false);
  const draft =
    format === "number"
      ? number
      : format === "datetime"
        ? date + "T" + time
        : hasDate
          ? date
          : time;
  const canSave = cleared || (!!draft && validScalar(format, draft));
  return (
    <form
      className="property-form"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (canSave) save(cleared ? "" : draft);
      }}
    >
      {!valid && !cleared && <span className="column-previous">{value}</span>}
      {hasDate && (
        <DateField
          value={date}
          change={(d) => {
            setCleared(false);
            setDate(d);
            if (d && !time) setTime(localNow().time);
          }}
        />
      )}
      {hasTime && (
        <TimeField
          value={time}
          seconds={/:\d\d:\d\d$/.test(initial)}
          change={(v) => {
            setCleared(false);
            setTime(v);
          }}
        />
      )}
      {format === "number" && (
        <input
          type="text"
          inputMode="decimal"
          aria-label={label}
          placeholder={t("Number")}
          value={number}
          aria-invalid={!!number && !canSave}
          onChange={(e) => {
            setNumber(e.target.value);
            setCleared(false);
          }}
        />
      )}
      <div className="property-actions">
        {value && (
          <button
            className="column-clear"
            type="button"
            disabled={cleared}
            aria-label={t("Clear value")}
            onClick={() => {
              setDate("");
              setTime("");
              setNumber("");
              setCleared(true);
            }}
          >
            <Eraser size={14} />
            {t("Clear")}
          </button>
        )}
        <Popover.Close type="button">{t("Cancel")}</Popover.Close>
        <button className="property-save" type="submit" disabled={!canSave}>
          {t("Save")}
        </button>
      </div>
    </form>
  );
}
