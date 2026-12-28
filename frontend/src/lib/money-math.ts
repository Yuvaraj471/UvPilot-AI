/**
 * Exact BigInt decimal arithmetic matching FastAPI/Python Decimal
 * `quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)`.
 *
 * Avoids IEEE-754 floating-point drift for all invoice, payment, and balance calculations.
 */

const ZERO = BigInt(0);
const TWO = BigInt(2);
const TEN = BigInt(10);

function pow10(exp: number): bigint {
  let result = BigInt(1);
  for (let i = 0; i < exp; i += 1) {
    result *= TEN;
  }
  return result;
}

export function isValidDecimalInput(
  raw: string,
  maxDecimals: number
): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const re = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`);
  return re.test(trimmed);
}

/**
 * Parse a non-negative decimal string/number into an exact scaled BigInt.
 * Returns null if invalid or exceeds allowed decimal places / 12 total digits.
 */
export function parseScaledDecimal(
  raw: string | number | null | undefined,
  scale: number,
  options: { maxDigits?: number } = {}
): bigint | null {
  if (raw === null || raw === undefined) return null;
  const str = typeof raw === "number" ? String(raw) : raw.trim();
  if (!str) return null;

  const re = new RegExp(`^(\\d+)(?:\\.(\\d{1,${scale}}))?$`);
  const match = re.exec(str);
  if (!match) return null;

  const intPart = match[1].replace(/^0+(?=\d)/, "");
  const fracRaw = match[2] ?? "";
  const totalDigits = intPart.length + fracRaw.length;
  if (options.maxDigits !== undefined && totalDigits > options.maxDigits) {
    return null;
  }

  const fracPadded = fracRaw.padEnd(scale, "0");
  return BigInt(`${intPart}${fracPadded}`);
}

/**
 * Round a non-negative scaled BigInt from `fromScale` to `toScale` (e.g. 5 -> 2)
 * using Python's ROUND_HALF_UP rule.
 */
export function roundHalfUp(
  value: bigint,
  fromScale: number,
  toScale: number
): bigint {
  if (fromScale <= toScale) {
    return value * pow10(toScale - fromScale);
  }
  const divisor = pow10(fromScale - toScale);
  const abs = value < ZERO ? -value : value;
  const quotient = abs / divisor;
  const remainder = abs % divisor;
  const rounded = remainder * TWO >= divisor ? quotient + BigInt(1) : quotient;
  return value < ZERO ? -rounded : rounded;
}

/**
 * Format a scaled BigInt (default scale = 2 cents/paise) into a fixed decimal string (e.g. "1250.50").
 */
export function formatScaledDecimal(value: bigint, scale = 2): string {
  const negative = value < ZERO;
  const abs = negative ? -value : value;
  const divisor = pow10(scale);
  const intPart = abs / divisor;
  const fracPart = abs % divisor;
  const prefix = negative ? "-" : "";
  if (scale === 0) return `${prefix}${intPart.toString()}`;
  return `${prefix}${intPart.toString()}.${fracPart.toString().padStart(scale, "0")}`;
}

/** Parse a money string ("1250.50" or "1250") into exact cents/paise (scale 2). */
export function parseCents(raw: string | number | null | undefined): bigint | null {
  return parseScaledDecimal(raw, 2, { maxDigits: 12 });
}

/** Calculate exact `line_total = round_half_up(quantity * unit_price)` to 2 decimals. */
export function calcLineTotalCents(
  quantityRaw: string,
  unitPriceRaw: string
): bigint | null {
  const qty = parseScaledDecimal(quantityRaw, 3, { maxDigits: 12 });
  const price = parseScaledDecimal(unitPriceRaw, 2, { maxDigits: 12 });
  if (qty === null || price === null) return null;
  const productScale5 = qty * price;
  return roundHalfUp(productScale5, 5, 2);
}

/** Exact string representation of `line_total` (or "0.00" when inputs incomplete). */
export function calcLineTotal(quantityRaw: string, unitPriceRaw: string): string {
  const cents = calcLineTotalCents(quantityRaw, unitPriceRaw);
  return formatScaledDecimal(cents ?? ZERO, 2);
}

/** Exact subtotal in cents from line items. */
export function calcSubtotalCents(
  items: ReadonlyArray<{ quantity: string; unit_price: string }>
): bigint {
  let sum = ZERO;
  for (const item of items) {
    const line = calcLineTotalCents(item.quantity, item.unit_price);
    if (line !== null) sum += line;
  }
  return sum;
}

/** Exact invoice total (`subtotal + tax`) as decimal string. */
export function calcInvoiceTotals(
  items: ReadonlyArray<{ quantity: string; unit_price: string }>,
  taxRaw: string
): { subtotal: string; tax: string; total: string } {
  const subtotalCents = calcSubtotalCents(items);
  const taxCents = parseCents(taxRaw) ?? ZERO;
  return {
    subtotal: formatScaledDecimal(subtotalCents, 2),
    tax: formatScaledDecimal(taxCents, 2),
    total: formatScaledDecimal(subtotalCents + taxCents, 2),
  };
}

/** Exact `total_amount - amount_paid` formatted to 2 decimal places. */
export function calcOutstandingBalance(
  totalRaw: string | number,
  paidRaw: string | number
): string {
  const total = parseCents(totalRaw) ?? ZERO;
  const paid = parseCents(paidRaw) ?? ZERO;
  const diff = total - paid;
  return formatScaledDecimal(diff < ZERO ? ZERO : diff, 2);
}

/**
 * Exact comparison between two non-negative decimal strings (up to 2 decimals).
 * Returns -1 if a < b, 0 if equal, 1 if a > b, or null if either is invalid.
 */
export function compareMoney(
  aRaw: string | number,
  bRaw: string | number
): -1 | 0 | 1 | null {
  const a = parseCents(aRaw);
  const b = parseCents(bRaw);
  if (a === null || b === null) return null;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Normalize valid money input to exact 2-decimal string (e.g. "1250" -> "1250.00"). */
export function normalizeMoneyString(raw: string): string | null {
  const cents = parseCents(raw);
  return cents === null ? null : formatScaledDecimal(cents, 2);
}

/** Normalize valid quantity input (up to 3 decimals) preserving trimmed precision. */
export function normalizeQuantityString(raw: string): string | null {
  const qty = parseScaledDecimal(raw, 3, { maxDigits: 12 });
  if (qty === null || qty <= ZERO) return null;
  return formatScaledDecimal(qty, 3);
}

/**
 * Determine whether an invoice is past due (DERIVED visual indicator only — NOT a stored DB status).
 */
export function isInvoiceOverdue(
  dueDateIso: string,
  status: string,
  todayIso?: string
): boolean {
  if (status !== "sent" && status !== "partially_paid") return false;
  const now = new Date();
  const fallbackToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const today = todayIso ?? fallbackToday;
  return Boolean(dueDateIso) && dueDateIso.slice(0, 10) < today;
}

/** Check whether a currency code looks like a valid 3-letter code. */
export function isValidCurrencyCode(code: string): boolean {
  return /^[A-Za-z]{3}$/.test(code.trim());
}

/** Strip trailing zero decimals for clean quantity display (e.g. "2.000" -> "2", "1.500" -> "1.5"). */
export function formatQuantityDisplay(raw: string | number): string {
  const str = String(raw).trim();
  if (!str.includes(".")) return str;
  return str.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}
