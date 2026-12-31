-- Application URL per requirement: the build the requirement is tested against (http/https, no credentials).
-- Agent runs, quality runs and test runs the dashboard starts for the requirement get it as BASE_URL; empty = the
-- BASE_URL from .env, as before. Additive only: existing rows keep NULL.

ALTER TABLE requirement ADD COLUMN app_url TEXT;
