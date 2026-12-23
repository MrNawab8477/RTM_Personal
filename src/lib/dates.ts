export function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) throw new Error("Enter a valid date.");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error("Enter a valid date.");
  }
  return date;
}

export function todayUtc() {
  return parseDate(new Date().toISOString().slice(0, 10));
}

export function indiaDate(at: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return parseDate(`${part("year")}-${part("month")}-${part("day")}`);
}

export function dueDateForPeriod(period: string, dueDay: number) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    throw new Error("Enter a valid billing month and due day.");
  }
  const [year, month] = period.split("-").map(Number);
  if (year < 1000) throw new Error("Enter a valid billing month.");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1, Math.min(dueDay, lastDay)));
}

export function dateText(date: Date) {
  return date.toISOString().slice(0, 10);
}

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function displayDate(date: Date) {
  if (Number.isNaN(date.valueOf())) throw new Error("Cannot display an invalid date.");
  return `${String(date.getUTCDate()).padStart(2, "0")} ${monthNames[date.getUTCMonth()]} ${String(date.getUTCFullYear()).padStart(4, "0")}`;
}

export function displayMonth(period: string) {
  const date = parseDate(`${period}-01`);
  return `${monthNames[date.getUTCMonth()]} ${String(date.getUTCFullYear()).padStart(4, "0")}`;
}
