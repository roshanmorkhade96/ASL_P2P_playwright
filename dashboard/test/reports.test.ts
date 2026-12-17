import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPORT_CSP, createReportsApp } from '../server/reports-app.ts';
import { tempRepo } from './helpers.ts';

function send(
  port: number,
  path: string,
  { method = 'GET', host = `127.0.0.1:${port}` } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: { host } }, (res) => {
      let text = '';
      res.on('data', (c: Buffer) => (text += c.toString()));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('reports server', () => {
  let server: http.Server;
  const port = () => (server.address() as AddressInfo).port;
  beforeAll(async () => {
    const root = tempRepo({
      'playwright-report/index.html': '<html><script>localStorage.x = 1</script></html>',
      'playwright-report/.secret': 'hidden',
      '.env': 'JIRA_API_TOKEN=x',
    });
    server = createReportsApp({ root, host: '127.0.0.1', token: null }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it('serves the Playwright report with its own storage but nothing from outside', async () => {
    const res = await send(port(), '/reports/playwright/index.html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('localStorage');
    expect(res.headers['content-security-policy']).toBe(REPORT_CSP);
    expect(REPORT_CSP).toContain('allow-same-origin');
    expect(REPORT_CSP).toContain("frame-ancestors 'none'");
    expect(REPORT_CSP).not.toMatch(/https?:/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('is read-only', async () => {
    expect((await send(port(), '/reports/playwright/index.html', { method: 'POST' })).status).toBe(405);
    expect((await send(port(), '/reports/playwright/index.html', { method: 'DELETE' })).status).toBe(405);
  });

  it('refuses other host names', async () => {
    expect((await send(port(), '/reports/playwright/index.html', { host: 'evil.example' })).status).toBe(403);
  });

  it('serves only the two report folders, without dotfiles', async () => {
    expect((await send(port(), '/reports/playwright/.secret')).status).not.toBe(200);
    expect((await send(port(), '/reports/playwright/../.env')).status).toBe(404);
    expect((await send(port(), '/reports/playwright/%2e%2e/.env')).status).not.toBe(200);
    expect((await send(port(), '/.env')).status).toBe(404);
    const missing = await send(port(), '/reports/allure/index.html');
    expect(missing.status).toBe(404);
    expect(missing.text).toMatch(/Report not found/);
  });
});
