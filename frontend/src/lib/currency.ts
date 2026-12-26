import type { DecimalLike } from "@/types/dashboard";

const indianIntegerFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

const indianDecimalFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 1,
});

/**
 * Safely parse a Pydantic Decimal (string or number) into a finite JS number.
 */
export function parseDecimalAmount(value: DecimalLike | null | undefined): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function getLocaleForCurrency(currency: string): string {
  return currency.toUpperCase() === "INR" ? "en-IN" : "en-US";
}

/**
 * Format a monetary value in its exact ISO currency without ever converting currencies.
 * Uses Indian numbering (en-IN) when currency is INR (e.g. ₹1,25,000).
 */
export function formatMoney(
  value: DecimalLike | null | undefined,
  currency: string
): string {
  const code = currency.trim().toUpperCase() || "INR";
  const amount = parseDecimalAmount(value);
  const locale = getLocaleForCurrency(code);

  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toLocaleString(locale, { maximumFractionDigits: 2 })}`;
  }
}

/**
 * Compact monetary format for chart axes and tight summary labels.
 * Uses Indian lakh/cr notation strictly for INR; standard compact notation otherwise.
 */
export function formatMoneyCompact(
  value: DecimalLike | null | undefined,
  currency: string
): string {
  const code = currency.trim().toUpperCase() || "INR";
  const amount = parseDecimalAmount(value);
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";

  if (code === "INR") {
    if (abs >= 1_00_00_000) {
      return `${sign}₹${indianDecimalFormatter.format(abs / 1_00_00_000)} cr`;
    }
    if (abs >= 1_00_000) {
      const lakhs = abs / 1_00_000;
      const formatted =
        Number.isInteger(lakhs) || lakhs >= 10
          ? indianIntegerFormatter.format(Math.round(lakhs * 10) / 10)
          : indianDecimalFormatter.format(lakhs);
      return `${sign}₹${formatted} lakh`;
    }
    if (abs >= 1_000) {
      return `${sign}₹${indianIntegerFormatter.format(Math.round(abs / 1_000))}k`;
    }
    return formatMoney(amount, "INR");
  }

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(0)}`;
  }
}

/**
 * Choose a sensible default currency from backend metrics without assuming INR.
 */
export function pickDefaultCurrency(currencies: string[]): string | null {
  if (currencies.length === 0) return null;
  const upper = currencies.map((c) => c.toUpperCase());
  if (upper.includes("INR")) return "INR";
  return upper[0];
}
