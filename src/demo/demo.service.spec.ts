import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { EntityTarget, QueryFailedError } from 'typeorm';
import {
  createMockRepository,
  MockRepository,
} from '../../test/utils/mock-repository';
import { FormField } from '../forms/entities/form-field.entity';
import { FormSubmission } from '../forms/entities/form-submission.entity';
import { Form } from '../forms/entities/form.entity';
import { SubmissionResponse } from '../forms/entities/submission-response.entity';
import { User } from '../users/entities/user.entity';
import { DEMO_EMAIL } from './demo.constants';
import { DemoService } from './demo.service';

const DEMO_ID = '99999999-9999-4999-8999-999999999999';
const now = new Date('2026-12-17T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

type Inserted = Record<string, unknown>;

describe('DemoService', () => {
  let service: DemoService;
  let users: MockRepository<User>;
  let manager: {
    findOne: jest.Mock;
    find: jest.Mock;
    insert: jest.Mock;
    query: jest.Mock;
  };
  let existingForms: Partial<Form>[];
  let newestSubmission: Partial<FormSubmission> | null;

  const demoUser = (overrides: Partial<User> = {}) =>
    ({ id: DEMO_ID, email: DEMO_EMAIL, isDemo: true, ...overrides }) as User;

  const insertedInto = (entity: EntityTarget<unknown>): Inserted[] =>
    manager.insert.mock.calls
      .filter(([target]) => target === entity)
      .flatMap(([, values]: [unknown, Inserted | Inserted[]]) =>
        Array.isArray(values) ? values : [values],
      );

  beforeEach(async () => {
    users = createMockRepository<User>();
    existingForms = [];
    newestSubmission = null;
    manager = {
      findOne: jest.fn((entity: unknown) =>
        Promise.resolve(
          entity === User ? { id: DEMO_ID } : (newestSubmission ?? null),
        ),
      ),
      find: jest.fn(() => Promise.resolve(existingForms)),
      insert: jest.fn(() => Promise.resolve({})),
      query: jest.fn(() => Promise.resolve([])),
    };
    const dataSource = {
      transaction: jest.fn((work: (m: typeof manager) => Promise<unknown>) =>
        work(manager),
      ),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        DemoService,
        { provide: getRepositoryToken(User), useValue: users },
        { provide: getDataSourceToken(), useValue: dataSource },
      ],
    }).compile();
    service = moduleRef.get(DemoService);
  });

  describe('the demo user', () => {
    it('is created on first use with a random, unusable password', async () => {
      users.findOne!.mockResolvedValue(null);
      users.save!.mockImplementation((u: Partial<User>) =>
        Promise.resolve({ ...u, id: DEMO_ID }),
      );

      const user = await service.ensureDemoAccount(now);

      expect(user).toMatchObject({ id: DEMO_ID, email: DEMO_EMAIL });
      const saved = users.save!.mock.calls[0][0] as User;
      expect(saved).toMatchObject({ email: DEMO_EMAIL, isDemo: true });
      expect(saved.password).toMatch(/^\$2[aby]\$10\$/);
      for (const guess of ['', 'demo', 'password', DEMO_EMAIL]) {
        await expect(bcrypt.compare(guess, saved.password)).resolves.toBe(
          false,
        );
      }
    });

    it('gets a different hash every time it is created', async () => {
      users.findOne!.mockResolvedValue(null);
      users.save!.mockImplementation((u: Partial<User>) =>
        Promise.resolve({ ...u, id: DEMO_ID }),
      );
      await service.ensureDemoAccount(now);
      await service.ensureDemoAccount(now);
      const [first, second] = users.save!.mock.calls.map(
        ([u]) => (u as User).password,
      );
      expect(first).not.toBe(second);
    });

    it('is reused when it already exists', async () => {
      users.findOne!.mockResolvedValue(demoUser());
      await expect(service.ensureDemoAccount(now)).resolves.toMatchObject({
        id: DEMO_ID,
      });
      expect(users.save).not.toHaveBeenCalled();
      expect(users.update).not.toHaveBeenCalled();
    });

    it('survives a concurrent request creating it first', async () => {
      users
        .findOne!.mockResolvedValueOnce(null)
        .mockResolvedValueOnce(demoUser());
      users.save!.mockRejectedValue(
        new QueryFailedError(
          'INSERT',
          [],
          Object.assign(new Error('dup'), { code: '23505' }),
        ),
      );

      await expect(service.ensureDemoAccount(now)).resolves.toMatchObject({
        id: DEMO_ID,
      });
    });

    it('rethrows unexpected database errors', async () => {
      users.findOne!.mockResolvedValue(null);
      users.save!.mockRejectedValue(new Error('connection lost'));
      await expect(service.ensureDemoAccount(now)).rejects.toThrow(
        'connection lost',
      );
    });

    it('takes over an ordinary account that registered the reserved email', async () => {
      users.findOne!.mockResolvedValue(demoUser({ isDemo: false }));

      await service.ensureDemoAccount(now);

      const [criteria, changes] = users.update!.mock.calls[0] as [
        object,
        { isDemo: boolean; password: string },
      ];
      expect(criteria).toEqual({ id: DEMO_ID });
      expect(changes.isDemo).toBe(true);
      expect(changes.password).toMatch(/^\$2[aby]\$10\$/);
    });
  });

  describe('sample data', () => {
    beforeEach(() => users.findOne!.mockResolvedValue(demoUser()));

    it('locks the demo user row before seeding', async () => {
      await service.ensureDemoAccount(now);
      expect(manager.findOne).toHaveBeenCalledWith(
        User,
        expect.objectContaining({
          where: { id: DEMO_ID },
          lock: { mode: 'pessimistic_write' },
        }),
      );
    });

    it('seeds all sample forms with fields, submissions and responses', async () => {
      await service.ensureDemoAccount(now);

      const forms = insertedInto(Form);
      expect(forms.map((f) => f.name)).toEqual([
        'Customer Feedback',
        'Event Registration',
        'Job Application',
      ]);
      forms.forEach((f) => expect(f.userId).toBe(DEMO_ID));

      const fields = insertedInto(FormField);
      const submissions = insertedInto(FormSubmission);
      const responses = insertedInto(SubmissionResponse);
      expect(fields.length).toBeGreaterThanOrEqual(15);
      expect(submissions.length).toBeGreaterThanOrEqual(24);

      const fieldIds = new Set(fields.map((f) => f.id));
      const submissionIds = new Set(submissions.map((s) => s.id));
      responses.forEach((r) => {
        expect(fieldIds.has(r.fieldId)).toBe(true);
        expect(submissionIds.has(r.submissionId)).toBe(true);
      });
      const formIds = new Set(forms.map((f) => f.id));
      fields.forEach((f) => expect(formIds.has(f.formId)).toBe(true));
      submissions.forEach((s) => expect(formIds.has(s.formId)).toBe(true));
    });

    it('only re-seeds the sample forms that are missing', async () => {
      existingForms = [
        { id: 'a', name: 'Customer Feedback' },
        { id: 'b', name: 'My own form' },
      ];
      await service.ensureDemoAccount(now);
      expect(insertedInto(Form).map((f) => f.name)).toEqual([
        'Event Registration',
        'Job Application',
      ]);
    });

    it('seeds nothing when every sample form is present', async () => {
      existingForms = [
        { id: 'a', name: 'Customer Feedback' },
        { id: 'b', name: 'Event Registration' },
        { id: 'c', name: 'Job Application' },
      ];
      newestSubmission = { submittedAt: new Date(now.getTime() - 3600_000) };
      await service.ensureDemoAccount(now);
      expect(manager.insert).not.toHaveBeenCalled();
      expect(manager.query).not.toHaveBeenCalled();
    });

    it('moves stale submissions forward by whole days', async () => {
      existingForms = [{ id: 'a', name: 'Customer Feedback' }];
      newestSubmission = {
        submittedAt: new Date(now.getTime() - 10.5 * DAY_MS),
      };
      await service.ensureDemoAccount(now);
      expect(manager.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE "form_submissions"'),
        ['10 days', DEMO_ID],
      );
    });
  });
});
