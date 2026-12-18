-- v2 Phase 7: what a run really executed on. One row per run and browser project, from the
-- allure-results/qa-runtime.<project>.<worker>.json files the framework's runtime fixture writes (local runs and CI
-- artifacts). Nothing here is guessed: a run without those files has no rows, and the dashboard shows "Unknown".
CREATE TABLE run_runtime (
  run_id             TEXT NOT NULL REFERENCES test_run (run_id) ON DELETE CASCADE,
  project            TEXT NOT NULL,
  browser_name       TEXT,                 -- chromium | firefox | webkit
  browser_version    TEXT,                 -- browser.version() during the run
  channel            TEXT,
  playwright_version TEXT,
  node_version       TEXT,
  os                 TEXT,
  viewport           TEXT,                 -- <width>x<height>
  is_mobile          INTEGER,
  device_scale_factor REAL,
  environment        TEXT,
  base_url           TEXT,
  app_version        TEXT,                 -- the application's "Release x.y.z"
  captured_at        TEXT,
  PRIMARY KEY (run_id, project)
);
