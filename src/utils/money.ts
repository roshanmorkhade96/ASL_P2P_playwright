/**
 * Amount of the first money value in a label (€, $ or £, thousands separators allowed), as a number so values
 * compare numerically. "€29,700.00" -> 29700, "Value: $15.99" -> 15.99, anything without an amount -> NaN.
 */
export function parseMoney(text: string | null | undefined): number {
  const match = text?.match(/[€$£]\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/);
  return match ? Number(match[1].replace(/,/g, '')) : NaN;
}

/**
 * Amount of an abbreviated figure such as the budget panel's "€974.3k" (-> 974300) or "€1.8m" (-> 1800000).
 * Rounded to whole units; anything without an amount -> NaN.
 */
export function parseThousands(text: string | null | undefined): number {
  // An over-spent budget is negative, with the minus before or after the currency sign: "-€364.6k", "€-254.3k".
  const match = text?.match(/([-−]?)\s*[€$£]\s*([-−]?)\s*(\d[\d,]*(?:\.\d+)?)\s*([km])?/i);
  if (!match) return NaN;
  const factors: Record<string, number> = { k: 1_000, m: 1_000_000 };
  const factor = factors[(match[4] ?? '').toLowerCase()] ?? 1;
  const sign = match[1] || match[2] ? -1 : 1;
  return sign * Math.round(Number(match[3].replace(/,/g, '')) * factor);
}

/** Like `parseMoney`, but throws when the label has no amount (for labels that must have one). */
export function requireMoney(text: string | null | undefined): number {
  const amount = parseMoney(text);
  if (Number.isNaN(amount)) throw new Error(`No money amount in "${text}"`);
  return amount;
}
