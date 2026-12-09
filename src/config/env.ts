import dotenv from 'dotenv';

/**
 * Loads settings for the target environment. `TEST_ENV=qa npm test` reads `.env.qa` first, then `.env`
 * (values already set in the shell or CI win over both). Without TEST_ENV only `.env` is read.
 */
export const testEnv = process.env.TEST_ENV;

dotenv.config({ path: [testEnv && `.env.${testEnv}`, '.env'].filter((p): p is string => !!p), quiet: true });
