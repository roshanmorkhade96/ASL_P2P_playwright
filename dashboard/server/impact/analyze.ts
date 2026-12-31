// Change impact: from changed files (and their changed lines) to the tests and cases they can affect.
// Every result carries the reasons that put it there; nothing is inferred beyond these rules:
// - a spec's changed lines -> the tests whose bodies contain them (lines outside any test -> every test in it);
// - a page object / component / flow / data / util change -> specs that reach the file through imports and
//   fixtures; "uses changed member" when the test's text names a changed member (or a member that calls one);
// - a fixture change -> specs using that fixture; lines outside a single fixture, or config -> every test;
// - a case file's changed lines -> the cases whose text changed;
// - a requirement section's changed lines -> the cases in case files that cite that section.
import type {
  CaseImpactLevel,
  ImpactedCase,
  ImpactedFile,
  ImpactedTest,
  ImpactLevel,
  ImpactReason,
  LatestCaseResult,
  LinkedTest,
  TestCaseSummary,
} from '../../shared/types.ts';
import { leadingCaseId } from '../repo/cases.ts';
import { classifyPath, type DiffFile } from '../repo/changes.ts';
import type { CaseFileSource, RequirementDoc } from '../trace/sources.ts';
import {
  assignedInConstructor,
  fixtureSpans,
  parseMembers,
  reachOf,
  type DepGraph,
  type MemberSpan,
  type Reach,
} from './graph.ts';

export const TEST_LEVELS: ImpactLevel[] = ['direct', 'uses-changed-member', 'uses-changed-file', 'framework-wide'];
export const CASE_LEVELS: CaseImpactLevel[] = [
  'direct',
  'case-text',
  'uses-changed-member',
  'requirement-section',
  'uses-changed-file',
  'framework-wide',
];

const strongest = <T extends string>(order: T[], levels: T[]): T =>
  order[Math.min(...levels.map((l) => order.indexOf(l)))];

const overlaps = (ranges: [number, number][], start: number, end: number) =>
  ranges.some(([a, b]) => a <= end && b >= start);

export interface ImpactInput {
  files: DiffFile[];
  graph: DepGraph;
  tests: LinkedTest[] | null; // null = the test list could not be read
  cases: TestCaseSummary[];
  /**
   * A changed file's lines in the version the diff describes (the commit, HEAD for the branch, the disk for
   * uncommitted changes), so changed line numbers land on the right test, member or case; null when unreadable.
   */
  readLines: (file: string) => string[] | null;
  sources: Map<string, CaseFileSource>;
  docs: RequirementDoc[];
  latest: Map<string, LatestCaseResult[]>;
}

export interface ImpactResult {
  files: ImpactedFile[];
  tests: ImpactedTest[];
  cases: ImpactedCase[];
  notes: string[];
}

/** Changed members of a module: members whose lines changed; a constructor resolves to the properties it assigns. */
export function changedMembers(
  lines: string[],
  members: MemberSpan[],
  ranges: [number, number][],
): { names: string[]; outside: boolean } {
  const names = new Set<string>();
  let outside = false;
  for (const [a, b] of ranges) {
    for (let n = a; n <= b; n++) {
      const m = members.find((s) => s.start <= n && s.end >= n);
      if (!m) {
        if (n <= lines.length && lines[n - 1]?.trim()) outside = true;
        continue;
      }
      if (m.kind === 'constructor') {
        const assigned = assignedInConstructor(lines, m, [n]);
        if (assigned.length) assigned.forEach((x) => names.add(x));
        else outside = true; // a constructor line that assigns nothing (super(...), a local)
      } else if (m.kind === 'top-level' && /\bclass\b/.test(lines[m.start - 1] ?? '')) {
        outside = true; // the class line itself
      } else names.add(m.name);
    }
  }
  return { names: [...names], outside };
}

type RefKind = 'dot' | 'bare';
const escapeName = (n: string) => n.split('$').join('\\$');

/**
 * Pattern for references to the given names: a class member or object key must be called as `.name`; an exported
 * function, constant or fixture name may appear on its own.
 */
