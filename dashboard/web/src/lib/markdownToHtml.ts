// Minimal Markdown -> HTML converter for Copy-for-Jira. Covers exactly what test plans, cases and requirement
// snapshots need (headings, lists, tables, fenced code, inline bold/italic/code/links, paragraphs). The output is
// inline HTML without any external stylesheet so it can be pasted into Jira Cloud's rich-text editor and keep its
// shape. Nothing here runs third-party code or makes network calls.

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function applyInline(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (_m, label: string, href: string) => {
      const safeHref = href.replace(/"/g, '&quot;');
      return `<a href="${safeHref}">${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
}

function inline(text: string): string {
  // Split into code-span and non-code-span segments so other rules don't touch code content.
  const out: string[] = [];
  let i = 0;
  const re = /`([^`]+)`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > i) out.push(applyInline(esc(text.slice(i, m.index))));
    out.push(`<code>${esc(m[1])}</code>`);
    i = m.index + m[0].length;
  }
  if (i < text.length) out.push(applyInline(esc(text.slice(i))));
  return out.join('');
}

interface Block {
  kind: 'h' | 'p' | 'ul' | 'ol' | 'pre' | 'table' | 'hr';
  level?: number;
  lines?: string[];
  rows?: string[][];
  align?: ('left' | 'center' | 'right' | null)[];
}

function parseAlign(cell: string): 'left' | 'center' | 'right' | null {
  const t = cell.trim();
  if (!/^:?-+:?$/.test(t)) return null;
  const l = t.startsWith(':');
  const r = t.endsWith(':');
  return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
}

function splitRow(line: string): string[] {
  const cells = line
    .replace(/^\s*\|/, '')
    .replace(/\|\s*$/, '')
    .split('|');
  return cells.map((c) => c.trim());
}

export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith('```')) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      if (i < lines.length) i++;
      blocks.push({ kind: 'pre', lines: buf });
      continue;
    }
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      blocks.push({ kind: 'hr' });
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      blocks.push({ kind: 'h', level: h[1].length, lines: [h[2]] });
      i++;
      continue;
    }
    // Table: header line, separator with dashes, then rows.
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1])) {
      const header = splitRow(line);
      const align = splitRow(lines[i + 1]).map(parseAlign);
      const rows: string[][] = [header];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push({ kind: 'table', rows, align });
      continue;
    }
    const ulItem = /^\s*[-*+]\s+(.*)$/.exec(line);
    const olItem = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (ulItem || olItem) {
      const kind: 'ul' | 'ol' = ulItem ? 'ul' : 'ol';
      const items: string[] = [];
      while (i < lines.length) {
        const m = kind === 'ul' ? /^\s*[-*+]\s+(.*)$/.exec(lines[i]) : /^\s*\d+\.\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        let item = m[1];
        i++;
        // Continuation lines (indented, not a new list item, not blank).
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*(?:[-*+]|\d+\.)\s/.test(lines[i])) {
          item += ' ' + lines[i].trim();
          i++;
        }
        items.push(item);
      }
      blocks.push({ kind, lines: items });
      continue;
    }
    const paragraph: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !lines[i].startsWith('```') &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]))
    ) {
      paragraph.push(lines[i]);
      i++;
    }
    blocks.push({ kind: 'p', lines: paragraph });
  }
  return blocks
    .map((b) => {
      if (b.kind === 'hr') return '<hr />';
      if (b.kind === 'h') return `<h${b.level}>${inline(b.lines![0])}</h${b.level}>`;
      if (b.kind === 'p') return `<p>${inline(b.lines!.join(' '))}</p>`;
      if (b.kind === 'pre') return `<pre><code>${esc(b.lines!.join('\n'))}</code></pre>`;
      if (b.kind === 'ul' || b.kind === 'ol')
        return `<${b.kind}>${b.lines!.map((l) => `<li>${inline(l)}</li>`).join('')}</${b.kind}>`;
      if (b.kind === 'table') {
        const [header, ...body] = b.rows!;
        const al = b.align ?? [];
        const cell = (c: string, tag: 'th' | 'td', idx: number) => {
          const a = al[idx];
          return a ? `<${tag} style="text-align:${a}">${inline(c)}</${tag}>` : `<${tag}>${inline(c)}</${tag}>`;
        };
        const head = `<thead><tr>${header.map((c, j) => cell(c, 'th', j)).join('')}</tr></thead>`;
        const rows = body.map((r) => `<tr>${r.map((c, j) => cell(c, 'td', j)).join('')}</tr>`).join('');
        return `<table border="1" cellspacing="0" cellpadding="6">${head}<tbody>${rows}</tbody></table>`;
      }
      return '';
    })
    .join('\n');
}
