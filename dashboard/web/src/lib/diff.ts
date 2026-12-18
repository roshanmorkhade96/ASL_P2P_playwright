// Line diff (longest common subsequence) for comparing two versions of a plan or case. Inputs are small (a plan is a
// few hundred lines); past MAX lines each, it falls back to "everything removed, everything added".
export type DiffLine = { kind: 'same' | 'add' | 'del'; text: string };

const MAX = 3000;

export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.replace(/\r\n?/g, '\n').split('\n');
  const b = after.replace(/\r\n?/g, '\n').split('\n');
  if (a.length > MAX || b.length > MAX)
    return [...a.map((text) => ({ kind: 'del' as const, text })), ...b.map((text) => ({ kind: 'add' as const, text }))];
  const n = a.length;
  const m = b.length;
  // lcs[i][j] = LCS length of a[i..] and b[j..], in one flat array
  const lcs = new Uint32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[at(i, j)] = a[i] === b[j] ? lcs[at(i + 1, j + 1)] + 1 : Math.max(lcs[at(i + 1, j)], lcs[at(i, j + 1)]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (lcs[at(i + 1, j)] >= lcs[at(i, j + 1)]) out.push({ kind: 'del', text: a[i++] });
    else out.push({ kind: 'add', text: b[j++] });
  }
  while (i < n) out.push({ kind: 'del', text: a[i++] });
  while (j < m) out.push({ kind: 'add', text: b[j++] });
  return out;
}

export const diffCounts = (d: DiffLine[]) => ({
  added: d.filter((l) => l.kind === 'add').length,
  removed: d.filter((l) => l.kind === 'del').length,
});

export interface SplitCell {
  kind: DiffLine['kind'];
  text: string;
  no: number;
}
/** Pairs a unified diff into side-by-side rows: removed lines on the left, the added lines that replace them on the
 *  right, unchanged lines on both sides; each side keeps its own line numbers. */
export function sideBySide(lines: DiffLine[]): { left: SplitCell | null; right: SplitCell | null }[] {
  const rows: { left: SplitCell | null; right: SplitCell | null }[] = [];
  let a = 0;
  let b = 0;
  let k = 0;
  while (k < lines.length) {
    if (lines[k].kind === 'same') {
      a++;
      b++;
      rows.push({
        left: { kind: 'same', text: lines[k].text, no: a },
        right: { kind: 'same', text: lines[k].text, no: b },
      });
      k++;
      continue;
    }
    const dels: SplitCell[] = [];
    const adds: SplitCell[] = [];
    while (k < lines.length && lines[k].kind !== 'same') {
      if (lines[k].kind === 'del') dels.push({ kind: 'del', text: lines[k].text, no: ++a });
      else adds.push({ kind: 'add', text: lines[k].text, no: ++b });
      k++;
    }
    for (let i = 0; i < Math.max(dels.length, adds.length); i++)
      rows.push({ left: dels[i] ?? null, right: adds[i] ?? null });
  }
  return rows;
}