function refPattern(names: Map<string, RefKind>): RegExp | null {
  const dot = [...names].filter(([, k]) => k === 'dot').map(([n]) => escapeName(n));
  const bare = [...names].filter(([, k]) => k === 'bare').map(([n]) => escapeName(n));
  const parts: string[] = [];
  if (dot.length) parts.push(`\\.(${dot.join('|')})\\b`);
  if (bare.length) parts.push(`\\b(${bare.join('|')})\\b`);
  return parts.length ? new RegExp(parts.join('|'), 'g') : null;
}

const hitsOf = (pattern: RegExp | null, text: string): string[] =>
  pattern ? [...new Set([...text.matchAll(pattern)].map((m) => m[1] ?? m[2]))] : [];

/** How a module's member is referenced from outside: fixtures and top-level declarations by bare name. */
function kindOf(graph: DepGraph, file: string, name: string): RefKind {
  if (file === graph.fixtureFile) return 'bare';
  const m = graph.modules.get(file)?.members.find((x) => x.name === name);
  return m?.kind === 'top-level' ? 'bare' : 'dot';
}

/**
 * Names that a change to `file` (members `names`) can reach: the changed members, plus members of modules that
 * import it (directly or transitively) whose bodies use one of them. By name only, a few rounds deep.
 */
function affectedNames(graph: DepGraph, file: string, names: string[]): Map<string, RefKind> {
  const affected = new Map<string, RefKind>(names.map((n) => [n, kindOf(graph, file, n)]));
  if (!names.length) return affected;
  const touched = new Map<string, Set<string>>([[file, new Set(names)]]);
  for (let round = 0; round < 4; round++) {
    let grew = false;
    for (const mod of graph.modules.values()) {
      if (mod.path.startsWith('tests/')) continue;
      const deps = mod.imports.map((i) => i.resolved).filter((r): r is string => !!r && touched.has(r));
      if (!deps.length) continue;
      const pattern = refPattern(
        new Map(deps.flatMap((d) => [...touched.get(d)!].map((n): [string, RefKind] => [n, kindOf(graph, d, n)]))),
      );
      for (const m of mod.members) {
        if (m.kind === 'constructor') continue;
        if (!hitsOf(pattern, mod.lines.slice(m.start - 1, m.end).join('\n')).length) continue;
        const set = touched.get(mod.path) ?? new Set<string>();
        if (set.has(m.name)) continue;
        set.add(m.name);
        touched.set(mod.path, set);
        affected.set(m.name, kindOf(graph, mod.path, m.name));
        grew = true;
      }
    }
    if (!grew) break;
  }
  return affected;
}

/** Each test of a spec with the line span of its body (up to the next test). */
function testSpans(tests: LinkedTest[], file: string, fileLines: number) {
  const mine = tests.filter((t) => t.file === file).sort((a, b) => a.line - b.line);
  return mine.map((t, i) => ({ test: t, start: t.line, end: i + 1 < mine.length ? mine[i + 1].line - 1 : fileLines }));
}

/** True when every changed line of package.json is inside its "scripts" block. */
export function onlyScripts(lines: string[] | null, ranges: [number, number][]): boolean {
  if (!lines) return false;
  const start = lines.findIndex((l) => /^\s*"scripts"\s*:\s*\{/.test(l));
  if (start === -1) return false;
  const indent = lines[start].match(/^\s*/)?.[0].length ?? 0;
  const end = lines.findIndex((l, i) => i > start && /^\s*\}/.test(l) && (l.match(/^\s*/)?.[0].length ?? 0) === indent);
  if (end === -1) return false;
  return ranges.every(([a, b]) => a >= start + 1 && b <= end + 1);
}

