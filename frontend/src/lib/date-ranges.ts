export type DateRangePreset =
  | "this_month"
  | "last_30_days"
  | "last_90_days"
  | "current_fy"
  | "custom";

export type FixedDateRangePreset = Exclude<DateRangePreset, "custom">;

export const VALID_PRESETS: readonly FixedDateRangePreset[] = [
  "this_month",
  "last_30_days",
  "last_90_days",
  "current_fy",
];

export const DEFAULT_DATE_PRESET: FixedDateRangePreset = "last_30_days";

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export interface DateRangeSelection {
  preset: DateRangePreset;
  range: DateRange;
}

export interface SearchParamsLike {
  get(name: string): string | null;
  toString(): string;
}

export function isFixedPreset(value: string | null): value is FixedDateRangePreset {
  return (
    value !== null &&
    (VALID_PRESETS as readonly string[]).includes(value)
  );
}

function isValidCalendarIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(y, m - 1, d);
  return (
    parsed.getFullYear() === y &&
    parsed.getMonth() === m - 1 &&
    parsed.getDate() === d
  );
}

export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getDateRangeForPreset(
  preset: FixedDateRangePreset,
  today: Date = new Date()
): DateRange {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  if (preset === "this_month") {
    const start = new Date(end.getFullYear(), end.getMonth(), 1);
    return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
  }

  if (preset === "last_30_days") {
    const start = new Date(end);
    start.setDate(start.getDate() - 29);
    return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
  }

  if (preset === "last_90_days") {
    const start = new Date(end);
    start.setDate(start.getDate() - 89);
    return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
  }

  // Indian Financial Year: April 1 through March 31.
  const fyStartYear = end.getMonth() >= 3 ? end.getFullYear() : end.getFullYear() - 1;
  const start = new Date(fyStartYear, 3, 1);
  return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
}

export function validateDateRange(range: DateRange): string | null {
  if (!range.startDate || !range.endDate) {
    return "Please choose both a start date and an end date.";
  }
  if (!isValidCalendarIsoDate(range.startDate) || !isValidCalendarIsoDate(range.endDate)) {
    return "Please enter valid dates in YYYY-MM-DD format.";
  }
  if (range.startDate > range.endDate) {
    return "Start date cannot be after end date.";
  }
  return null;
}

/**
 * Parse dashboard date selection from URL query parameters.
 * - Presets use `?preset=this_month|last_30_days|last_90_days|current_fy`
 * - Custom ranges use `?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD`
 * - Invalid, incomplete, or reversed parameters fall back safely to Last 30 Days.
 */
export function parseDateRangeFromSearchParams(
  params: SearchParamsLike,
  today: Date = new Date()
): DateRangeSelection {
  const presetParam = params.get("preset")?.trim() ?? null;
  if (isFixedPreset(presetParam)) {
    return {
      preset: presetParam,
      range: getDateRangeForPreset(presetParam, today),
    };
  }

  const startDate = params.get("start_date")?.trim() ?? "";
  const endDate = params.get("end_date")?.trim() ?? "";
  if (startDate || endDate) {
    const candidate: DateRange = { startDate, endDate };
    if (validateDateRange(candidate) === null) {
      return { preset: "custom", range: candidate };
    }
  }

  return {
    preset: DEFAULT_DATE_PRESET,
    range: getDateRangeForPreset(DEFAULT_DATE_PRESET, today),
  };
}

/**
 * Build updated query string preserving unrelated parameters.
 * - Presets store `preset` and remove `start_date`/`end_date`.
 * - Custom ranges store `start_date`/`end_date` and remove `preset`.
 */
export function buildDateRangeSearchParams(
  current: SearchParamsLike,
  selection: DateRangeSelection
): string {
  const next = new URLSearchParams(current.toString());

  if (selection.preset === "custom") {
    next.delete("preset");
    next.set("start_date", selection.range.startDate);
    next.set("end_date", selection.range.endDate);
  } else {
    next.set("preset", selection.preset);
    next.delete("start_date");
    next.delete("end_date");
  }

  return next.toString();
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const datePart = iso.slice(0, 10);
  if (!isValidCalendarIsoDate(datePart)) return iso;
  const [y, m, d] = datePart.split("-").map(Number);
  const parsed = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}
