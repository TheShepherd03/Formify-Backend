import * as pg from 'pg';
import type { DataSourceOptions } from 'typeorm';
import { FormField } from '../forms/entities/form-field.entity';
import { FormSubmission } from '../forms/entities/form-submission.entity';
import { Form } from '../forms/entities/form.entity';
import { SubmissionResponse } from '../forms/entities/submission-response.entity';
import { User } from '../users/entities/user.entity';
import { InitialSchema1765929600000 } from './migrations/1765929600000-InitialSchema';
import { AddUserIsDemo1797465600000 } from './migrations/1797465600000-AddUserIsDemo';

/**
 * Entities and migrations are listed explicitly (no glob patterns) so the app
 * also works when bundled into a single serverless function.
 */
export const ENTITIES = [
  User,
  Form,
  FormField,
  FormSubmission,
  SubmissionResponse,
];
export const MIGRATIONS = [
  InitialSchema1765929600000,
  AddUserIsDemo1797465600000,
];

export function buildDataSourceOptions(database: {
  url: string;
  ssl: boolean;
}): DataSourceOptions {
  return {
    type: 'postgres',
    // Passing the driver explicitly lets bundlers trace the `pg` dependency.
    driver: pg,
    url: database.url,
    ssl: database.ssl ? { rejectUnauthorized: true } : false,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsRun: true,
    migrationsTableName: 'typeorm_migrations',
    synchronize: false,
    // gen_random_uuid() is built into PostgreSQL 13+, so no extension is needed.
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    logging: ['error', 'migration'],
    extra: {
      // Serverless instances should hold few connections; Neon pools on its side.
      max: process.env.VERCEL ? 3 : 10,
    },
  };
}