/** test('...') calls in a spec's text, with the span of each body (up to the next test). */
export function testsInText(lines: string[]): { title: string; start: number; end: number }[] {
  const found: { title: string; line: number }[] = [];
  lines.forEach((l, i) => {
    const m = l.match(/^\s*test(?:\.(?:only|fixme|fail|skip|slow))?\(\s*(['"`])(.+?)\1/);
    if (m) found.push({ title: m[2], line: i + 1 });
  });
  return found.map((t, i) => ({
    title: t.title,
    start: t.line,
    end: i + 1 < found.length ? found[i + 1].line - 1 : lines.length,
  }));
}

/** "### ABC-01 ..." case headings in a case file's text, each up to the next heading. */
export function caseBlocksInText(lines: string[]): { id: string; start: number; end: number }[] {
  const out: { id: string; start: number; end: number }[] = [];
  lines.forEach((l, i) => {
    const m = l.match(/^#{2,3}\s+([A-Z][A-Z0-9]{1,9}-\d{2,})\b/);
    if (!m) return;
    const next = lines.findIndex((x, j) => j > i && /^#{1,3}\s/.test(x));
    out.push({ id: m[1], start: i + 1, end: next === -1 ? lines.length : next });
  });
  return out;
}

/** "## " sections of a requirement document's text. */
export function sectionsInText(lines: string[]): { name: string; start: number; end: number }[] {
  const heads = lines.flatMap((l, i) =>
    /^##\s/.test(l) ? [{ name: l.replace(/^##\s+/, '').trim(), line: i + 1 }] : [],
  );
  return heads.map((h, i) => ({
    name: h.name,
    start: h.line,
    end: i + 1 < heads.length ? heads[i + 1].line - 1 : lines.length,
  }));
}

const AREA_NOTE: Partial<Record<string, string>> = {
  dashboard: 'Dashboard code: not used by the tests.',
  ci: 'CI workflow: changes how tests are run in GitHub Actions, not what they test.',
  'agent-workflow': 'Agent workflow, hooks or settings: not used by the tests.',
};

export function analyzeImpact(input: ImpactInput): ImpactResult {
  const { graph, files } = input;
  const tests = input.tests ?? [];
  const notes = new Set<string>();
  const byTest = new Map<string, { test: LinkedTest; reasons: ImpactReason[] }>();
  const caseReasons = new Map<string, ImpactReason[]>();
  const reachCache = new Map<string, Reach>();
  const reach = (spec: string) => {
    let r = reachCache.get(spec);
    if (!r) {
      r = reachOf(graph, spec);
      reachCache.set(spec, r);
    }
    return r;
  };

  const addTest = (t: LinkedTest, reason: ImpactReason) => {
    const key = `${t.file}:${t.line}:${t.title}`;
    const entry = byTest.get(key) ?? { test: t, reasons: [] };
    if (!entry.reasons.some((r) => r.changedFile === reason.changedFile && r.level === reason.level))
      entry.reasons.push(reason);
    byTest.set(key, entry);
  };
  const addCase = (id: string, reason: ImpactReason) => {
    const list = caseReasons.get(id) ?? [];
    if (!list.some((r) => r.changedFile === reason.changedFile && r.level === reason.level)) list.push(reason);
    caseReasons.set(id, list);
  };
  const everyTest = (changedFile: string) => {
    for (const t of tests) addTest(t, { level: 'framework-wide', changedFile, chain: [changedFile], members: [] });
  };

  const out: ImpactedFile[] = [];
  for (const f of files) {
    const area = classifyPath(f.path);
    let members: string[] = [];
    let note: string | null = null;

    if (area === 'spec') {
      const lines = f.kind === 'deleted' ? null : input.readLines(f.path);
      if (!lines) {
        note = 'Spec deleted: its tests no longer exist. Cases that named it in "Automated in" are listed.';
        for (const c of input.cases)
          if (c.automatedIn?.includes(f.path) || (f.oldPath && c.automatedIn?.includes(f.oldPath)))
            addCase(c.id, { level: 'direct', changedFile: f.path, chain: [f.path], members: [] });
      } else {
        // Test bodies are found in the changed version of the file, then matched to the test list by title.
        const spans = testsInText(lines);
        const listed = tests.filter((t) => t.file === f.path);
        const firstTest = spans[0]?.start ?? Infinity;
        const shared = f.ranges === null || f.ranges.some(([a]) => a < firstTest);
        let gone = 0;
        for (const s of spans) {
          if (!shared && !overlaps(f.ranges ?? [], s.start, s.end)) continue;
          const t = listed.find((x) => x.title === s.title);
          if (t) addTest(t, { level: 'direct', changedFile: f.path, chain: [f.path], members: [] });
          else {
            gone++;
            const id = leadingCaseId(s.title);
            if (id) addCase(id, { level: 'direct', changedFile: f.path, chain: [f.path], members: [] });
          }
        }
        if (shared)
          for (const t of listed) addTest(t, { level: 'direct', changedFile: f.path, chain: [f.path], members: [] });
        if (!spans.length && !listed.length) note = input.tests ? 'No test from this file is in the test list.' : null;
        else if (shared && f.ranges !== null)
          note = 'Lines outside the tests changed (imports or shared setup): every test in the file is listed.';
        else if (gone) note = `${gone} changed test(s) are no longer in the test list (renamed or removed since).`;
      }
    } else if (area === 'fixture' && f.path === graph.fixtureFile) {
      const lines = f.kind === 'deleted' ? null : input.readLines(f.path);
      const spans = lines ? fixtureSpans(lines) : [];
      const changed = new Set<string>();
      let outside = f.ranges === null || !lines;
      if (lines && f.ranges)
        for (const [a, b] of f.ranges)
          for (let n = a; n <= b; n++) {
            const fx = spans.find((x) => x.start <= n && x.end >= n);
            if (fx) changed.add(fx.name);
            else if (lines[n - 1]?.trim()) outside = true;
          }
      members = [...changed];
      if (outside || spans.some((x) => x.auto && changed.has(x.name))) {
        note = outside
          ? 'Lines outside a single fixture changed (imports, types or the setup itself): every test depends on them.'
          : 'An automatic fixture changed: it runs for every test.';
        everyTest(f.path);
      } else {
        for (const spec of graph.specs) {
          const used = [...reach(spec).fixtures.entries()].filter(([name]) => changed.has(name));
          if (!used.length) continue;
          for (const t of tests.filter((x) => x.file === spec))
            addTest(t, {
              level: 'uses-changed-member',
              changedFile: f.path,
              chain: [...used[0][1], f.path],
              members: used.map(([n]) => n),
            });
        }
      }
    } else if (f.path === 'package.json' && f.ranges && onlyScripts(input.readLines(f.path), f.ranges)) {
      note = 'Only npm scripts changed: the tests themselves do not depend on them.';
    } else if (area === 'framework-config' || area === 'fixture') {
      note = 'Framework-wide file: every test depends on it.';
      everyTest(f.path);
    } else if (['page-object', 'component', 'flow', 'data', 'util'].includes(area)) {
      const lines = f.kind === 'deleted' ? null : input.readLines(f.path);
      if (lines && f.ranges) members = changedMembers(lines, parseMembers(lines), f.ranges).names;
      if (f.kind === 'deleted') note = 'File deleted: specs that still import it will fail to compile.';
      const pattern = refPattern(affectedNames(graph, f.path, members));
      let autoOnly = false;
      for (const spec of graph.specs) {
        const r = reach(spec);
        const chain = r.modules.get(f.path);
        if (!chain) {
          if (r.viaAutoOnly.has(f.path)) autoOnly = true;
          continue;
        }
        const specMod = graph.modules.get(spec)!;
        const spans = testSpans(tests, spec, specMod.lines.length);
        const firstTest = spans[0]?.start ?? specMod.lines.length + 1;
        const sharedHits = hitsOf(pattern, specMod.lines.slice(0, firstTest - 1).join('\n'));
        for (const s of spans) {
          const hits = [
            ...new Set([...sharedHits, ...hitsOf(pattern, specMod.lines.slice(s.start - 1, s.end).join('\n'))]),
          ];
          // Without a matching name the test still reaches the file: listed, at the weaker level.
          addTest(
            s.test,
            hits.length
              ? { level: 'uses-changed-member', changedFile: f.path, chain, members: hits }
              : { level: 'uses-changed-file', changedFile: f.path, chain, members: [] },
          );
        }
      }
      if (autoOnly)
        notes.add(
          'The automatic cleanup fixture builds the flows and their page objects for every test, but calls them only for tests that track a record; tests reached only that way are not listed.',
        );
    } else if (area === 'test-case') {
      const lines = f.kind === 'deleted' ? null : input.readLines(f.path);
      if (!lines) note = 'Case file deleted: its cases no longer exist.';
      else {
        // Case blocks are found in the changed version of the file (heading to the next heading).
        let any = false;
        for (const c of caseBlocksInText(lines))
          if (f.ranges === null || overlaps(f.ranges, c.start, c.end)) {
            addCase(c.id, { level: 'case-text', changedFile: f.path, chain: [f.path, c.id], members: [] });
            any = true;
          }
        if (!any) note = 'Only text outside the cases changed (the file introduction or notes).';
      }
    } else if (area === 'requirement') {
      const doc = input.docs.find((d) => d.file === f.path);
      const lines = f.kind === 'deleted' ? null : input.readLines(f.path);
      if (!doc || !lines) note = 'Not a requirement snapshot that the cases cite.';
      else {
        const sections = sectionsInText(lines).filter((s) => f.ranges === null || overlaps(f.ranges, s.start, s.end));
        members = sections.map((s) => s.name);
        const citing = [...input.sources.values()].filter(
          (s) => s.doc === doc.file && sections.some((x) => x.name === s.section),
        );
        for (const src of citing)
          for (const c of input.cases.filter((x) => x.file === src.file))
            addCase(c.id, {
              level: 'requirement-section',
              changedFile: f.path,
              chain: [f.path, `section "${src.section}"`, src.file, c.id],
              members: [],
            });
        if (!sections.length) note = 'Only text outside the sections changed.';
        else if (!citing.length) note = 'No case file cites the changed section(s).';
      }
    } else note = AREA_NOTE[area] ?? 'Not test code: no test is traced to it.';

    const reachedTests = [...byTest.values()].filter((v) => v.reasons.some((r) => r.changedFile === f.path));
    const reachedCases = new Set<string>();
    for (const v of reachedTests) {
      const id = leadingCaseId(v.test.title);
      if (id) reachedCases.add(id);
    }
    for (const [id, rs] of caseReasons) if (rs.some((r) => r.changedFile === f.path)) reachedCases.add(id);
    out.push({
      path: f.path,
      oldPath: f.oldPath,
      kind: f.kind,
      area,
      ranges: f.ranges,
      members,
      tests: reachedTests.length,
      cases: reachedCases.size,
      note,
    });
  }

  const impactedTests: ImpactedTest[] = [...byTest.values()]
    .map(({ test, reasons }) => ({
      title: test.title,
      file: test.file,
      line: test.line,
      projects: test.projects,
      caseId: leadingCaseId(test.title),
      level: strongest(
        TEST_LEVELS,
        reasons.map((r) => r.level as ImpactLevel),
      ),
      reasons,
    }))
    .sort(
      (a, b) =>
        TEST_LEVELS.indexOf(a.level) - TEST_LEVELS.indexOf(b.level) || a.file.localeCompare(b.file) || a.line - b.line,
    );

  for (const t of impactedTests) if (t.caseId) for (const r of t.reasons) addCase(t.caseId, r);

  const caseById = new Map(input.cases.map((c) => [c.id, c]));
  const impactedCases: ImpactedCase[] = [...caseReasons.entries()]
    .flatMap(([id, reasons]) => {
      const c = caseById.get(id);
      if (!c) return [];
      return [
        {
          id,
          title: c.title,
          status: c.status,
          priority: c.priority,
          file: c.file,
          line: c.line,
          level: strongest(
            CASE_LEVELS,
            reasons.map((r) => r.level),
          ),
          reasons,
          tests: c.linkedTests.length,
          latest: input.latest.get(id) ?? [],
          runnable: (c.status === 'Approved' || c.status === 'Automated') && c.linkedTests.length > 0,
        },
      ];
    })
    .sort((a, b) => CASE_LEVELS.indexOf(a.level) - CASE_LEVELS.indexOf(b.level) || a.id.localeCompare(b.id));

  return { files: out, tests: impactedTests, cases: impactedCases, notes: [...notes] };
}
