// Reads allure-results/ (written by allure-playwright during `playwright test`) into attempts and final results.
// The folder is cleared at the start of every run (src/config/global-setup.ts), so it always holds at most one run.
import fs from 'node:fs';
import path from 'node:path';
import type { ResultStatus } from '../../shared/types.ts';
import { leadingCaseId } from '../repo/cases.ts';

export interface AllureAttachment {
  name: string;
  source: string; // file name inside allure-results/
  type: string;
}

export interface Attempt {
  uuid: string;
  name: string;
  fullName: string | null;
  historyKey: string;
  project: string;
  status: ResultStatus;
  start: number | null;
  stop: number | null;
  message: string | null;
  trace: string | null;
  tags: string[];
  specFile: string | null;
  attachments: AllureAttachment[];
}

export interface GroupedResult {
  historyKey: string;
  title: string;
  caseId: string | null;
  specFile: string | null;
  project: string;
  final: Attempt;
  attempts: Attempt[]; // oldest first
  flaky: boolean;
  tags: string[];
}

export interface AllureDir {
  exists: boolean;
  attempts: Attempt[];
  unreadable: number; // result files that could not be parsed
  newestMtimeMs: number; // newest result-file modification (0 when none)
  environment: Record<string, string> | null;
  environmentMtimeMs: number | null;
}

const STATUSES = new Set<ResultStatus>(['passed', 'failed', 'broken', 'skipped']);
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** "approvals/x.spec.ts › Suite › title" -> "tests/approvals/x.spec.ts" (Allure paths are relative to testDir). */
export function specOf(fullName: string | null, testDir = 'tests'): string | null {
  const file = fullName?.split(' › ')[0]?.split('\\').join('/');
  if (!file || !/\.(spec|test)\.[cm]?[jt]sx?$/.test(file)) return null;
  return file.startsWith(`${testDir}/`) ? file : `${testDir}/${file}`;
}

export function parseAttempt(raw: unknown): Attempt | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const uuid = str(r.uuid);
  const name = str(r.name);
  if (!uuid || !name) return null;
  const params = Array.isArray(r.parameters) ? (r.parameters as { name?: unknown; value?: unknown }[]) : [];
  const labels = Array.isArray(r.labels) ? (r.labels as { name?: unknown; value?: unknown }[]) : [];
  const project = str(params.find((p) => p.name === 'Project')?.value) ?? 'default';
  const fullName = str(r.fullName);
  const details = (r.statusDetails ?? {}) as Record<string, unknown>;
  const status = STATUSES.has(r.status as ResultStatus) ? (r.status as ResultStatus) : 'unknown';
  const attachments: AllureAttachment[] = [];
  const collect = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    for (const a of Array.isArray(n.attachments) ? (n.attachments as Record<string, unknown>[]) : []) {
      const source = str(a.source);
      if (source) attachments.push({ name: str(a.name) ?? source, source, type: str(a.type) ?? '' });
    }
    for (const s of Array.isArray(n.steps) ? n.steps : []) collect(s);
  };
  collect(r);
  return {
    uuid,
    name,
    fullName,
    historyKey: `${str(r.historyId) ?? fullName ?? name}|${project}`,
    project,
    status,
    start: num(r.start),
    stop: num(r.stop),
    message: str(details.message),
    trace: str(details.trace),
    tags: labels.filter((l) => l.name === 'tag').map((l) => String(l.value)),
    specFile: specOf(fullName),
    attachments,
  };
}

/** allure-results/environment.properties as key -> value. */
export function parseProperties(text: string): Record<string, string> {
  return Object.fromEntries(
    text
      .split(/\r?\n/)
      .map((l) => l.match(/^([^=#]+?)\s*=\s*(.*)$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => [m[1].replace(/\\(.)/g, '$1').trim(), m[2].trim()]),
  );
}

export function readAllureDir(dir: string): AllureDir {
  const out: AllureDir = {
    exists: fs.existsSync(dir),
    attempts: [],
    unreadable: 0,
    newestMtimeMs: 0,
    environment: null,
    environmentMtimeMs: null,
  };
  if (!out.exists) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (name === 'environment.properties') {
      out.environmentMtimeMs = fs.statSync(full).mtimeMs;
      out.environment = parseProperties(fs.readFileSync(full, 'utf8'));
      continue;
    }
    if (!name.endsWith('-result.json')) continue;
    out.newestMtimeMs = Math.max(out.newestMtimeMs, fs.statSync(full).mtimeMs);
    try {
      const a = parseAttempt(JSON.parse(fs.readFileSync(full, 'utf8')));
      if (a) out.attempts.push(a);
      else out.unreadable++;
    } catch {
      out.unreadable++; // possibly still being written; the quiet period makes that rare
    }
  }
  return out;
}

/**
 * A skipped attempt with no execution time. A test listing run with the configured reporters (an editor extension,
 * the Playwright MCP test list, `playwright test --list`) writes one for every test into allure-results/ without
 * clearing it, so these appear next to real results.
 */
export const isPhantom = (a: Attempt) => a.status === 'skipped' && (a.stop ?? 0) - (a.start ?? 0) <= 0;

/**
 * Final result per test and project. Phantom attempts are ignored when the test also has an executed attempt.
 * The latest remaining attempt decides; passing after a failure is "flaky".
 */
export function groupAttempts(attempts: Attempt[]): GroupedResult[] {
  const groups = new Map<string, Attempt[]>();
  for (const a of attempts) groups.set(a.historyKey, [...(groups.get(a.historyKey) ?? []), a]);
  // A project with no executed attempt at all was not part of the run: its entries come only from listings.
  // (When nothing executed anywhere, the whole folder is a listing and is not ingested; see looksLikeListing.)
  const ranProjects = new Set(attempts.filter((a) => !isPhantom(a)).map((a) => a.project));
  return [...groups.values()]
    .filter((all) => ranProjects.size === 0 || ranProjects.has(all[0].project))
    .map((all) => {
      const executed = all.filter((a) => !isPhantom(a));
      // Only phantoms: keep one (the test is reported as skipped / did not run), not one per listing.
      const list = executed.length ? executed : [all.sort((x, y) => (x.start ?? 0) - (y.start ?? 0))[0]];
      list.sort((x, y) => (x.start ?? 0) - (y.start ?? 0));
      const final = list.at(-1)!;
      return {
        historyKey: final.historyKey,
        title: final.name,
        caseId: leadingCaseId(final.name),
        specFile: final.specFile,
        project: final.project,
        final,
        attempts: list,
        flaky: final.status === 'passed' && list.some((a) => a.status === 'failed' || a.status === 'broken'),
        tags: final.tags,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title) || a.project.localeCompare(b.project));
}

/**
 * True when the files describe no execution at all: every attempt skipped with zero duration. That is what a
 * `playwright test --list` with the configured reporters leaves behind; it is not a run and is never recorded.
 */
export function looksLikeListing(attempts: Attempt[]): boolean {
  return attempts.length > 0 && attempts.every(isPhantom);
}
