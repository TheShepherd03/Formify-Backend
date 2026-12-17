import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

// Without E2E_DATABASE_URL the `pg` driver is swapped for in-memory pg-mem.
jest.mock('pg', () =>
  process.env.E2E_DATABASE_URL
    ? jest.requireActual('pg')
    : jest.requireActual<typeof import('./utils/memory-pg')>(
        './utils/memory-pg',
      ).memoryPg,
);

const FORM_KEYS = ['created_at', 'description', 'id', 'name', 'user_id'];
const FIELD_KEYS = [
  'created_at',
  'field_type',
  'form_id',
  'id',
  'label',
  'options',
  'order_number',
  'required',
];
const SUBMISSION_KEYS = ['form_id', 'id', 'submitted_at'];
const RESPONSE_KEYS = [
  'created_at',
  'field_id',
  'id',
  'response',
  'submission_id',
];
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

const keysOf = (value: object) => Object.keys(value).sort();

// pg-mem cannot run TypeORM's schema introspection queries.
const itWithRealDb = process.env.E2E_DATABASE_URL ? it : it.skip;

interface FormBody {
  id: string;
  name: string;
  description: string;
  user_id: string;
}
interface FieldBody {
  id: string;
  label: string;
  field_type: string;
  order_number: number;
  options: string | null;
  required: boolean;
}

/**
 * With a real PostgreSQL, start every run from an empty schema so the
 * migration is exercised too. Only databases named *_e2e or *_test are
 * touched, and the database is created if it does not exist yet.
 */
async function resetRealDatabase(): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) return;

  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  if (!/_(e2e|test)$/.test(name)) {
    throw new Error(
      `Refusing to reset "${name}": E2E_DATABASE_URL must point to a database whose name ends in _e2e or _test.`,
    );
  }

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const server = new DataSource({ type: 'postgres', url: admin.toString() });
  await server.initialize();
  const existing = await server.query<unknown[]>(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [name],
  );
  if (existing.length === 0) {
    await server.query(`CREATE DATABASE "${name}"`);
  }
  await server.destroy();

  const db = new DataSource({ type: 'postgres', url });
  await db.initialize();
  await db.query('DROP SCHEMA IF EXISTS public CASCADE');
  await db.query('CREATE SCHEMA public');
  await db.destroy();
}

