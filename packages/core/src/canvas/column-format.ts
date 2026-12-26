// Store the original spelling alongside a column's semantics. In particular,
// an imported month or date range must survive a switch to a date picker.
export const scalarFormats = ["number", "date", "time", "datetime"] as const;
export const columnFormats = [...scalarFormats, "created", "edited"] as const;
export type ScalarFormat = (typeof scalarFormats)[number];
export type ColumnFormat = (typeof columnFormats)[number];

export function isSystemFormat(format?: ColumnFormat) {
  return format === "created" || format === "edited";
}

export function validScalar(format: ColumnFormat, value: string): boolean {
  if (!value) return true;
  switch (format) {
    case "number":
      return (
        /^-?(?:\d+|\d*\.\d+)(?:[eE][+-]?\d+)?$/.test(value) &&
        Number.isFinite(Number(value))
      );
    case "date":
      return (
        /^\d{4}-\d\d-\d\d$/.test(value) &&
        !value.startsWith("0000") &&
        Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString().startsWith(value)
      );
    case "time":
      return /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value);
    case "datetime":
      return (
        value[10] === "T" &&
        validScalar("date", value.slice(0, 10)) &&
        value.length > 11 &&
        validScalar("time", value.slice(11))
      );
    default:
      return false;
  }
}

export function scalarOrder(format: ColumnFormat, value: string) {
  if (!value) return NaN;
  if (isSystemFormat(format)) return Date.parse(value);
  if (!validScalar(format, value)) return NaN;
  if (format === "number") return Number(value);
  if (format === "time") return Date.parse("1970-01-01T" + value + "Z");
  return Date.parse(format === "date" ? value : value + "Z");
}
