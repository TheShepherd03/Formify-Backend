import type { IncomingMessage, ServerResponse } from 'http';
import { getRequestHandler } from '../src/serverless';

/**
 * Vercel serverless entry point. vercel.json rewrites every path to this
 * function; the original URL (e.g. /api/forms) is preserved, so Nest's
 * `api` global prefix routes it as usual.
 */
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const requestHandler = await getRequestHandler();
  requestHandler(req, res);
}
