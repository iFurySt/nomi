import { describe, expect, it } from "vitest";
import { calendarDays, localNow } from "./DateFields";

describe("local date selection", () => {
  it("lays out whole weeks in English and Chinese calendars", () => {
    expect(calendarDays("2025-04", false)[0]).toBe("2025-03-30");
    expect(calendarDays("2025-04", true)[0]).toBe("2025-03-31");
    expect(calendarDays("2025-03", false)).toHaveLength(42);
    expect(calendarDays("2021-02", true)).toHaveLength(28);
  });
  it("keeps leap days and December rollover in calendar time", () => {
    expect(calendarDays("2024-02", true)).toContain("2024-02-29");
    expect(calendarDays("2023-02", true)).not.toContain("2023-02-29");
    expect(calendarDays("2025-12", true).at(-1)).toBe("2026-01-04");
    expect(localNow(new Date(2025, 3, 28, 0, 8))).toEqual({
      date: "2025-04-28",
      time: "00:08",
    });
  });
});
