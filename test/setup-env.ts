/**
 * Environment for the e2e suite. Set E2E_DATABASE_URL to run it against a real
 * PostgreSQL (e.g. the Docker container from the README); otherwise pg-mem is
 * used and the URL below is only a placeholder.
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://localhost:5432/formify_e2e';
delete process.env.POSTGRES_URL;
process.env.JWT_SECRET = 'e2e-test-secret';
process.env.CORS_ORIGINS = 'http://localhost:4200';
