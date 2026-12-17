/**
 * Standalone DataSource used by the TypeORM CLI (see the `migration:*` npm
 * scripts). The application itself connects through DatabaseModule.
 */
import 'dotenv/config';
import { DataSource } from 'typeorm';
import { loadConfiguration } from '../config/configuration';
import { buildDataSourceOptions } from './typeorm.options';

export default new DataSource({
  ...buildDataSourceOptions(loadConfiguration().database),
  migrationsRun: false,
});
