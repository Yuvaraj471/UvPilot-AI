import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const indianNumberFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

const indianDecimalFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 1,
});

/**
 * Format an amount strictly in INR using Indian numbering (e.g. ₹1,25,000).
 * Never converts between currencies.
 */
export function formatINR(amount: number): string {
  return inrFormatter.format(amount);
}

/**
 * Compact Indian currency format for chart axes and tight summaries
 * (e.g. ₹45k, ₹1.2 lakh, ₹12 lakh, ₹1.5 cr).
 */
export function formatINRCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";

  if (abs >= 1_00_00_000) {
    return `${sign}₹${indianDecimalFormatter.format(abs / 1_00_00_000)} cr`;
  }
  if (abs >= 1_00_000) {
    const lakhs = abs / 1_00_000;
    const formatted =
      Number.isInteger(lakhs) || lakhs >= 10
        ? indianNumberFormatter.format(Math.round(lakhs * 10) / 10)
        : indianDecimalFormatter.format(lakhs);
    return `${sign}₹${formatted} lakh`;
  }
  if (abs >= 1_000) {
    return `${sign}₹${indianNumberFormatter.format(Math.round(abs / 1_000))}k`;
  }

  return `${sign}${inrFormatter.format(abs)}`;
}

/**
 * Format plain counts using Indian grouping rules (e.g. 1,25,000).
 */
export function formatIndianNumber(value: number): string {
  return indianNumberFormatter.format(value);
}
