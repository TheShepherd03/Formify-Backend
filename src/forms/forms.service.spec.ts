import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import {
  createMockQueryBuilder,
  createMockRepository,
  MockRepository,
} from '../../test/utils/mock-repository';
import { User } from '../users/entities/user.entity';
import { FieldType, FormField } from './entities/form-field.entity';
import { FormSubmission } from './entities/form-submission.entity';
import { Form } from './entities/form.entity';
import { SubmissionResponse } from './entities/submission-response.entity';
import { FormsService } from './forms.service';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const FORM_ID = '33333333-3333-4333-8333-333333333333';
const FIELD_ID = '44444444-4444-4444-8444-444444444444';
const SUBMISSION_ID = '55555555-5555-4555-8555-555555555555';
const SECOND_FORM_ID = '66666666-6666-4666-8666-666666666666';
const now = new Date('2026-01-01T00:00:00.000Z');

const formEntity = (overrides: Partial<Form> = {}): Form => ({
  id: FORM_ID,
  name: 'Survey',
  description: 'About you',
  userId: OWNER_ID,
  createdAt: now,
  ...overrides,
});

const fieldEntity = (overrides: Partial<FormField> = {}): FormField => ({
  id: FIELD_ID,
  formId: FORM_ID,
  label: 'Name',
  fieldType: 'text',
  required: true,
  options: null,
  orderNumber: 1,
  createdAt: now,
  ...overrides,
});

