# Formify API

REST API for **Formify**, a dynamic form builder: users sign up, design forms
out of typed fields, share a public link, collect responses and analyse the
submissions. This repository is the backend; the Angular frontend lives in a
separate repository.

**Stack:** NestJS 11 · TypeScript · TypeORM · PostgreSQL · Passport JWT ·
bcrypt · class-validator · Jest + Supertest · deployed on Vercel with Neon
Postgres.

## Architecture

```
src/
├── main.ts               Local HTTP server (port 3000)
├── serverless.ts         Cached Nest bootstrap used by the Vercel function
├── app.setup.ts          Shared HTTP setup: /api prefix, CORS, validation
├── config/               Typed configuration from environment variables
├── database/             TypeORM options, CLI data source, migrations
├── auth/                 Sign-up / login, JWT strategy and guard
├── users/                User entity, profile and password management
├── demo/                 Shared demo account and its sample data
└── forms/                Forms, fields, public submissions
    ├── entities/         Form, FormField, FormSubmission, SubmissionResponse
    ├── dto/              Request validation
    └── forms.serializer.ts  Entity -> API JSON mapping (snake_case)
api/index.ts              Vercel serverless entry point
```

- **Modules** follow the usual Nest layering: controllers handle HTTP,
  services hold the business rules and talk to TypeORM repositories.
- **Data model:** a `User` owns many `Form`s; a form has ordered `FormField`s
  and receives `FormSubmission`s, each made of one `SubmissionResponse` per
  answered field. Deleting a form cascades to its fields and submissions.
- **Schema changes** go through TypeORM migrations (`src/database/migrations`).
  They run automatically on startup (`migrationsRun: true`), so a fresh
  database is ready on the first request. `synchronize` is never used.
- **Authorisation:** JWT bearer tokens (`Authorization: Bearer <token>`).
  Users only see their own forms; users with `is_admin = true` can see all.
- **API shape:** entities use camelCase internally; the JSON contract uses the
  original snake_case column names (`user_id`, `created_at`, ...).

## API

All routes are prefixed with `/api`. Protected routes return `401` without a
valid token, `403` for another user's form and `404` for unknown ids.
Validation errors return `400` with Nest's standard error body
(`{ statusCode, message, error }`).

| Method | Path | Auth | Request body | Response |
| --- | --- | --- | --- | --- |
| GET | `/api` | – | – | `200` `Hello World!` (text) |
| GET | `/api/health` | – | – | `200` `{ status: "ok", database: "up" }` |
| POST | `/api/auth/signup` | – | `{ email, password (min 6) }` | `201` `{ token, user: { email }, message }`; `409` if the email exists or is reserved |
| POST | `/api/auth/login` | – | `{ email, password }` | `200` `{ token, user: { email }, message }`; `401` invalid credentials |
| POST | `/api/auth/demo` | – | – | `200` `{ token, user: { email }, message }` for the shared demo account (see below) |
| GET | `/api/auth/me` | JWT | – | `200` `{ user: { sub, email } }` |
| GET | `/api/users/profile` | JWT | – | `200` `{ id, email, created_at }` |
| PUT | `/api/users/profile` | JWT | `{ email, name? }` | `200` `{ id, email, created_at }`; `409` if the email is taken; `403` for the demo account |
| POST | `/api/users/change-password` | JWT | `{ currentPassword, newPassword (min 8) }` | `201` `{ message }`; `400` wrong current password; `403` for the demo account |
| GET | `/api/users/debug` | JWT | – | `200` `{ message: "Auth working", user: { sub, email } }` |
| GET | `/api/forms` | JWT | – | `200` `FormListItem[]` (newest first) |
| POST | `/api/forms` | JWT | `{ name, description?, fields?: FieldInput[] }` | `201` `{ form: Form, fields: Field[] }` |
| GET | `/api/forms/:id` | JWT | – | `200` `Form` |
| PATCH | `/api/forms/:id` | JWT | `{ name?, description? }` | `200` `Form` |
| DELETE | `/api/forms/:id` | JWT | – | `204` |
| GET | `/api/forms/:id/with-fields` | JWT | – | `200` `{ form: Form, fields: Field[] }` |
| GET | `/api/forms/:id/fields` | JWT | – | `200` `Field[]` (by `order_number`) |
| POST | `/api/forms/:id/fields` | JWT | `FieldInput` | `201` `Field` |
| PATCH | `/api/forms/:id/fields/:fieldId` | JWT | partial `FieldInput` | `200` `Field` |
| DELETE | `/api/forms/:id/fields/:fieldId` | JWT | – | `204` |
| GET | `/api/forms/:id/submissions` | JWT | – | `200` `Submission[]` (newest first) |
| GET | `/api/forms/:id/public` | – | – | `200` `{ form: Form, fields: Field[] }` |
| POST | `/api/forms/:id/submit` | – | `{ responses: [{ field_id, response }] }` | `201` `Submission` |
| GET | `/api/forms/submissions/:id` | – | – | `200` `SubmissionDetail` |

Shapes (timestamps are ISO-8601 strings):

```ts
Form       = { id, name, description, user_id, created_at }
FormListItem = Form & { response_count, last_response_at }
// response_count: number of submissions (0 when none)
// last_response_at: newest submitted_at, or null when there are no submissions
Field      = { id, form_id, label, field_type, required, options, order_number, created_at }
FieldInput = { label, field_type, required?, options?, order_number }
// field_type: text | email | number | checkbox | radio | dropdown | file | date
// options: comma-separated choices for radio / checkbox / dropdown fields
Submission = { id, form_id, submitted_at }
SubmissionDetail = {
  submission: Submission & { forms: Form },
  responses: Array<{ id, submission_id, field_id, response, created_at, form_fields: Field }>
}
```

