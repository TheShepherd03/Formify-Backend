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
const FORM_LIST_KEYS = [
  ...FORM_KEYS,
  'last_response_at',
  'response_count',
].sort();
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
interface FormListItemBody extends FormBody {
  response_count: number;
  last_response_at: string | null;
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
    it('runs the migrations on startup', async () => {
      const ds = app.get(DataSource);
      const migrations = await ds.query<{ name: string }[]>(
        'SELECT name FROM typeorm_migrations',
      );
      expect(migrations.map((m) => m.name)).toEqual([
        'InitialSchema1765929600000',
        'AddUserIsDemo1797465600000',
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

    it('reserves the demo account email', () =>
      request(http)
        .post('/api/auth/signup')
        .send({ email: 'Demo@Formify.app', password: 'secret123' })
        .expect(409)
        .expect((res) =>
          expect(res.body.message).toBe('This email address is reserved'),
        ));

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
      const [listed] = mine.body as FormListItemBody[];
      expect(keysOf(listed)).toEqual(FORM_LIST_KEYS);
      expect(listed).toEqual({
        ...form,
        response_count: 0,
        last_response_at: null,
      });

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

    it('lists each form with its response count and latest response time', async () => {
      const submit = (formId: string, fieldId: string) =>
        request(http)
          .post(`/api/forms/${formId}/submit`)
          .send({ responses: [{ field_id: fieldId, response: 'x' }] })
          .expect(201);
      await submit(form.id, fields[0].id);
      await submit(form.id, fields[0].id);

      const empty = await request(http)
        .post('/api/forms')
        .set(auth(ownerToken))
        .send({ name: 'Not shared yet' })
        .expect(201);
      const theirs = await request(http)
        .post('/api/forms')
        .set(auth(strangerToken))
        .send({
          name: 'Stranger form',
          fields: [{ label: 'Q', field_type: 'text', order_number: 1 }],
        })
        .expect(201);
      const theirForm = theirs.body.form as FormBody;
      const [theirField] = theirs.body.fields as FieldBody[];
      await submit(theirForm.id, theirField.id);

      const subs = await request(http)
        .get(`/api/forms/${form.id}/submissions`)
        .set(auth(ownerToken))
        .expect(200);
      const times = (subs.body as { submitted_at: string }[]).map(
        (s) => s.submitted_at,
      );
      expect(times).toHaveLength(3);
      const latest = new Date(
        Math.max(...times.map((t) => new Date(t).getTime())),
      ).toISOString();

      const mine = (
        await request(http).get('/api/forms').set(auth(ownerToken)).expect(200)
      ).body as FormListItemBody[];
      mine.forEach((f) => expect(keysOf(f)).toEqual(FORM_LIST_KEYS));
      expect(mine).toEqual([
        {
          ...empty.body.form,
          response_count: 0,
          last_response_at: null,
        },
        { ...form, response_count: 3, last_response_at: latest },
      ]);
      expect(latest).toBe(times[0]);

      const strangers = (
        await request(http)
          .get('/api/forms')
          .set(auth(strangerToken))
          .expect(200)
      ).body as FormListItemBody[];
      expect(strangers).toHaveLength(1);
      expect(strangers[0]).toMatchObject({
        id: theirForm.id,
        response_count: 1,
        last_response_at: expect.any(String),
      });

      await request(http)
        .delete(`/api/forms/${empty.body.form.id}`)
        .set(auth(ownerToken))
        .expect(204);
      await request(http)
        .delete(`/api/forms/${theirForm.id}`)
        .set(auth(strangerToken))
        .expect(204);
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
        .expect(409);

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
        .expect(400);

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
  describe('demo account', () => {
    const DEMO_EMAIL = 'demo@formify.app';
    const SAMPLE_FORMS = [
      'Customer Feedback',
      'Event Registration',
      'Job Application',
    ];
    let demoToken: string;

    const demoLogin = () => request(http).post('/api/auth/demo').expect(200);
    const listForms = async (token: string) =>
      (await request(http).get('/api/forms').set(auth(token)).expect(200))
        .body as FormListItemBody[];

    it('signs in to the demo account like /auth/login does', async () => {
      const res = await demoLogin();
      expect(keysOf(res.body as object)).toEqual(['message', 'token', 'user']);
      expect(res.body.user).toEqual({ email: DEMO_EMAIL });
      expect(res.body.message).toEqual(expect.any(String));
      demoToken = res.body.token as string;

      const me = await request(http)
        .get('/api/auth/me')
        .set(auth(demoToken))
        .expect(200);
      expect(me.body.user.email).toBe(DEMO_EMAIL);
    });

    it('stores an unguessable bcrypt hash and flags the user', async () => {
      const ds = app.get(DataSource);
      const [row] = await ds.query<{ password: string; is_demo: boolean }[]>(
        'SELECT password, is_demo FROM users WHERE email = $1',
        [DEMO_EMAIL],
      );
      expect(row.is_demo).toBe(true);
      expect(row.password).toMatch(/^\$2[aby]\$\d{2}\$.{53}$/);

      await request(http)
        .post('/api/auth/login')
        .send({ email: DEMO_EMAIL, password: 'demo' })
        .expect(401);
    });

    it('seeds realistic sample forms with fields and submissions', async () => {
      const forms = await listForms(demoToken);
      expect(forms.map((f) => f.name).sort()).toEqual(SAMPLE_FORMS);

      const usedTypes = new Set<string>();
      const days = new Set<string>();
      for (const form of forms) {
        const withFields = await request(http)
          .get(`/api/forms/${form.id}/with-fields`)
          .set(auth(demoToken))
          .expect(200);
        const formFields = withFields.body.fields as FieldBody[];
        expect(formFields.length).toBeGreaterThanOrEqual(5);
        formFields.forEach((f) => usedTypes.add(f.field_type));

        const subs = await request(http)
          .get(`/api/forms/${form.id}/submissions`)
          .set(auth(demoToken))
          .expect(200);
        const list = subs.body as { id: string; submitted_at: string }[];
        expect(list.length).toBeGreaterThanOrEqual(8);
        expect(list.length).toBeLessThanOrEqual(15);
        expect(form.response_count).toBe(list.length);
        expect(form.last_response_at).toBe(list[0].submitted_at);
        list.forEach((s) => {
          expect(new Date(s.submitted_at).getTime()).toBeLessThanOrEqual(
            Date.now(),
          );
          days.add(s.submitted_at.slice(0, 10));
        });

        // The analytics page reads each submission's answers.
        const detail = await request(http)
          .get(`/api/forms/submissions/${list[0].id}`)
          .expect(200);
        expect(detail.body.submission.forms.id).toBe(form.id);
        expect(detail.body.responses.length).toBeGreaterThanOrEqual(4);
      }
      expect([...usedTypes].sort()).toEqual([
        'checkbox',
        'date',
        'dropdown',
        'email',
        'number',
        'radio',
        'text',
      ]);
      expect(days.size).toBeGreaterThanOrEqual(5);
    });

    it('is idempotent, also under concurrent requests', async () => {
      const before = await listForms(demoToken);
      const results = await Promise.all([demoLogin(), demoLogin()]);
      results.forEach((res) =>
        expect(res.body.user).toEqual({ email: DEMO_EMAIL }),
      );

      const after = await listForms(demoToken);
      expect(after.map((f) => f.id).sort()).toEqual(
        before.map((f) => f.id).sort(),
      );
      const ds = app.get(DataSource);
      const users = await ds.query<unknown[]>(
        'SELECT id FROM users WHERE email = $1',
        [DEMO_EMAIL],
      );
      expect(users).toHaveLength(1);
    });

    it('lets the demo user manage forms and re-seeds only deleted samples', async () => {
      const own = await request(http)
        .post('/api/forms')
        .set(auth(demoToken))
        .send({ name: 'My own form', fields: [] })
        .expect(201);
      const forms = await listForms(demoToken);
      const feedback = forms.find((f) => f.name === 'Customer Feedback')!;
      const kept = forms.filter((f) => f.id !== feedback.id);

      await request(http)
        .delete(`/api/forms/${feedback.id}`)
        .set(auth(demoToken))
        .expect(204);
      await demoLogin();

      const after = await listForms(demoToken);
      expect(after).toHaveLength(forms.length);
      expect(after.map((f) => f.id)).toEqual(
        expect.arrayContaining(kept.map((f) => f.id)),
      );
      expect(after.map((f) => f.id)).toContain(own.body.form.id);
      const reseeded = after.find((f) => f.name === 'Customer Feedback')!;
      expect(reseeded.id).not.toBe(feedback.id);
    });

    it('forbids changing the demo email or password (403)', async () => {
      await request(http)
        .put('/api/users/profile')
        .set(auth(demoToken))
        .send({ email: 'mine@example.com' })
        .expect(403)
        .expect((res) =>
          expect(res.body.message).toMatch(/demo account cannot change/i),
        );
      await request(http)
        .post('/api/users/change-password')
        .set(auth(demoToken))
        .send({ currentPassword: 'anything', newPassword: 'new-secret-1' })
        .expect(403)
        .expect((res) =>
          expect(res.body.message).toMatch(/demo account cannot change/i),
        );

      const profile = await request(http)
        .get('/api/users/profile')
        .set(auth(demoToken))
        .expect(200);
      expect(profile.body.email).toBe(DEMO_EMAIL);
    });

    it('moves stale sample submissions back into the recent past', async () => {
      const ds = app.get(DataSource);
      await ds.query(
        `UPDATE form_submissions SET submitted_at = submitted_at - $1::interval
         WHERE form_id IN (SELECT f.id FROM forms f JOIN users u ON u.id = f.user_id WHERE u.email = $2)`,
        ['45 days', DEMO_EMAIL],
      );
      await demoLogin();

      const rows = await ds.query<{ submitted_at: Date }[]>(
        `SELECT s.submitted_at FROM form_submissions s
         JOIN forms f ON f.id = s.form_id JOIN users u ON u.id = f.user_id
         WHERE u.email = $1`,
        [DEMO_EMAIL],
      );
      const times = rows.map((r) => new Date(r.submitted_at).getTime());
      const day = 24 * 60 * 60 * 1000;
      expect(Math.max(...times)).toBeGreaterThan(Date.now() - 2 * day);
      expect(Math.max(...times)).toBeLessThanOrEqual(Date.now());
      expect(Math.min(...times)).toBeGreaterThan(Date.now() - 15 * day);
    });

    it('does not let other users take the demo email or see demo forms', async () => {
      await request(http)
        .put('/api/users/profile')
        .set(auth(strangerToken))
        .send({ email: DEMO_EMAIL })
        .expect(409);
      expect(await listForms(strangerToken)).toEqual([]);
    });
  });
});
