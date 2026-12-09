/**
 * Amount of the first money value in a label (€, $ or £, thousands separators allowed), as a number so values
 * compare numerically. "€29,700.00" -> 29700, "Value: $15.99" -> 15.99, anything without an amount -> NaN.
 */
export function parseMoney(text: string | null | undefined): number {
  const match = text?.match(/[€$£]\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/);
  return match ? Number(match[1].replace(/,/g, '')) : NaN;
}

/** Like `parseMoney`, but throws when the label has no amount (for labels that must have one). */
export function requireMoney(text: string | null | undefined): number {
  const amount = parseMoney(text);
  if (Number.isNaN(amount)) throw new Error(`No money amount in "${text}"`);
  return amount;
}
