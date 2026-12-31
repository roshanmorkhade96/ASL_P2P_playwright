// The repository files a requirement's lifecycle reads and writes. The files are the source of truth; the dashboard
// writes only these fields, and only after a person's decision:
//   requirements/<REQ-ID>.md   the reviewed requirement text (written when the Test Lead approves the analysis)
//   test-plans/<REQ-ID>.md     written by /plan-requirement; the dashboard sets Status / Approved and appends to
//                              "## Review history"
//   test-cases/**              written by /write-cases; the dashboard sets one case's Status / Approved lines
// Writes go to a temporary file first and are renamed into place, keep the file's line endings, and stay inside the
// repository.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../http.ts';

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export const snapshotRel = (reqId: string) => `requirements/${reqId}.md`;
export const planRel = (reqId: string) => `test-plans/${reqId}.md`;

/** Absolute path of a repo-relative file, refusing anything outside the allowed folders. */
export function repoFile(root: string, rel: string): string {
  const norm = path.posix.normalize(rel.replace(/\\/g, '/'));
  if (!/^(requirements|test-plans|test-cases)\/[\w./ -]+\.md$/.test(norm) || norm.split('/').includes('..'))
    throw new HttpError(400, `not a lifecycle file: ${rel}`);
  const full = path.resolve(root, norm);
  if (!full.startsWith(path.resolve(root) + path.sep)) throw new HttpError(400, 'path outside the repository');
  return full;
}

