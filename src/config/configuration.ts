export const DEFAULT_CORS_ORIGINS = [
  'http://localhost:4200',
  'https://formify-sepia.vercel.app',
];

const DEV_JWT_SECRET = 'formify-local-development-secret';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  database: {
    url: string;
    ssl: boolean;
  };
  jwt: {
    secret: string;
    expiresIn: string;
  };
  corsOrigins: string[];
}

function isLocalDatabase(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
  } catch {
    return false;
  }
}

function parseList(value: string | undefined, fallback: string[]): string[] {
  const items = (value ?? '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return items.length > 0 ? items : fallback;
}

/**
 * Builds the typed application configuration from environment variables and
 * fails fast when something required is missing.
 */
export function loadConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const nodeEnv = env.NODE_ENV ?? 'development';
  // Any Vercel deployment (production or preview) counts as production here.
  const isProduction = nodeEnv === 'production' || Boolean(env.VERCEL);

  const databaseUrl = env.DATABASE_URL || env.POSTGRES_URL;
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL (or POSTGRES_URL) must be set to a PostgreSQL connection string.',
    );
  }

  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret && isProduction) {
    throw new Error(
      'JWT_SECRET must be set in production (NODE_ENV=production or on Vercel).',
    );
  }

  const sslOverride = env.DATABASE_SSL?.toLowerCase();
  const ssl =
    sslOverride === 'true'
      ? true
      : sslOverride === 'false'
        ? false
        : !isLocalDatabase(databaseUrl);

  return {
    nodeEnv,
    port: env.PORT ? parseInt(env.PORT, 10) : 3000,
    database: { url: databaseUrl, ssl },
    jwt: {
      secret: jwtSecret || DEV_JWT_SECRET,
      expiresIn: env.JWT_EXPIRES_IN || '7d',
    },
    corsOrigins: parseList(env.CORS_ORIGINS, DEFAULT_CORS_ORIGINS),
  };
}

export default () => loadConfiguration();
