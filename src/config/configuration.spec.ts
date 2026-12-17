import { DEFAULT_CORS_ORIGINS, loadConfiguration } from './configuration';

const NEON_URL =
  'postgresql://user:pass@ep-example-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require';
const LOCAL_URL = 'postgres://postgres:postgres@localhost:5433/formify';

describe('loadConfiguration', () => {
  it('uses DATABASE_URL and falls back to POSTGRES_URL', () => {
    expect(loadConfiguration({ DATABASE_URL: LOCAL_URL }).database.url).toBe(
      LOCAL_URL,
    );
    expect(loadConfiguration({ POSTGRES_URL: NEON_URL }).database.url).toBe(
      NEON_URL,
    );
  });

  it('requires a database URL', () => {
    expect(() => loadConfiguration({})).toThrow(/DATABASE_URL/);
  });

  it('enables SSL for remote databases only, unless overridden', () => {
    expect(loadConfiguration({ DATABASE_URL: NEON_URL }).database.ssl).toBe(
      true,
    );
    expect(loadConfiguration({ DATABASE_URL: LOCAL_URL }).database.ssl).toBe(
      false,
    );
    expect(
      loadConfiguration({ DATABASE_URL: NEON_URL, DATABASE_SSL: 'false' })
        .database.ssl,
    ).toBe(false);
  });

  it('requires JWT_SECRET in production', () => {
    expect(() =>
      loadConfiguration({ NODE_ENV: 'production', DATABASE_URL: NEON_URL }),
    ).toThrow(/JWT_SECRET/);
    expect(() =>
      loadConfiguration({ VERCEL: '1', DATABASE_URL: NEON_URL }),
    ).toThrow(/JWT_SECRET/);
    expect(
      loadConfiguration({
        NODE_ENV: 'production',
        DATABASE_URL: NEON_URL,
        JWT_SECRET: 'prod-secret',
      }).jwt.secret,
    ).toBe('prod-secret');
  });

  it('allows a development secret outside production', () => {
    expect(
      loadConfiguration({ DATABASE_URL: LOCAL_URL }).jwt.secret,
    ).toBeTruthy();
  });

  it('parses CORS_ORIGINS and defaults to the known frontends', () => {
    expect(loadConfiguration({ DATABASE_URL: LOCAL_URL }).corsOrigins).toEqual(
      DEFAULT_CORS_ORIGINS,
    );
    expect(
      loadConfiguration({
        DATABASE_URL: LOCAL_URL,
        CORS_ORIGINS: ' https://a.example.com/ , http://localhost:4200 ',
      }).corsOrigins,
    ).toEqual(['https://a.example.com', 'http://localhost:4200']);
  });
});
