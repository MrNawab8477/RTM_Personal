import { describe, expect, it } from "vitest";
import { dateText, displayDate, displayMonth, parseDate } from "./dates";

describe("date display", () => {
  it("uses a padded day, abbreviated English month and year without changing the stored date", () => {
    const date = parseDate("2026-12-01");
    expect(displayDate(date)).toBe("01 Dec 2026");
    expect(dateText(date)).toBe("2026-12-01");
    expect(displayDate(parseDate("2024-02-29"))).toBe("29 Feb 2024");
    expect(displayMonth("2026-01")).toBe("Jan 2026");
  });
});
