// Static dependency graph of the framework, for change impact. Read from the files as they are on disk:
// - import statements in src/**/*.ts and tests/**/*.ts (the tsconfig path aliases resolved),
// - the fixtures defined in the fixture file (what each one constructs and which fixtures it uses),
// - the fixture names each spec destructures in its test and hook callbacks,
// - the members (methods, locators, exported functions) of every module, by line range.
// Nothing is executed: this is text analysis, and every edge it reports can be shown as a reason.
import fs from 'node:fs';
import path from 'node:path';

export interface MemberSpan {
  name: string;
  start: number; // 1-based, inclusive
  end: number;
  kind: 'member' | 'constructor' | 'top-level';
}

export interface ImportRef {
  spec: string;
  resolved: string | null; // repo-relative module path, null when outside src/ and tests/ (packages)
  names: string[];
  typeOnly: boolean;
}

export interface ModuleInfo {
  path: string;
  lines: string[];
  imports: ImportRef[];
  members: MemberSpan[];
}

export interface FixtureDef {
  name: string;
  start: number;
  end: number;
  deps: string[]; // other fixtures it receives
  modules: string[]; // modules whose imported names it uses (the page objects it constructs, ...)
  auto: boolean;
}

export interface DepGraph {
  modules: Map<string, ModuleInfo>;
  fixtureFile: string | null;
  fixtures: Map<string, FixtureDef>;
  /** Fixtures each spec names in its callbacks, plus the automatic ones. */
  specFixtures: Map<string, string[]>;
  specs: string[];
}

function walk(root: string, dir: string, out: string[]) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return;
  for (const e of fs.readdirSync(full, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(root, p, out);
    else if (e.name.endsWith('.ts')) out.push(p);
  }
}