export function readIfExists(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export function writeAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');
const linesOf = (text: string) => text.split(/\r?\n/);

const FIELD_LINE = (name: string) => new RegExp(`^(\\s*-\\s*\\*\\*${name}:\\*\\*\\s*)(.*?)\\s*$`);
const STATUS = FIELD_LINE('Status');
const APPROVED = FIELD_LINE('Approved');
/** Filled in by the generator when the case gets its test; not part of what approval locks. */
const AUTOMATED_IN = FIELD_LINE('Automated in');

/** "Name, 2026-12-18" — commas are taken out of the name so the field stays parseable. */
export const approvedField = (name: string, at: Date) =>
  `${name.replace(/,/g, ' ').trim()}, ${at.toISOString().slice(0, 10)}`;

// --- requirement snapshot ---------------------------------------------------------------------------------------------
export function snapshotText(r: {
  reqId: string;
  title: string;
  version: number;
  sha: string;
  docName: string;
  sourceKind: string;
  feature: string | null;
  jiraKey: string | null;
  /** Optional so older callers keep working; absent or null = "—" (runs use .env's BASE_URL). */
  appUrl?: string | null;
  approver: string;
  at: Date;
  text: string;
  clarifications: string | null;
}): string {
  return [
    `# ${r.reqId} — ${r.title}`,
    '',
    `- **Requirement ID:** ${r.reqId}`,
    `- **Version:** ${r.version} (sha256 ${r.sha.slice(0, 12)})`,
    `- **Source:** ${r.docName} (${r.sourceKind})`,
    `- **Feature:** ${r.feature ?? '—'}`,
    `- **Jira:** ${r.jiraKey ?? '—'}`,
    `- **Application URL:** ${r.appUrl ?? '— (BASE_URL from .env)'}`,
    `- **Analysis approved:** ${approvedField(r.approver, r.at)}`,
    '',
    '<!-- Written by the QA Command Center when the Test Lead approved the analysis. This is exactly the text that',
    '     was reviewed: change the requirement in Requirement Studio (a new version), not here. -->',
    '',
    '## Requirement text',
    '',
    r.text.trim(),
    '',
    '## Clarifications from the Test Lead',
    '',
    r.clarifications?.trim() || 'None.',
    '',
  ].join('\n');
}

// --- test plan ---------------------------------------------------------------------------------------------------------
/** The sections /plan-requirement is asked to write, in order. Shown as the planner's real output checklist. */
export const PLAN_SECTIONS = [
  'Functional requirements',
  'Non-functional requirements',
  'Business rules',
  'Acceptance criteria',
  'User roles',
  'Dependencies',
  'Missing information',
  'Ambiguities',
  'Critical business flows',
  'Features and components',
  'Scenarios',
  'Test data',
  'Test strategy',
] as const;

const REVIEW_HISTORY = /^##\s+Review history\s*$/i;

export interface ParsedPlan {
  status: string | null;
  approved: string | null;
  requirementLine: string | null;
  /** Section name → has content. */
  sections: { name: string; present: boolean; items: number }[];
  scenarios: number;
  reviewHistory: string[];
  hash: string;
}

/** The plan without Status / Approved lines and without the review history: what approval locks. */
export function planContent(text: string): string {
  const out: string[] = [];
  for (const line of linesOf(text)) {
    if (REVIEW_HISTORY.test(line)) break;
    if (STATUS.test(line) || APPROVED.test(line)) continue;
    out.push(line.replace(/\s+$/, ''));
  }
  return out.join('\n').trim();
}

export function parsePlan(text: string): ParsedPlan {
  const lines = linesOf(text);
  const field = (re: RegExp) => {
    for (const l of lines) {
      if (/^##\s/.test(l)) break;
      const m = l.match(re);
      if (m) return m[2];
    }
    return null;
  };
  const bodies = new Map<string, string[]>();
  let current: string | null = null;
  const history: string[] = [];
  let inHistory = false;
  for (const l of lines) {
    if (REVIEW_HISTORY.test(l)) {
      inHistory = true;
      current = null;
      continue;
    }
    if (inHistory) {
      if (/^\s*-\s+/.test(l)) history.push(l.replace(/^\s*-\s+/, '').trim());
      continue;
    }
    const h = l.match(/^#{2,3}\s+(.+?)\s*$/);
    if (h) {
      current = h[1].toLowerCase();
      bodies.set(current, []);
      continue;
    }
    if (current && l.trim() && !/^<!--.*-->$/.test(l.trim())) bodies.get(current)!.push(l);
  }
  const sections = PLAN_SECTIONS.map((name) => {
    const body = bodies.get(name.toLowerCase()) ?? null;
    return {
      name,
      present: !!body && body.length > 0,
      items: body ? body.filter((l) => /^\s*([-*]|\d+\.|\|)\s/.test(l) && !/^\s*\|\s*-/.test(l)).length : 0,
    };
  });
  const scenarioRows = (bodies.get('scenarios') ?? []).filter(
    (l) => /^\s*\|/.test(l) && !/^\s*\|\s*:?-/.test(l),
  ).length;
  return {
    status: field(STATUS),
    approved: field(APPROVED),
    requirementLine: field(FIELD_LINE('Requirement')),
    sections,
    scenarios: Math.max(0, scenarioRows - 1), // minus the header row
    reviewHistory: history,
    hash: sha256(planContent(text)),
  };
}

/** Set Status (and Approved) in the plan's header; refuses a plan without a Status line. */
export function setPlanFields(text: string, status: string, approved: string | null): string {
  const eol = eolOf(text);
  const lines = linesOf(text);
  const headerEnd = lines.findIndex((l) => /^##\s/.test(l));
  const end = headerEnd < 0 ? lines.length : headerEnd;
  const si = lines.slice(0, end).findIndex((l) => STATUS.test(l));
  if (si < 0)
    throw new HttpError(422, 'the plan has no "- **Status:**" line in its header; ask /plan-requirement to fix it');
  lines[si] = lines[si].replace(STATUS, `$1${status}`);
  if (approved !== null) {
    const ai = lines.slice(0, end).findIndex((l) => APPROVED.test(l));
    if (ai >= 0) lines[ai] = lines[ai].replace(APPROVED, `$1${approved}`);
    else lines.splice(si + 1, 0, `- **Approved:** ${approved}`);
  }
  return lines.join(eol);
}

/** Append one line to "## Review history" (created at the end of the file if missing). */
export function appendReview(text: string, entry: string): string {
  const eol = eolOf(text);
  const clean = entry.replace(/\s+/g, ' ').trim();
  const lines = linesOf(text.replace(/(\r?\n)+$/, ''));
  if (!lines.some((l) => REVIEW_HISTORY.test(l))) lines.push('', '## Review history', '');
  lines.push(`- ${clean}`);
  return lines.join(eol) + eol;
}

// --- test cases ----------------------------------------------------------------------------------------------------------
export interface CaseBlockRef {
  start: number; // index of the ### heading line
  end: number; // exclusive
  lines: string[];
}

export function findCaseBlock(text: string, caseId: string): CaseBlockRef | null {
  const lines = linesOf(text);
  const head = new RegExp(`^###\\s+${caseId.replace(/[-]/g, '\\-')}\\b`);
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !/^#{1,3}\s/.test(lines[end])) end++;
  return { start, end, lines: lines.slice(start, end) };
}

/** The case without its Status / Approved / Automated in lines: what approval locks. */
export function caseContent(block: string[]): string {
  return block
    .filter((l) => !STATUS.test(l) && !APPROVED.test(l) && !AUTOMATED_IN.test(l))
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .trim();
}

export const caseHash = (block: string[]) => sha256(caseContent(block));

export function caseField(block: string[], name: string): string | null {
  const re = FIELD_LINE(name);
  for (const l of block) {
    const m = l.match(re);
    if (m) return m[2];
  }
  return null;
}

// --- new versions from an approved change request -----------------------------------------------------------------------
/** Normalise proposed text: LF line ends, no trailing spaces, no leading or trailing blank lines. */
export const normaliseContent = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .trim();

/** Problems with a proposed case text, or null. It must be exactly one case with the same ID. */
export function proposalProblem(kind: 'plan' | 'case', id: string, content: string): string | null {
  const lines = content.split('\n');
  if (lines.some((l) => STATUS.test(l) || APPROVED.test(l) || (kind === 'case' && AUTOMATED_IN.test(l))))
    return kind === 'case'
      ? 'Leave out the Status, Approved and Automated in lines: approval and the generator set them.'
      : 'Leave out the Status and Approved lines: approval sets them.';
  if (kind === 'case') {
    if (!new RegExp(`^###\\s+${id.replace(/[-]/g, '\\-')}\\b`).test(lines[0] ?? ''))
      return `The proposed case must start with its heading "### ${id} …".`;
    if (lines.slice(1).some((l) => /^#{1,3}\s/.test(l)))
      return 'The proposed case may not contain other headings (#, ## or ###): one case only.';
  } else if (lines.some((l) => REVIEW_HISTORY.test(l))) {
    return 'Leave out "## Review history": the dashboard keeps it.';
  }
  return null;
}

/**
 * Replace one case's content with `content` (as caseContent() gives it) and set its Status. The Status and
 * Automated in lines keep their place, the old Approved line is dropped (the new version is not approved), and the
 * blank lines after the case stay.
 */
export function rewriteCase(text: string, caseId: string, content: string, status: string): string {
  const eol = eolOf(text);
  const lines = linesOf(text);
  const ref = findCaseBlock(text, caseId);
  if (!ref) throw new HttpError(409, `case ${caseId} is no longer in its file`);
  const si = ref.lines.findIndex((l) => STATUS.test(l));
  if (si < 0) throw new HttpError(422, `case ${caseId} has no "- **Status:**" line`);
  const unlocked = (l: string) => STATUS.test(l) || APPROVED.test(l) || AUTOMATED_IN.test(l);
  // Lines to keep, with how many content lines came before each in the old block.
  const keep = ref.lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => STATUS.test(l) || AUTOMATED_IN.test(l))
    .map(({ l, i }) => ({
      line: STATUS.test(l) ? l.replace(STATUS, `$1${status}`) : l,
      pos: ref.lines.slice(0, i).filter((x) => !unlocked(x)).length,
    }));
  const body = content.split('\n');
  for (const k of keep.reverse()) body.splice(Math.min(k.pos, body.length), 0, k.line);
  let trailing = 0;
  for (let i = ref.lines.length - 1; i > 0 && !ref.lines[i].trim(); i--) trailing++;
  lines.splice(ref.start, ref.end - ref.start, ...body, ...Array<string>(trailing).fill(''));
  return lines.join(eol);
}

/** Replace the plan's content (as planContent() gives it), set its Status, drop Approved, keep the review history. */
export function rewritePlan(text: string, content: string, status: string): string {
  const eol = eolOf(text);
  const lines = linesOf(text);
  const h = lines.findIndex((l) => REVIEW_HISTORY.test(l));
  const head = h < 0 ? lines : lines.slice(0, h);
  const history = h < 0 ? [] : lines.slice(h);
  const headerEnd = head.findIndex((l) => /^##\s/.test(l));
  const si = head.slice(0, headerEnd < 0 ? head.length : headerEnd).findIndex((l) => STATUS.test(l));
  if (si < 0)
    throw new HttpError(422, 'the plan has no "- **Status:**" line in its header; ask /plan-requirement to fix it');
  const pos = head.slice(0, si).filter((l) => !APPROVED.test(l)).length;
  const body = content.split('\n');
  body.splice(Math.min(pos, body.length), 0, head[si].replace(STATUS, `$1${status}`));
  const out = history.length ? [...body, '', ...history] : body;
  return out.join(eol).replace(/(\r?\n)*$/, '') + eol;
}

/** Set one case's Status (and Approved) lines; the rest of the file is untouched. */
export function setCaseFields(text: string, caseId: string, status: string, approved: string | null): string {
  const eol = eolOf(text);
  const lines = linesOf(text);
  const ref = findCaseBlock(text, caseId);
  if (!ref) throw new HttpError(409, `case ${caseId} is no longer in its file`);
  const si = lines.slice(ref.start, ref.end).findIndex((l) => STATUS.test(l));
  if (si < 0) throw new HttpError(422, `case ${caseId} has no "- **Status:**" line`);
  lines[ref.start + si] = lines[ref.start + si].replace(STATUS, `$1${status}`);
  if (approved !== null) {
    const ai = lines.slice(ref.start, ref.end).findIndex((l) => APPROVED.test(l));
    if (ai >= 0) lines[ref.start + ai] = lines[ref.start + ai].replace(APPROVED, `$1${approved}`);
    else lines.splice(ref.start + si + 1, 0, `- **Approved:** ${approved}`);
  }
  return lines.join(eol);
}
