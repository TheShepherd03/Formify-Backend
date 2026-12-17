import type { IncomingMessage, ServerResponse } from 'http';
import { createApp } from './app.setup';

type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;

let cachedHandler: Promise<RequestListener> | undefined;

async function bootstrapHandler(): Promise<RequestListener> {
  const app = await createApp({ bufferLogs: false });
  await app.init();
  return app.getHttpAdapter().getInstance() as RequestListener;
}

/**
 * Returns the Express request listener of a fully initialised Nest app.
 * The app is created once per serverless instance and reused by every
 * subsequent (warm) invocation; a failed bootstrap is retried next time.
 */
export function getRequestHandler(): Promise<RequestListener> {
  cachedHandler ??= bootstrapHandler().catch((error: unknown) => {
    cachedHandler = undefined;
    throw error;
  });
  return cachedHandler;
}