/** tsconfig "paths": alias prefix -> repo-relative target prefix. Comments and trailing commas are tolerated. */
/** Remove // and /* comments outside strings ("@pages/*" is a string, not a comment). */
export function stripJsonComments(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const end = text.indexOf('"', i + 1);
      let j = end;
      while (j > 0 && text[j - 1] === '\\') j = text.indexOf('"', j + 1);
      const stop = j === -1 ? text.length : j + 1;
      out += text.slice(i, stop);
      i = stop - 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

export function readAliases(root: string): [string, string][] {
  try {
    const raw = fs.readFileSync(path.join(root, 'tsconfig.json'), 'utf8');
    let parsed: { compilerOptions?: { paths?: Record<string, string[]> } };
    try {
      parsed = JSON.parse(raw) as typeof parsed;
    } catch {
      parsed = JSON.parse(stripJsonComments(raw)) as typeof parsed;
    }
    const paths = parsed.compilerOptions?.paths;
    return Object.entries(paths ?? {}).map(([alias, [target]]) => [alias, target.replace(/^\.\//, '')]);
  } catch {
    return [];
  }
}

function resolveImport(from: string, spec: string, aliases: [string, string][], known: Set<string>) {
  let base: string | null = null;
  if (spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  else
    for (const [alias, target] of aliases) {
      if (alias.endsWith('/*') && spec.startsWith(alias.slice(0, -1)))
        base = target.slice(0, -1) + spec.slice(alias.length - 1);
      else if (alias === spec) base = target;
      if (base) break;
    }
  if (!base) return null;
  base = base.replace(/\.(js|ts)$/, '');
  for (const c of [`${base}.ts`, `${base}/index.ts`]) if (known.has(c)) return c;
  return null;
}

const IMPORT = /^\s*(?:import|export)\s+(type\s+)?(?:([\w*\s{},$]+?)\s+from\s+)?['"]([^'"]+)['"]/gm;

export function parseImports(text: string): { spec: string; names: string[]; typeOnly: boolean }[] {
  const out: { spec: string; names: string[]; typeOnly: boolean }[] = [];
  for (const m of text.matchAll(IMPORT)) {
    const clause = m[2] ?? '';
    const names = clause
      .replace(/[{}]/g, ',')
      .split(',')
      .map((n) => n.trim().replace(/^type\s+/, ''))
      .map((n) => (n.includes(' as ') ? n.split(' as ')[1].trim() : n))
      .map((n) => n.replace(/^\*\s*/, ''))
      .filter((n) => /^[\w$]+$/.test(n));
    out.push({ spec: m[3], names, typeOnly: !!m[1] });
  }
  return out;
}

const NOT_MEMBERS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'return',
  'await',
  'const',
  'let',
  'var',
  'throw',
  'try',
  'catch',
  'else',
  'do',
  'new',
  'super',
  'this',
  'case',
  'default',
  'function',
  'typeof',
  'void',
  'delete',
  'yield',
]);

/**
 * Members by line range: class members and the keys of top-level object literals (2-space indent, the repository's
 * Prettier style), and top-level declarations. Lines of top-level functions are not split.
 */
export function parseMembers(lines: string[]): MemberSpan[] {
  const decls: { name: string; line: number; kind: MemberSpan['kind'] }[] = [];
  let ctx: 'none' | 'members' | 'function' = 'none';
  lines.forEach((l, i) => {
    const line = i + 1;
    if (/^\S/.test(l)) {
      if (/^[})\]]/.test(l)) {
        ctx = 'none';
        return;
      }
      const top = l.match(
        /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|type|interface|enum)\s+([\w$]+)/,
      );
      if (top) decls.push({ name: top[1], line, kind: 'top-level' });
      if (/\bclass\s+[\w$]+.*\{\s*$/.test(l) || /(?:=|\(|<[^>]*>\()\s*\{\s*$/.test(l)) ctx = 'members';
      else if (/\{\s*$/.test(l)) ctx = 'function';
      return;
    }
    if (ctx !== 'members') return;
    if (/^ {2}constructor\s*\(/.test(l)) {
      decls.push({ name: 'constructor', line, kind: 'constructor' });
      return;
    }
    const m = l.match(
      /^ {2}(?:(?:public|private|protected|static|readonly|async|override|get|set|declare)\s+)*(#?[\w$]+)\s*(?:[(<]|[?!]?\s*[:=])/,
    );
    if (m && !NOT_MEMBERS.has(m[1])) decls.push({ name: m[1], line, kind: 'member' });
  });
  return decls.map((d, i) => ({
    name: d.name,
    start: d.line,
    end: i + 1 < decls.length ? decls[i + 1].line - 1 : lines.length,
    kind: d.kind,
  }));
}

/** Names of the properties a constructor assigns on the given lines (`this.loginButton = ...`). */
export function assignedInConstructor(lines: string[], span: MemberSpan, changed: number[]): string[] {
  const names = new Set<string>();
  for (const n of changed) {
    for (let i = n; i >= span.start; i--) {
      const m = lines[i - 1]?.match(/^\s*this\.([\w$]+)\s*=/);
      if (m) {
        names.add(m[1]);
        break;
      }
      if (i < n && /;\s*$/.test(lines[i - 1] ?? '')) break; // previous statement ended: not inside an assignment
    }
  }
  return [...names];
}

/** The fixtures in a fixture file's text: `  name: ...` entries of the `.extend({ ... })` object. */
export function fixtureSpans(
  lines: string[],
): { name: string; start: number; end: number; body: string; auto: boolean }[] {
  const open = lines.findIndex((l) => /\.extend\s*(<[\s\S]*>)?\s*\(\s*\{\s*$/.test(l));
  if (open === -1) return [];
  const close = lines.findIndex((l, i) => i > open && /^\}\s*\)\s*;?\s*$/.test(l));
  const end = close === -1 ? lines.length : close;
  const starts: { name: string; line: number }[] = [];
  for (let i = open + 1; i < end; i++) {
    const m = lines[i].match(/^ {2}([\w$]+)\s*:/);
    if (m) starts.push({ name: m[1], line: i + 1 });
  }
  return starts.map((s, i) => {
    const stop = i + 1 < starts.length ? starts[i + 1].line - 1 : end;
    const body = lines.slice(s.line - 1, stop).join('\n');
    return { name: s.name, start: s.line, end: stop, body, auto: /\bauto\s*:\s*true\b/.test(body) };
  });
}

function parseFixtures(mod: ModuleInfo, importsByName: Map<string, string>): Map<string, FixtureDef> {
  const fixtures = new Map<string, FixtureDef>();
  for (const s of fixtureSpans(mod.lines)) {
    const params = s.body.match(/async\s*\(\s*\{([^}]*)\}/)?.[1] ?? '';
    const modules = new Set<string>();
    for (const [name, module] of importsByName) if (new RegExp(`\\b${name}\\b`).test(s.body)) modules.add(module);
    fixtures.set(s.name, {
      name: s.name,
      start: s.start,
      end: s.end,
      deps: params
        .split(',')
        .map((p) => p.split(/[:=]/)[0].trim())
        .filter(Boolean),
      modules: [...modules],
      auto: s.auto,
    });
  }
  // Only names that are fixtures of this file count as dependencies (page, context, ... are Playwright's own).
  for (const f of fixtures.values()) f.deps = f.deps.filter((d) => fixtures.has(d));
  return fixtures;
}

/** Fixture names destructured in a spec's callbacks: test('...', async ({ loggedIn, flows }) => ...). */
export function fixturesNamedIn(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/async\s*\(\s*\{([^}]*)\}/g))
    for (const p of m[1].split(',')) {
      const n = p.split(/[:=]/)[0].trim();
      if (/^[\w$]+$/.test(n)) names.add(n);
    }
  return [...names];
}

export function buildGraph(root: string): DepGraph {
  const files: string[] = [];
  walk(root, 'src', files);
  walk(root, 'tests', files);
  const known = new Set(files);
  const aliases = readAliases(root);
  const modules = new Map<string, ModuleInfo>();
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    const lines = text.split(/\r?\n/);
    modules.set(f, {
      path: f,
      lines,
      imports: parseImports(text).map((i) => ({ ...i, resolved: resolveImport(f, i.spec, aliases, known) })),
      members: parseMembers(lines),
    });
  }

  const fixtureTarget = aliases.find(([a]) => a === '@fixtures')?.[1] ?? 'src/fixtures/index.ts';
  const fixtureFile = known.has(fixtureTarget) ? fixtureTarget : null;
  let fixtures = new Map<string, FixtureDef>();
  if (fixtureFile) {
    const mod = modules.get(fixtureFile)!;
    const byName = new Map<string, string>();
    for (const imp of mod.imports) if (imp.resolved) for (const n of imp.names) byName.set(n, imp.resolved);
    fixtures = parseFixtures(mod, byName);
  }
  const autos = [...fixtures.values()].filter((f) => f.auto).map((f) => f.name);

  const specs = files.filter((f) => f.startsWith('tests/'));
  const specFixtures = new Map<string, string[]>();
  for (const s of specs) {
    const named = fixturesNamedIn(modules.get(s)!.lines.join('\n')).filter((n) => fixtures.has(n));
    specFixtures.set(s, [...new Set([...named, ...autos])]);
  }
  return { modules, fixtureFile, fixtures, specFixtures, specs };
}

export interface Reach {
  /** Shortest chain from the spec to each module it reaches (spec first, module last). */
  modules: Map<string, string[]>;
  /** Every fixture the spec uses, directly or through other fixtures, with its chain. */
  fixtures: Map<string, string[]>;
  /** Modules reached only through automatic fixtures (constructed for every test, called only when used). */
  viaAutoOnly: Set<string>;
}

/** Breadth-first walk from a spec over imports and fixtures. */
export function reachOf(graph: DepGraph, spec: string): Reach {
  const modules = new Map<string, string[]>();
  const fixtures = new Map<string, string[]>();
  const named = new Set(fixturesNamedIn(graph.modules.get(spec)?.lines.join('\n') ?? ''));
  const autoFixtures = new Set([...graph.fixtures.values()].filter((f) => f.auto).map((f) => f.name));

  const walkFrom = (useAuto: boolean) => {
    const seenM = new Map<string, string[]>();
    const seenF = new Map<string, string[]>();
    const queue: { kind: 'm' | 'f'; id: string; chain: string[] }[] = [];
    for (const imp of graph.modules.get(spec)?.imports ?? [])
      if (imp.resolved && imp.resolved !== graph.fixtureFile)
        queue.push({ kind: 'm', id: imp.resolved, chain: [spec, imp.resolved] });
    for (const f of graph.specFixtures.get(spec) ?? [])
      if (named.has(f) || (useAuto && autoFixtures.has(f)))
        queue.push({ kind: 'f', id: f, chain: [spec, `fixture ${f}`] });
    while (queue.length) {
      const { kind, id, chain } = queue.shift()!;
      if (kind === 'f') {
        if (seenF.has(id)) continue;
        seenF.set(id, chain);
        const def = graph.fixtures.get(id);
        for (const d of def?.deps ?? []) queue.push({ kind: 'f', id: d, chain: [...chain, `fixture ${d}`] });
        for (const m of def?.modules ?? []) queue.push({ kind: 'm', id: m, chain: [...chain, m] });
      } else {
        if (seenM.has(id) || id === spec) continue;
        seenM.set(id, chain);
        for (const imp of graph.modules.get(id)?.imports ?? [])
          if (imp.resolved && imp.resolved !== graph.fixtureFile)
            queue.push({ kind: 'm', id: imp.resolved, chain: [...chain, imp.resolved] });
      }
    }
    return { seenM, seenF };
  };

  const explicit = walkFrom(false);
  const all = walkFrom(true);
  for (const [k, v] of explicit.seenM) modules.set(k, v);
  for (const [k, v] of all.seenF) fixtures.set(k, v);
  const viaAutoOnly = new Set([...all.seenM.keys()].filter((m) => !explicit.seenM.has(m)));
  return { modules, fixtures, viaAutoOnly };
}
