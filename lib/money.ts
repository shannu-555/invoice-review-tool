const CURRENCY_SYMBOLS: Record<string, string> = {
  GBP: "£",
  USD: "$",
  EUR: "€",
};

/**
 * Converts a finite decimal number to integer pence without floating-point money arithmetic.
 * Uses fixed-decimal string parsing with half-up rounding to the nearest penny.
 */
export function toPence(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }

  const isNegative = value < 0;
  const fixed = Math.abs(value).toFixed(6);
  const [wholePart, fracPart = "000000"] = fixed.split(".");

  const pounds = Number.parseInt(wholePart, 10);
  const penceDigits = Number.parseInt(fracPart.slice(0, 2), 10);
  const thirdDigit = Number.parseInt(fracPart.slice(2, 3), 10);

  let totalPence = pounds * 100 + penceDigits + (thirdDigit >= 5 ? 1 : 0);
  if (isNegative && totalPence !== 0) {
    totalPence = -totalPence;
  }
  return totalPence;
}

/**
 * Multiplies a decimal quantity by an integer pence unit price using BigInt
 * so floating-point precision loss (e.g. 0.1 + 0.2) never occurs.
 */
export function multiplyQuantityByPence(
  quantity: number,
  unitPricePence: number,
): number | null {
  if (!Number.isFinite(quantity) || !Number.isInteger(unitPricePence)) {
    return null;
  }

  const SCALE = 1_000_000n;
  const isNegative = (quantity < 0) !== (unitPricePence < 0);

  const absQtyFixed = Math.abs(quantity).toFixed(6);
  const [qWhole, qFrac = "000000"] = absQtyFixed.split(".");
  const qtyScaled = BigInt(qWhole) * SCALE + BigInt(qFrac.slice(0, 6));
  const absUnitPence = BigInt(Math.abs(unitPricePence));

  const absProduct = qtyScaled * absUnitPence;
  const rounded = Number((absProduct + SCALE / 2n) / SCALE);

  return isNegative && rounded !== 0 ? -rounded : rounded;
}

/**
 * Formats integer pence into a plain-English currency amount without float math.
 */
export function formatMoney(pence: number, currency: string | null | undefined): string {
  const code = (currency ?? "GBP").trim().toUpperCase();
  const symbol = CURRENCY_SYMBOLS[code];
  const prefix = symbol ?? (code ? `${code} ` : "£");

  const isNegative = pence < 0;
  const abs = Math.abs(Math.trunc(pence));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;

  const wholeWithCommas = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fracStr = frac.toString().padStart(2, "0");

  return `${isNegative ? "-" : ""}${prefix}${wholeWithCommas}.${fracStr}`;
}