Notes:

- `POST /api/forms/:id/submit` answers must reference fields of that form
  (`400` otherwise). Non-string answers are stored as text (arrays as JSON).
- `GET /api/forms/submissions/:id` is public on purpose: the respondent's
  confirmation page loads it right after submitting. Submission ids are random
  UUIDs.
- Extra properties in request bodies (for example a field `placeholder`) are
  stripped by the validation pipe.
- To make a user an admin, run
  `UPDATE users SET is_admin = true WHERE email = '...';` against the database.

## Demo account

`POST /api/auth/demo` backs the frontend's **Try the demo** button: it signs
visitors in to one shared account, `demo@formify.app`, without a password.

- The account is created on first use (`users.is_demo = true`). Its password
  is the bcrypt hash of random bytes generated at that moment, so nobody can
  log in to it through `/api/auth/login`; there is no demo password anywhere.
- On each call, any of the three sample forms (Customer Feedback, Event
  Registration, Job Application) that is missing is seeded again, with text,
  email, number, date, radio, dropdown and checkbox fields and 9-14
  submissions spread over the last two weeks. Visitors can create, edit and
  delete forms; deleted samples come back on the next demo login, other forms
  are left alone. When the newest demo submission is more than two days old,
  all of them are moved forward by whole days so the analytics charts stay
  populated.
- Seeding runs in a transaction holding a row lock on the demo user, and the
  unique email index resolves concurrent first-time creation, so simultaneous
  clicks never duplicate anything.
- The demo user cannot change its email or password (`403`), and nobody can
  sign up as, or switch their email to, `demo@formify.app` (`409`).

## Running locally

Prerequisites: Node.js 20+, npm, and Docker (or any PostgreSQL 13+).

```bash
npm install
cp .env.example .env              # defaults match the Docker database below

docker compose up -d db           # PostgreSQL 16 on localhost:5433
# or: docker run -d --name formify-pg -e POSTGRES_PASSWORD=postgres \
#       -e POSTGRES_DB=formify -p 5433:5432 postgres:16

npm run start:dev                 # http://localhost:3000/api, migrations run on start
```

Production build: `npm run build && npm run start:prod`.

### Configuration

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | yes* | – | PostgreSQL connection string |
| `POSTGRES_URL` | – | – | Fallback when `DATABASE_URL` is unset |
| `DATABASE_SSL` | – | auto | `true`/`false`; auto = SSL for any non-local host |
| `JWT_SECRET` | in production | dev-only secret | Token signing key; startup fails without it when `NODE_ENV=production` or on Vercel |
| `JWT_EXPIRES_IN` | – | `7d` | Token lifetime |
| `CORS_ORIGINS` | – | `http://localhost:4200,https://formify-sepia.vercel.app` | Comma-separated allowed origins |
| `PORT` | – | `3000` | Local server port |

\* one of `DATABASE_URL` / `POSTGRES_URL`.

### Migrations

Migrations run automatically on startup. The TypeORM CLI is wired up for
day-to-day work (it reads `.env`):

```bash
npm run migration:show
npm run migration:run
npm run migration:revert
npm run typeorm -- migration:generate src/database/migrations/<Name>
```

Generated migrations must be added to `MIGRATIONS` in
`src/database/typeorm.options.ts` (they are listed explicitly so the app can be
bundled into a single serverless function).

## Tests

```bash
npm test            # unit tests (services with mocked repositories, config, DTOs)
npm run test:e2e    # HTTP tests with Supertest against the full app
npm run lint
npm run build
```

The e2e suite covers sign-up, login, auth failures, form and field CRUD,
access control, the public form, submitting responses, listing submissions,
the submission detail used for analytics, profile and password changes, the
demo account (seeding, idempotency, re-seeding, locked profile) and the Vercel
handler itself.

By default it runs against an in-memory PostgreSQL emulation
([pg-mem](https://github.com/oguimbal/pg-mem)), so it needs no database. To run
it against a real PostgreSQL (which also checks that the migrations match the
entities), point `E2E_DATABASE_URL` at a database whose name ends in `_e2e` or
`_test`; it is created if missing and **wiped on every run**:

```bash
docker compose up -d db
E2E_DATABASE_URL=postgres://postgres:postgres@localhost:5433/formify_e2e npm run test:e2e
```

## Deployment (Vercel + Neon)

The API runs as a single Vercel Function:

- `api/index.ts` exports a `(req, res)` handler. On the first request of a
  function instance it bootstraps the Nest app (Express adapter), runs pending
  migrations and caches the initialised app; warm invocations reuse it.
- `vercel.json` rewrites every path to that function. The original URL is
  preserved, so `/api/...` routes resolve as they do locally. The build step
  runs `npm run build` as a type check; `public/` only holds a `robots.txt`.

Steps:

1. Import the repository in Vercel (framework preset: **Other**; `vercel.json`
   already sets the build command and output directory).
2. Add a Neon Postgres database from the Vercel Marketplace (Storage tab) and
   connect it to the project. Vercel then injects `DATABASE_URL` (pooled) and
   `POSTGRES_URL`.
3. Add environment variables: `JWT_SECRET` (long random string; the function
   refuses to start without it) and, if the frontend is served from another
   domain, `CORS_ORIGINS`.
4. Deploy. The first request creates the schema; check `GET /api/health`.

## License

MIT
