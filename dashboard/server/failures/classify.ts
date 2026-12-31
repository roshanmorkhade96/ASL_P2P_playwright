// Failure classification by explicit rules over the recorded error text. Each rule names the evidence it matched, so
// the dashboard can show why a failure got its category. Nothing here decides that the app is broken: "product" is
// never chosen by a rule, because an error message alone cannot tell a product defect from a wrong expectation.
import type { FailureCategory } from '../../shared/types.ts';

interface Rule {
  category: FailureCategory;
  test: RegExp;
  /** Explanation shown to the person; `$1` is replaced by the matched text. */
  because: string;
}

/** Ordered: the first match wins. Locator problems are checked before plain timeouts (they usually time out too). */
export const RULES: Rule[] = [
  {
    category: 'network',
    test: /\b(net::ERR_[A-Z_]+|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|getaddrinfo [A-Z_]+|socket hang up)\b/,
    because: '"$1" in the error: the browser or test could not reach the server',
  },
  {
    category: 'environment',
    test: /(Executable doesn't exist|browserType\.launch|Failed to launch|ENOSPC|EACCES|Host system is missing dependencies|Missing environment variable)/,
    because: '"$1" in the error: the machine or configuration the test ran on, not the test steps',
  },
  {
    category: 'locator',
    test: /(strict mode violation|element\(s\) not found|resolved to 0 elements|element is not attached|element is not (?:visible|enabled|editable|stable)|waiting for (?:locator|getBy[A-Za-z]+)\()/,
    because: '"$1" in the error: the element the test looks for was not found, or not in a usable state',
  },
  {
    category: 'timeout',
    test: /((?:Test )?[Tt]imeout (?:of )?\d+ms exceeded)/,
    because: '"$1" in the error: a step or the test ran out of time without a more specific error',
  },
  {
    category: 'automation',
    test: /\b(TypeError|ReferenceError|SyntaxError|RangeError|is not a function|Cannot read properties of (?:undefined|null))\b/,
    because: '"$1" in the error: a code error in the test or page object, before any check on the app',
  },
  {
    // This repo's helpers say so when the shared demo data lacks what a test needs (src/pages, src/utils).
    category: 'test-data',
    test: /(No record link found|No money amount|[Nn]o (?:matching|suitable|available) (?:record|requisition|purchase order|invoice|supplier)s?\b|duplicate key)/,
    because:
      '"$1" in the error: the data the test relied on was missing or not in the expected state (shared demo data)',
  },
  {
    category: 'assertion',
    test: /(expect\((?:received|locator|page)\)\.[A-Za-z]+|toBe[A-Za-z]*\(|toHave[A-Za-z]*\(|toEqual\(|toContain\()/,
    because: '"$1" in the error: a check in the test did not get the expected value',
  },
];

export const UNKNOWN_RULE = 'No rule matched the error text';

export const RULE_SUMMARY: { category: FailureCategory; rule: string }[] = [
  ...RULES.map((r) => ({ category: r.category, rule: r.because.replace('"$1"', 'Matched text') })),
  { category: 'unknown', rule: UNKNOWN_RULE },
  {
    category: 'product',
    rule: 'Never assigned automatically: a product defect needs a person (or a linked Jira defect) to say so',
  },
];

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const CODE_FRAME = /^\s*>?\s*\d*\s*\|/;

export function classify(message: string | null, stack: string | null): { category: FailureCategory; rule: string } {
  // Code-frame lines ("> 48 |   expect(...)") quote the test's source, not what happened: leave them out.
  const text = `${message ?? ''}\n${stack ?? ''}`
    .replace(ANSI, '')
    .split('\n')
    .filter((l) => !CODE_FRAME.test(l))
    .join('\n');
  for (const r of RULES) {
    const m = r.test.exec(text);
    if (m) return { category: r.category, rule: r.because.replace('$1', (m[1] ?? m[0]).slice(0, 80)) };
  }
  return { category: 'unknown', rule: UNKNOWN_RULE };
}

/** Variable parts removed, so the same failure in another run, record or environment gives the same text. */
export function normalise(line: string): string {
  // Origins are kept as written (a host name may contain digits); path and query are dropped.
  const origins: string[] = [];
  return (
    line
      .replace(ANSI, '')
      .replace(/\bhttps?:\/\/[^/\s"'<>]+[^\s"'<>]*/g, (url) => {
        origins.push(/^https?:\/\/[^/\s"'<>]+/.exec(url)![0]);
        return `\u0000${origins.length - 1}\u0000`;
      })
      .replace(/\b(PR|PO|INV|REQ)-\d{4}-\d+\b/g, '$1-<n>') // the app's record numbers
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
      .replace(/\b[0-9a-f]{12,}\b/gi, '<hex>')
      .replace(/[€$£]\s?[\d,]+(?:\.\d+)?/g, '<money>')
      .replace(/\d+(?:[.,]\d+)*/g, '<n>')
      .replace(/\s+/g, ' ')
      // eslint-disable-next-line no-control-regex
      .replace(/\u0000<n>\u0000/g, () => origins.shift() ?? '<url>')
      .trim()
      .slice(0, 300)
  );
}

/** The first frame in the repository's own tests or page objects, repo-relative, without line numbers. */
export function failingFile(stack: string | null): string | null {
  if (!stack) return null;
  for (const m of stack.matchAll(/(?:^|[\s(])(?:[A-Za-z]:)?[^\s():]*?[\\/]((?:tests|src)[\\/][^\s():]+?\.ts):\d+/g))
    if (!/node_modules/.test(m[0])) return m[1].replace(/\\/g, '/');
  return null;
}

const firstLine = (s: string | null) =>
  (s ?? '')
    .replace(ANSI, '')
    .split('\n')
    .find((l) => l.trim())
    ?.trim() ?? '';

/**
 * Same fingerprint = same failure. The normalised first error line, the locator (when the error names one) and, except
 * for network and environment failures (one cause for every test), the file where it failed.
 */
export function fingerprint(category: FailureCategory, message: string | null, stack: string | null): string {
  const text = `${message ?? ''}\n${stack ?? ''}`.replace(ANSI, '');
  const parts = [category, normalise(firstLine(message) || firstLine(stack))];
  const locator = /^\s*Locator:\s*(.+)$/m.exec(text)?.[1];
  if (locator) parts.push(`locator ${normalise(locator)}`);
  if (category !== 'network' && category !== 'environment') {
    const file = failingFile(stack);
    if (file) parts.push(`at ${file}`);
  }
  return parts.join(' | ');
}

/** Lines quoted from the error that show what happened (no interpretation). */
export function evidenceOf(stack: string | null): string[] {
  if (!stack) return [];
  const text = stack.replace(ANSI, '');
  const out: string[] = [];
  const source = /^>\s*\d+\s*\|\s*(.+)$/m.exec(text)?.[1];
  if (source) out.push(`Failing line: ${source.trim()}`);
  for (const key of ['Locator', 'Expected', 'Received', 'Call log'])
    for (const m of text.matchAll(new RegExp(`^[ \\t]*(${key}[^:\\n]*):[ \\t]*(.*)$`, 'gm'))) {
      const value = m[2].trim();
      if (key === 'Call log') {
        const next = text
          .slice((m.index ?? 0) + m[0].length)
          .split('\n')
          .find((l) => l.trim().startsWith('-'));
        if (next) out.push(`Call log: ${next.trim().replace(/^-\s*/, '')}`);
      } else if (value) out.push(`${m[1]}: ${value}`);
      if (out.length >= 6) return out.map((l) => l.slice(0, 240));
    }
  return [...new Set(out)].map((l) => l.slice(0, 240));
}
