import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, readConfig } from '../server/config.ts';
import { redact } from '../server/integrations.ts';
import { parsePorcelainZ, toWebUrl } from '../server/repo/git.ts';
import { resolveReadable } from '../server/security.ts';

describe('resolveReadable (read-only file access)', () => {
  const refused = [
    '.env',
    '.env.qa',
    'src/../.env',
    '../outside.md',
    '/etc/passwd',
    'C:/Windows/win.ini',
    'node_modules/@playwright/test/package.json',
    '.git/config',
    'reports/junit.xml',
    'dashboard/server/app.ts',
    'tests/seed.spec.ts\0.md',
    'src/pages/LoginPage.png',
  ];
  for (const p of refused)
    it(`refuses ${JSON.stringify(p)}`, () => {
      expect('error' in resolveReadable(REPO_ROOT, p)).toBe(true);
    });

  it('refuses non-string input', () => {
    expect(resolveReadable(REPO_ROOT, ['tests/seed.spec.ts'])).toMatchObject({ status: 400 });
    expect(resolveReadable(REPO_ROOT, undefined)).toMatchObject({ status: 400 });
  });

  it('allows specs, page objects and case files inside the repository', () => {
    for (const p of ['tests/seed.spec.ts', 'src/pages/LoginPage.ts', 'test-cases/README.md', 'playwright.config.ts']) {
      const r = resolveReadable(REPO_ROOT, p);
      expect(r).toMatchObject({ rel: p });
      if ('file' in r) expect(r.file.startsWith(path.resolve(REPO_ROOT))).toBe(true);
    }
  });

  it('normalises Windows separators', () => {
    expect(resolveReadable(REPO_ROOT, 'tests\\seed.spec.ts')).toMatchObject({ rel: 'tests/seed.spec.ts' });
  });
});

describe('redact', () => {
  it('removes secret values found in the environment', () => {
    const env = {
      JIRA_API_TOKEN: 'abc123secretXYZ',
      MY_CUSTOM_SECRET: 's3cr3t-value',
      HARMLESS: 'abc123secretXYZ-not',
    };
    expect(redact('failed with abc123secretXYZ and s3cr3t-value', env)).toBe('failed with *** and ***');
  });

  it('removes authorization headers and GitHub tokens', () => {
    expect(redact('Authorization: Bearer abc.def.ghi', {})).toBe('Authorization: Bearer ***');
    expect(redact('token ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa leaked', {})).toBe('token *** leaked');
  });
});

describe('toWebUrl', () => {
  it('drops embedded credentials and .git', () => {
    expect(toWebUrl('https://user:ghp_secret@github.com/o/r.git')).toBe('https://github.com/o/r');
    expect(toWebUrl('git@github.com:o/r.git')).toBe('https://github.com/o/r');
    expect(toWebUrl('file:///tmp/repo')).toBeNull();
  });
});

describe('parsePorcelainZ', () => {
  it('reads paths, keeping the new name for renames', () => {
    expect(parsePorcelainZ(' M a.ts\0R  new.ts\0old.ts\0?? dir/x.md\0')).toEqual(['a.ts', 'new.ts', 'dir/x.md']);
  });
});

describe('readConfig', () => {
  it('binds to loopback by default', () => {
    expect(readConfig({}, REPO_ROOT)).toMatchObject({ host: '127.0.0.1', port: 4317, token: null });
  });
  it('refuses a non-loopback host without a strong token', () => {
    expect(() => readConfig({ DASHBOARD_HOST: '0.0.0.0' }, REPO_ROOT)).toThrow(/DASHBOARD_TOKEN/);
    expect(() => readConfig({ DASHBOARD_HOST: '0.0.0.0', DASHBOARD_TOKEN: 'short' }, REPO_ROOT)).toThrow(
      /DASHBOARD_TOKEN/,
    );
    expect(readConfig({ DASHBOARD_HOST: '0.0.0.0', DASHBOARD_TOKEN: 'a-long-enough-token' }, REPO_ROOT).host).toBe(
      '0.0.0.0',
    );
  });
  it('rejects an invalid port', () => {
    expect(() => readConfig({ DASHBOARD_PORT: 'abc' }, REPO_ROOT)).toThrow(/not a port/);
  });
  it('serves reports on the next port unless DASHBOARD_REPORTS_PORT says otherwise', () => {
    expect(readConfig({}, REPO_ROOT).reportsPort).toBe(4318);
    expect(readConfig({ DASHBOARD_REPORTS_PORT: '5000' }, REPO_ROOT).reportsPort).toBe(5000);
    expect(() => readConfig({ DASHBOARD_REPORTS_PORT: '4317' }, REPO_ROOT)).toThrow(/DASHBOARD_REPORTS_PORT/);
    expect(() => readConfig({ DASHBOARD_REPORTS_PORT: 'x' }, REPO_ROOT)).toThrow(/DASHBOARD_REPORTS_PORT/);
  });
});