describe('Formify API (e2e)', () => {
  let app: INestApplication<App>;
  let http: App;

  const owner = { email: 'owner@example.com', password: 'secret123' };
  const stranger = { email: 'stranger@example.com', password: 'secret123' };
  let ownerToken: string;
  let strangerToken: string;
  let form: FormBody;
  let fields: FieldBody[];
  let submissionId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    await resetRealDatabase();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    http = app.getHttpServer();
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('database', () => {
    it('runs the initial migration on startup', async () => {
      const ds = app.get(DataSource);
      const migrations = await ds.query<{ name: string }[]>(
        'SELECT name FROM typeorm_migrations',
      );
      expect(migrations.map((m) => m.name)).toEqual([
        'InitialSchema1765929600000',
      ]);
    });

    itWithRealDb(
      'leaves no difference between the migrations and the entities',
      async () => {
        const ds = app.get(DataSource);
        const pending = await ds.driver.createSchemaBuilder().log();
        expect(pending.upQueries.map((q) => q.query)).toEqual([]);
      },
    );
  });

  describe('health', () => {
    it('GET /api returns the legacy greeting', () =>
      request(http).get('/api').expect(200).expect('Hello World!'));

    it('GET /api/health checks the database', () =>
      request(http)
        .get('/api/health')
        .expect(200)
        .expect({ status: 'ok', database: 'up' }));
  });

  describe('auth', () => {
    it('signs up a new user', async () => {
      const res = await request(http)
        .post('/api/auth/signup')
        .send(owner)
        .expect(201);
      expect(keysOf(res.body as object)).toEqual(['message', 'token', 'user']);
      expect(res.body).toMatchObject({
        user: { email: owner.email },
        message: 'User registered successfully',
      });
      expect(res.body.user).toEqual({ email: owner.email });
      expect(res.body.token).toEqual(expect.any(String));
    });

    it('rejects a duplicate sign up with 409', () =>
      request(http)
        .post('/api/auth/signup')
        .send(owner)
        .expect(409)
        .expect((res) =>
          expect(res.body.message).toBe('User with this email already exists'),
        ));

    it('validates the sign up body', async () => {
      await request(http)
        .post('/api/auth/signup')
        .send({ email: 'not-an-email', password: '123' })
        .expect(400);
    });

    it('logs in with valid credentials (200)', async () => {
      const res = await request(http)
        .post('/api/auth/login')
        .send(owner)
        .expect(200);
      expect(res.body).toMatchObject({
        user: { email: owner.email },
        message: 'Login successful',
      });
      ownerToken = res.body.token as string;

      const other = await request(http)
        .post('/api/auth/signup')
        .send(stranger)
        .expect(201);
      strangerToken = other.body.token as string;
    });

    it('rejects a wrong password with 401', () =>
      request(http)
        .post('/api/auth/login')
        .send({ ...owner, password: 'wrong-password' })
        .expect(401)
        .expect((res) => expect(res.body.message).toBe('Invalid credentials')));

    it('rejects an unknown email with 401', () =>
      request(http)
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: 'whatever' })
        .expect(401));

    it('GET /api/auth/me returns the token claims', () =>
      request(http)
        .get('/api/auth/me')
        .set(auth(ownerToken))
        .expect(200)
        .expect((res) => {
          expect(keysOf(res.body.user as object)).toEqual(['email', 'sub']);
          expect(res.body.user.email).toBe(owner.email);
        }));

    it('rejects protected routes without a token', () =>
      request(http)
        .get('/api/forms')
        .expect(401)
        .expect((res) =>
          expect(res.body.message).toBe('Authentication failed'),
        ));

    it('rejects protected routes with an invalid token', () =>
      request(http)
        .get('/api/forms')
        .set(auth('not.a.valid.token'))
        .expect(401));
  });

  describe('forms', () => {
    it('creates a form with fields', async () => {
      const res = await request(http)
        .post('/api/forms')
        .set(auth(ownerToken))
        .send({
          name: 'Customer survey',
          description: 'Tell us what you think',
          fields: [
            {
              label: 'Favourite colour',
              field_type: 'radio',
              required: true,
              options: 'Red,Green,Blue',
              order_number: 2,
              placeholder: 'ignored by the API',
            },
            {
              label: 'Your name',
              field_type: 'text',
              required: true,
              options: null,
              order_number: 1,
            },
          ],
        })
        .expect(201);

      expect(keysOf(res.body as object)).toEqual(['fields', 'form']);
      form = res.body.form as FormBody;
      fields = res.body.fields as FieldBody[];
      expect(keysOf(form)).toEqual(FORM_KEYS);
      expect(form).toMatchObject({
        name: 'Customer survey',
        description: 'Tell us what you think',
      });
      expect(fields.map((f) => f.label)).toEqual([
        'Your name',
        'Favourite colour',
      ]);
      fields.forEach((f) => expect(keysOf(f)).toEqual(FIELD_KEYS));
      expect(fields[1]).toMatchObject({
        field_type: 'radio',
        options: 'Red,Green,Blue',
        required: true,
        order_number: 2,
      });
    });

    it('rejects an invalid form body with 400', () =>
      request(http)
        .post('/api/forms')
        .set(auth(ownerToken))
        .send({ description: 'no name' })
        .expect(400));

    it('lists only the caller’s forms', async () => {
      const mine = await request(http)
        .get('/api/forms')
        .set(auth(ownerToken))
        .expect(200);
      expect(mine.body).toHaveLength(1);
      expect(keysOf((mine.body as FormBody[])[0])).toEqual(FORM_KEYS);

      const theirs = await request(http)
        .get('/api/forms')
        .set(auth(strangerToken))
        .expect(200);
      expect(theirs.body).toEqual([]);
    });

    it('returns a single form, its fields and the combined view', async () => {
      const single = await request(http)
        .get(`/api/forms/${form.id}`)
        .set(auth(ownerToken))
        .expect(200);
      expect(single.body).toEqual(form);

      const fieldList = await request(http)
        .get(`/api/forms/${form.id}/fields`)
        .set(auth(ownerToken))
        .expect(200);
      expect(fieldList.body).toEqual(fields);

      const combined = await request(http)
        .get(`/api/forms/${form.id}/with-fields`)
        .set(auth(ownerToken))
        .expect(200);
      expect(combined.body).toEqual({ form, fields });
    });

    it('forbids access to another user’s form (403)', () =>
      request(http)
        .get(`/api/forms/${form.id}`)
        .set(auth(strangerToken))
        .expect(403));

    it('returns 404 for unknown or malformed form ids', async () => {
      await request(http)
        .get(`/api/forms/${UNKNOWN_ID}`)
        .set(auth(ownerToken))
        .expect(404);
      await request(http)
        .get('/api/forms/not-a-uuid')
        .set(auth(ownerToken))
        .expect(404);
    });

    it('updates a form with PATCH', async () => {
      const res = await request(http)
        .patch(`/api/forms/${form.id}`)
        .set(auth(ownerToken))
        .send({ name: 'Customer survey 2026' })
        .expect(200);
      expect(res.body).toEqual({ ...form, name: 'Customer survey 2026' });
      form = res.body as FormBody;
    });

    it('adds, updates and deletes a field', async () => {
      const added = await request(http)
        .post(`/api/forms/${form.id}/fields`)
        .set(auth(ownerToken))
        .send({ label: 'Email', field_type: 'email', order_number: 3 })
        .expect(201);
      expect(keysOf(added.body as object)).toEqual(FIELD_KEYS);
      expect(added.body).toMatchObject({
        form_id: form.id,
        required: false,
        options: null,
      });

      const updated = await request(http)
        .patch(`/api/forms/${form.id}/fields/${added.body.id}`)
        .set(auth(ownerToken))
        .send({ required: true })
        .expect(200);
      expect(updated.body).toMatchObject({ id: added.body.id, required: true });

      await request(http)
        .delete(`/api/forms/${form.id}/fields/${added.body.id}`)
        .set(auth(ownerToken))
        .expect(204);
      await request(http)
        .delete(`/api/forms/${form.id}/fields/${added.body.id}`)
        .set(auth(ownerToken))
        .expect(404);
    });

    it('does not let another user add fields (403)', () =>
      request(http)
        .post(`/api/forms/${form.id}/fields`)
        .set(auth(strangerToken))
        .send({ label: 'Hack', field_type: 'text', order_number: 9 })
        .expect(403));
  });

  describe('public form and submissions', () => {
    it('serves a form publicly without a token', async () => {
      const res = await request(http)
        .get(`/api/forms/${form.id}/public`)
        .expect(200);
      expect(res.body).toEqual({ form, fields });
    });

    it('returns 404 for an unknown public form', () =>
      request(http).get(`/api/forms/${UNKNOWN_ID}/public`).expect(404));

    it('accepts a submission', async () => {
      const res = await request(http)
        .post(`/api/forms/${form.id}/submit`)
        .send({
          form_id: form.id,
          responses: [
            { field_id: fields[0].id, response: 'Ada' },
            { field_id: fields[1].id, response: 'Green' },
          ],
        })
        .expect(201);
      expect(keysOf(res.body as object)).toEqual(SUBMISSION_KEYS);
      expect(res.body.form_id).toBe(form.id);
      submissionId = res.body.id as string;
    });

    it('validates submissions', async () => {
      await request(http)
        .post(`/api/forms/${form.id}/submit`)
        .send({ responses: [] })
        .expect(400)
        .expect((res) =>
          expect(res.body.message).toBe(
            'No valid responses provided in submission',
          ),
        );
      await request(http)
        .post(`/api/forms/${form.id}/submit`)
        .send({ responses: [{ response: 'x' }] })
        .expect(400)
        .expect((res) =>
          expect(res.body.message).toBe(
            'Missing field_id in response at index 0',
          ),
        );
      await request(http)
        .post(`/api/forms/${form.id}/submit`)
        .send({ responses: [{ field_id: fields[0].id }] })
        .expect(400)
        .expect((res) =>
          expect(res.body.message).toBe(
            'Missing response value in response at index 0',
          ),
        );
      await request(http)
        .post(`/api/forms/${form.id}/submit`)
        .send({ responses: [{ field_id: UNKNOWN_ID, response: 'x' }] })
        .expect(400);
      await request(http)
        .post(`/api/forms/${UNKNOWN_ID}/submit`)
        .send({ responses: [{ field_id: fields[0].id, response: 'x' }] })
        .expect(404);
    });

    it('lists submissions for the owner only', async () => {
      const res = await request(http)
        .get(`/api/forms/${form.id}/submissions`)
        .set(auth(ownerToken))
        .expect(200);
      expect(res.body).toHaveLength(1);
      expect(keysOf((res.body as object[])[0])).toEqual(SUBMISSION_KEYS);
      expect(res.body[0].id).toBe(submissionId);

      await request(http)
        .get(`/api/forms/${form.id}/submissions`)
        .set(auth(strangerToken))
        .expect(403);
      await request(http).get(`/api/forms/${form.id}/submissions`).expect(401);
    });

    it('returns a submission with its form and answered fields', async () => {
      const res = await request(http)
        .get(`/api/forms/submissions/${submissionId}`)
        .expect(200);
      const { submission, responses } = res.body as {
        submission: Record<string, unknown>;
        responses: Record<string, unknown>[];
      };
      expect(keysOf(submission)).toEqual([...SUBMISSION_KEYS, 'forms'].sort());
      expect(submission.forms).toEqual(form);
      expect(responses).toHaveLength(2);
      responses.forEach((r) =>
        expect(keysOf(r)).toEqual([...RESPONSE_KEYS, 'form_fields'].sort()),
      );
      expect(responses.map((r) => [r.response, r.form_fields])).toEqual([
        ['Ada', fields[0]],
        ['Green', fields[1]],
      ]);

      await request(http)
        .get(`/api/forms/submissions/${UNKNOWN_ID}`)
        .expect(404);
    });
  });

  describe('users', () => {
    it('returns the profile', async () => {
      const res = await request(http)
        .get('/api/users/profile')
        .set(auth(ownerToken))
        .expect(200);
      expect(keysOf(res.body as object)).toEqual(['created_at', 'email', 'id']);
      expect(res.body.email).toBe(owner.email);
    });

    it('updates the email and rejects one that is taken', async () => {
      await request(http)
        .put('/api/users/profile')
        .set(auth(ownerToken))
        .send({ email: stranger.email })
        .expect(401);

      const res = await request(http)
        .put('/api/users/profile')
        .set(auth(ownerToken))
        .send({ name: 'Owner', email: 'owner2@example.com' })
        .expect(200);
      expect(res.body.email).toBe('owner2@example.com');
      owner.email = 'owner2@example.com';
    });

    it('changes the password', async () => {
      await request(http)
        .post('/api/users/change-password')
        .set(auth(ownerToken))
        .send({ currentPassword: 'wrong-one', newPassword: 'new-secret-1' })
        .expect(401);

      await request(http)
        .post('/api/users/change-password')
        .set(auth(ownerToken))
        .send({ currentPassword: owner.password, newPassword: 'new-secret-1' })
        .expect(201)
        .expect({ message: 'Password updated successfully' });

      await request(http)
        .post('/api/auth/login')
        .send({ email: owner.email, password: 'new-secret-1' })
        .expect(200);
    });

    it('GET /api/users/debug echoes the token user', () =>
      request(http)
        .get('/api/users/debug')
        .set(auth(ownerToken))
        .expect(200)
        .expect((res) => expect(res.body.message).toBe('Auth working')));
  });

  describe('deleting a form', () => {
    it('removes the form and its submissions', async () => {
      await request(http)
        .delete(`/api/forms/${form.id}`)
        .set(auth(strangerToken))
        .expect(403);
      await request(http)
        .delete(`/api/forms/${form.id}`)
        .set(auth(ownerToken))
        .expect(204);
      await request(http)
        .get(`/api/forms/${form.id}`)
        .set(auth(ownerToken))
        .expect(404);
      await request(http)
        .get(`/api/forms/submissions/${submissionId}`)
        .expect(404);
    });
  });
});
