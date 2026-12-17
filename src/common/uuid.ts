import { isUUID } from 'class-validator';

/**
 * Route ids are not validated as UUIDs up front, so malformed ids behave like
 * unknown ids (404) instead of surfacing a database cast error.
 */
export function isValidId(id: string | undefined | null): id is string {
  return typeof id === 'string' && isUUID(id);
}