describe('FormsService', () => {
  let service: FormsService;
  let forms: MockRepository<Form>;
  let fields: MockRepository<FormField>;
  let submissions: MockRepository<FormSubmission>;
  let responses: MockRepository<SubmissionResponse>;
  let users: MockRepository<User>;
  let manager: { create: jest.Mock; save: jest.Mock };

  /** Every user is a regular (non-admin) user unless a test says otherwise. */
  const asUser = (isAdmin = false) =>
    users.findOne!.mockResolvedValue({ id: OWNER_ID, isAdmin });

  beforeEach(async () => {
    forms = createMockRepository<Form>();
    fields = createMockRepository<FormField>();
    submissions = createMockRepository<FormSubmission>();
    responses = createMockRepository<SubmissionResponse>();
    users = createMockRepository<User>();

    let nextId = 0;
    manager = {
      create: jest.fn((_entity: unknown, data: object) => ({ ...data })),
      // Simulates the database filling in generated columns.
      save: jest.fn((entity: object | object[]) => {
        const stamp = (e: object) => ({
          id: `generated-${++nextId}`,
          createdAt: now,
          submittedAt: now,
          ...e,
        });
        return Promise.resolve(
          Array.isArray(entity) ? entity.map(stamp) : stamp(entity),
        );
      }),
    };
    const dataSource = {
      transaction: jest.fn((work: (m: typeof manager) => unknown) =>
        work(manager),
      ),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        FormsService,
        { provide: getRepositoryToken(Form), useValue: forms },
        { provide: getRepositoryToken(FormField), useValue: fields },
        { provide: getRepositoryToken(FormSubmission), useValue: submissions },
        {
          provide: getRepositoryToken(SubmissionResponse),
          useValue: responses,
        },
        { provide: getRepositoryToken(User), useValue: users },
        { provide: getDataSourceToken(), useValue: dataSource },
      ],
    }).compile();

    service = moduleRef.get(FormsService);
  });

  describe('getAllForms', () => {
    it('returns only the caller’s forms, newest first, as snake_case JSON', async () => {
      asUser();
      forms.find!.mockResolvedValue([formEntity()]);
      submissions.createQueryBuilder!.mockReturnValue(createMockQueryBuilder());

      await expect(service.getAllForms(OWNER_ID)).resolves.toEqual([
        {
          id: FORM_ID,
          name: 'Survey',
          description: 'About you',
          user_id: OWNER_ID,
          created_at: now,
          response_count: 0,
          last_response_at: null,
        },
      ]);
      expect(forms.find).toHaveBeenCalledWith({
        where: { userId: OWNER_ID },
        order: { createdAt: 'DESC' },
      });
    });

    it('adds response counts and latest response times from one aggregate query', async () => {
      asUser();
      const empty = formEntity({ id: SECOND_FORM_ID, name: 'Empty' });
      forms.find!.mockResolvedValue([empty, formEntity()]);
      // The pg driver returns COUNT(*) (a bigint) as a string.
      const builder = createMockQueryBuilder([
        {
          form_id: FORM_ID,
          count: '3',
          last_submitted_at: new Date('2026-01-03T10:00:00.000Z'),
        },
      ]);
      submissions.createQueryBuilder!.mockReturnValue(builder);

      const result = await service.getAllForms(OWNER_ID);

      expect(result).toEqual([
        expect.objectContaining({
          id: SECOND_FORM_ID,
          response_count: 0,
          last_response_at: null,
        }),
        expect.objectContaining({
          id: FORM_ID,
          response_count: 3,
          last_response_at: '2026-01-03T10:00:00.000Z',
        }),
      ]);
      expect(submissions.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(builder.where).toHaveBeenCalledWith(
        'submission.formId IN (:...formIds)',
        { formIds: [SECOND_FORM_ID, FORM_ID] },
      );
      expect(builder.groupBy).toHaveBeenCalledWith('submission.formId');
      expect(submissions.find).not.toHaveBeenCalled();
    });

    it('accepts numeric counts and text timestamps from other drivers', async () => {
      asUser();
      forms.find!.mockResolvedValue([formEntity()]);
      submissions.createQueryBuilder!.mockReturnValue(
        createMockQueryBuilder([
          {
            form_id: FORM_ID,
            count: 2,
            last_submitted_at: '2026-01-02 08:30:00.123456+00',
          },
        ]),
      );

      await expect(service.getAllForms(OWNER_ID)).resolves.toEqual([
        expect.objectContaining({
          response_count: 2,
          last_response_at: '2026-01-02T08:30:00.123Z',
        }),
      ]);
    });

    it('returns every form for an admin', async () => {
      asUser(true);
      forms.find!.mockResolvedValue([
        formEntity(),
        formEntity({ id: SECOND_FORM_ID, userId: OTHER_ID }),
      ]);
      const builder = createMockQueryBuilder([
        { form_id: SECOND_FORM_ID, count: '1', last_submitted_at: now },
      ]);
      submissions.createQueryBuilder!.mockReturnValue(builder);

      const result = await service.getAllForms(OWNER_ID);
      expect(forms.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} }),
      );
      expect(builder.where).toHaveBeenCalledWith(expect.any(String), {
        formIds: [FORM_ID, SECOND_FORM_ID],
      });
      expect(result.map((f) => [f.user_id, f.response_count])).toEqual([
        [OWNER_ID, 0],
        [OTHER_ID, 1],
      ]);
    });

    it('skips the statistics query when there are no forms', async () => {
      asUser();
      forms.find!.mockResolvedValue([]);

      await expect(service.getAllForms(OWNER_ID)).resolves.toEqual([]);
      expect(submissions.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('rejects a token whose user no longer exists', async () => {
      users.findOne!.mockResolvedValue(null);
      await expect(service.getAllForms(OWNER_ID)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });

  describe('access control', () => {
    it('allows the owner', async () => {
      asUser();
      forms.findOne!.mockResolvedValue(formEntity());
      await expect(service.getForm(FORM_ID, OWNER_ID)).resolves.toMatchObject({
        id: FORM_ID,
      });
    });

    it('forbids other users', async () => {
      asUser();
      forms.findOne!.mockResolvedValue(formEntity({ userId: OTHER_ID }));
      await expect(service.getForm(FORM_ID, OWNER_ID)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('lets admins open any form', async () => {
      asUser(true);
      forms.findOne!.mockResolvedValue(formEntity({ userId: OTHER_ID }));
      await expect(service.getForm(FORM_ID, OWNER_ID)).resolves.toMatchObject({
        user_id: OTHER_ID,
      });
    });

    it('returns 404 for unknown and malformed ids', async () => {
      asUser();
      forms.findOne!.mockResolvedValue(null);
      await expect(service.getForm(FORM_ID, OWNER_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(
        service.getForm('not-a-uuid', OWNER_ID),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(forms.findOne).toHaveBeenCalledTimes(1);
    });
  });

  describe('createForm', () => {
    it('creates the form and its fields in one transaction', async () => {
      const result = await service.createForm(
        {
          name: 'Survey',
          fields: [
            {
              label: 'Colour',
              field_type: FieldType.RADIO,
              options: 'Red,Blue',
              order_number: 2,
            },
            { label: 'Name', field_type: FieldType.TEXT, order_number: 1 },
          ],
        },
        OWNER_ID,
      );

      expect(manager.create).toHaveBeenCalledWith(Form, {
        name: 'Survey',
        description: '',
        userId: OWNER_ID,
      });
      expect(result.form).toMatchObject({
        name: 'Survey',
        description: '',
        user_id: OWNER_ID,
      });
      expect(result.fields).toEqual([
        expect.objectContaining({
          label: 'Name',
          field_type: 'text',
          required: false,
          options: null,
          order_number: 1,
          form_id: result.form.id,
        }),
        expect.objectContaining({
          label: 'Colour',
          options: 'Red,Blue',
          order_number: 2,
        }),
      ]);
    });
  });

  describe('fields', () => {
    beforeEach(() => {
      asUser();
      forms.findOne!.mockResolvedValue(formEntity());
    });

    it('adds a field to an accessible form', async () => {
      fields.save!.mockImplementation((f: Partial<FormField>) =>
        Promise.resolve({ ...f, id: FIELD_ID, createdAt: now }),
      );

      await expect(
        service.addFieldToForm(
          FORM_ID,
          { label: 'Email', field_type: FieldType.EMAIL, order_number: 3 },
          OWNER_ID,
        ),
      ).resolves.toEqual({
        id: FIELD_ID,
        form_id: FORM_ID,
        label: 'Email',
        field_type: 'email',
        required: false,
        options: null,
        order_number: 3,
        created_at: now,
      });
    });

    it('updates only the provided properties', async () => {
      fields.findOne!.mockResolvedValue(fieldEntity());

      const result = await service.updateField(
        FORM_ID,
        FIELD_ID,
        { required: false },
        OWNER_ID,
      );
      expect(result).toMatchObject({ label: 'Name', required: false });
    });

    it('deletes a field that belongs to the form', async () => {
      fields.findOne!.mockResolvedValue(fieldEntity());
      await service.deleteField(FORM_ID, FIELD_ID, OWNER_ID);
      expect(fields.delete).toHaveBeenCalledWith({ id: FIELD_ID });
    });

    it('returns 404 when the field is not part of the form', async () => {
      fields.findOne!.mockResolvedValue(null);
      await expect(
        service.deleteField(FORM_ID, FIELD_ID, OWNER_ID),
      ).rejects.toThrow(
        `Field with ID ${FIELD_ID} not found in form ${FORM_ID}`,
      );
      expect(fields.delete).not.toHaveBeenCalled();
    });
  });

  describe('submitPublicForm', () => {
    beforeEach(() => {
      forms.findOne!.mockResolvedValue(formEntity());
    });

    it('stores the submission and its responses', async () => {
      fields.find!.mockResolvedValue([{ id: FIELD_ID }]);

      const result = await service.submitPublicForm(FORM_ID, {
        responses: [{ field_id: FIELD_ID, response: 'Ada' }],
      });

      expect(result).toEqual({
        id: expect.any(String),
        form_id: FORM_ID,
        submitted_at: now,
      });
      expect(manager.save).toHaveBeenLastCalledWith([
        { submissionId: result.id, fieldId: FIELD_ID, response: 'Ada' },
      ]);
    });

    it('rejects answers to fields of another form', async () => {
      fields.find!.mockResolvedValue([]);

      await expect(
        service.submitPublicForm(FORM_ID, {
          responses: [{ field_id: FIELD_ID, response: 'Ada' }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('returns 404 for an unknown form', async () => {
      forms.findOne!.mockResolvedValue(null);
      await expect(
        service.submitPublicForm(FORM_ID, {
          responses: [{ field_id: FIELD_ID, response: 'Ada' }],
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('submissions', () => {
    it('lists the submissions of an owned form', async () => {
      asUser();
      forms.findOne!.mockResolvedValue(formEntity());
      submissions.find!.mockResolvedValue([
        { id: SUBMISSION_ID, formId: FORM_ID, submittedAt: now },
      ]);

      await expect(
        service.getFormSubmissions(FORM_ID, OWNER_ID),
      ).resolves.toEqual([
        { id: SUBMISSION_ID, form_id: FORM_ID, submitted_at: now },
      ]);
    });

    it('returns a submission with the embedded form and fields', async () => {
      submissions.findOne!.mockResolvedValue({
        id: SUBMISSION_ID,
        formId: FORM_ID,
        submittedAt: now,
        form: formEntity(),
      });
      responses.find!.mockResolvedValue([
        {
          id: 'response-1',
          submissionId: SUBMISSION_ID,
          fieldId: FIELD_ID,
          response: 'Ada',
          createdAt: now,
          field: fieldEntity(),
        },
      ]);

      const result = await service.getPublicSubmission(SUBMISSION_ID);
      expect(result.submission).toEqual({
        id: SUBMISSION_ID,
        form_id: FORM_ID,
        submitted_at: now,
        forms: expect.objectContaining({ id: FORM_ID, user_id: OWNER_ID }),
      });
      expect(result.responses).toEqual([
        {
          id: 'response-1',
          submission_id: SUBMISSION_ID,
          field_id: FIELD_ID,
          response: 'Ada',
          created_at: now,
          form_fields: expect.objectContaining({ id: FIELD_ID, label: 'Name' }),
        },
      ]);
    });

    it('returns 404 for an unknown submission', async () => {
      submissions.findOne!.mockResolvedValue(null);
      await expect(
        service.getPublicSubmission(SUBMISSION_ID),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
