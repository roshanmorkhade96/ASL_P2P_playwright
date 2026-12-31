// The generated HTML reports (Playwright, Allure single file), served on their own port (DASHBOARD_REPORTS_PORT,
// default: dashboard port + 1). A different port is a different origin: the report's scripts get their own
// localStorage (the Playwright report needs it), but cannot read the dashboard's data or call its API with the
// dashboard's origin. Their GETs to the API are unreadable (no CORS), and writes are refused by the API's same-origin
// JSON check. Read-only: GET and HEAD only, two folders only, no dotfiles, no directory listing.
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { hostGuard, tokenGuard } from './security.ts';

/** Reports may run their own scripts and storage; they may not load anything from outside this machine. */
export const REPORT_CSP =
  "sandbox allow-scripts allow-same-origin allow-popups allow-downloads allow-forms; default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; img-src 'self' data: blob:; connect-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'self'";

export const REPORT_DIRS: Record<string, string> = {
  playwright: 'playwright-report',
  allure: 'allure-report-single',
};

export function createReportsApp(opts: { root: string; host: string; token: string | null }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(hostGuard(opts.host));
  app.use(tokenGuard(opts.token));
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ error: 'Reports are read-only' });
    res.setHeader('Content-Security-Policy', REPORT_CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });
  for (const [name, dir] of Object.entries(REPORT_DIRS))
    app.use(
      `/reports/${name}`,
      express.static(path.join(opts.root, dir), { index: 'index.html', dotfiles: 'deny', redirect: false }),
    );
  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Report not found. Run the tests (or npm run allure:single) to write it.');
  });
  return app;
}
