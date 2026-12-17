import { randomUUID } from 'crypto';
import { DataType, newDb } from 'pg-mem';

/**
 * In-memory PostgreSQL (pg-mem) exposed through a `pg`-compatible API. Used by
 * the e2e suite when no real database is configured via E2E_DATABASE_URL.
 */
export const memoryDb = newDb({ autoCreateForeignKeyIndices: true });

memoryDb.public.registerFunction({
  name: 'current_database',
  implementation: () => 'formify_e2e',
});
memoryDb.public.registerFunction({
  name: 'version',
  implementation: () => 'PostgreSQL 16.0 (pg-mem)',
});
memoryDb.public.registerFunction({
  name: 'gen_random_uuid',
  returns: DataType.uuid,
  implementation: randomUUID,
  impure: true,
});

export const memoryPg: unknown = memoryDb.adapters.createPg();
