// Shared parser for the plain-English test-case catalog in test-cases/**.md.
// Used by scripts/check-cases.mjs and .claude/hooks/require-approved-cases.mjs.
import fs from 'node:fs';
import path from 'node:path';

/** Statuses a spec is allowed to reference. */
export const AUTOMATABLE = new Set(['Approved', 'Automated']);
export const STATUSES = new Set(['Draft', 'Approved', 'Automated', 'Needs-update', 'Deprecated']);

/** A case ID: upper-case prefix, dash, two or more digits (AUTH-01, WS-13, REQN-104). */
export const ID_PATTERN = /\b([A-Z][A-Z0-9]{1,9}-\d{2,})\b/g;

const HEADING = /^###\s+([A-Z][A-Z0-9]{1,9}-\d{2,})\s+[—–-]\s+(.+?)\s*$/;
const FIELD = /^\s*-\s*\*\*([A-Za-z ]+):\*\*\s*(.*?)\s*$/;

/**
 * Parse one markdown file's text into cases.
 * @returns {{id:string,title:string,status:string|null,priority:string|null,requirement:string|null,automatedIn:string|null,line:number}[]}
 */
export function parseCases(text) {
  const cases = [];
  let current = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const heading = raw.match(HEADING);
    if (heading) {
      current = {
        id: heading[1],
        title: heading[2],
        status: null,
        priority: null,
        requirement: null,
        automatedIn: null,
        line: i + 1,
      };
      cases.push(current);
      return;
    }
    if (/^#{1,3}\s/.test(raw)) {
      current = null; // a different heading ends the case's field block
      return;
    }
    const field = current && raw.match(FIELD);
    if (!field) return;
    const [, key, value] = field;
    const empty = value === '—' || value === '-' || value === '';
    if (key === 'Status') current.status = value;
    if (key === 'Priority') current.priority = empty ? null : value;
    if (key === 'Requirement') current.requirement = empty ? null : value;
    if (key === 'Automated in') current.automatedIn = empty ? null : value;
  });
  return cases;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith('.md') && entry.name !== 'README.md' ? [full] : [];
  });
}

/**
 * Load every case under <root>/test-cases.
 * `overrides` maps an absolute file path to text to use instead of the file on disk
 * (the hook uses it to judge a file as it will be after the edit).
 */
export function loadCatalog(root, overrides = new Map()) {
  const byId = new Map();
  const problems = [];
  const files = new Set(walk(path.join(root, 'test-cases')).map((f) => path.resolve(f)));
  for (const file of overrides.keys()) files.add(path.resolve(file));

  for (const file of files) {
    const text = overrides.has(file) ? overrides.get(file) : fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file).split(path.sep).join('/');
    for (const c of parseCases(text)) {
      const entry = { ...c, file: rel };
      if (!c.status) problems.push(`${rel}:${c.line} ${c.id} has no "Status" line`);
      else if (!STATUSES.has(c.status)) problems.push(`${rel}:${c.line} ${c.id} has unknown status "${c.status}"`);
      if (byId.has(c.id)) problems.push(`${rel}:${c.line} ${c.id} is also defined in ${byId.get(c.id).file}`);
      else byId.set(c.id, entry);
    }
  }
  return { byId, problems };
}

/** Every case ID mentioned anywhere in a source file. */
export function idsIn(source) {
  return [...new Set([...source.matchAll(ID_PATTERN)].map((m) => m[1]))];
}

/** Leading case ID of a test title, or null. */
export function idOfTitle(title) {
  const m = title.match(/^([A-Z][A-Z0-9]{1,9}-\d{2,})\b/);
  return m ? m[1] : null;
}
