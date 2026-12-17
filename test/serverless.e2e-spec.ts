import * as request from 'supertest';
import handler from '../api/index';

jest.mock('pg', () =>
  process.env.E2E_DATABASE_URL
    ? jest.requireActual('pg')
    : jest.requireActual<typeof import('./utils/memory-pg')>(
        './utils/memory-pg',
      ).memoryPg,
);

/**
 * Exercises the Vercel entry point (api/index.ts) exactly as the platform
 * calls it: a plain (req, res) function, invoked once per request.
 */
describe('Vercel handler (e2e)', () => {
  it('serves routes under the /api prefix', async () => {
    await request(handler).get('/api').expect(200).expect('Hello World!');
    await request(handler)
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok', database: 'up' });
  });

  it('applies validation and auth like the local server', async () => {
    await request(handler)
      .post('/api/auth/signup')
      .send({ email: 'bad', password: '1' })
      .expect(400);
    await request(handler).get('/api/forms').expect(401);
    await request(handler).get('/nope').expect(404);
  });

  it('allows configured CORS origins only', async () => {
    const allowed = await request(handler)
      .options('/api/forms')
      .set('Origin', 'http://localhost:4200')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'http://localhost:4200',
    );

    const blocked = await request(handler)
      .options('/api/forms')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
