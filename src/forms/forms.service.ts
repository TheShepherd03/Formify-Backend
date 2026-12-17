import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { isValidId } from '../common/uuid';
import { User } from '../users/entities/user.entity';
import { CreateFormFieldDto } from './dto/create-form-field.dto';
import { CreateFormDto } from './dto/create-form.dto';
import { SubmitFormDto } from './dto/submit-form.dto';
import { UpdateFormFieldDto } from './dto/update-form-field.dto';
import { UpdateFormDto } from './dto/update-form.dto';
import { FormField } from './entities/form-field.entity';
import { FormSubmission } from './entities/form-submission.entity';
import { Form } from './entities/form.entity';
import { SubmissionResponse } from './entities/submission-response.entity';
import {
  FormFieldJson,
  FormJson,
  FormListItemJson,
  FormSubmissionStats,
  FormWithFieldsJson,
  SubmissionDetailJson,
  SubmissionJson,
  toFieldJson,
  toFormJson,
  toFormListItemJson,
  toResponseJson,
  toSubmissionJson,
} from './forms.serializer';

const FIELD_ORDER = { orderNumber: 'ASC', createdAt: 'ASC' } as const;

@Injectable()
export class FormsService {
  constructor(
    @InjectRepository(Form) private readonly forms: Repository<Form>,
    @InjectRepository(FormField)
    private readonly fields: Repository<FormField>,
    @InjectRepository(FormSubmission)
    private readonly submissions: Repository<FormSubmission>,
    @InjectRepository(SubmissionResponse)
    private readonly responses: Repository<SubmissionResponse>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  // ---------------------------------------------------------------------------
  // Forms (owner or admin)
  // ---------------------------------------------------------------------------

  async getAllForms(userId: string): Promise<FormListItemJson[]> {
    const isAdmin = await this.isAdmin(userId);
    const forms = await this.forms.find({
      where: isAdmin ? {} : { userId },
      order: { createdAt: 'DESC' },
    });
    const stats = await this.submissionStats(forms.map((form) => form.id));
    return forms.map((form) => toFormListItemJson(form, stats.get(form.id)));
  }

  async getForm(id: string, userId: string): Promise<FormJson> {
    return toFormJson(await this.findAccessibleForm(id, userId));
  }

  async createForm(
    dto: CreateFormDto,
    userId: string,
  ): Promise<FormWithFieldsJson> {
    return this.dataSource.transaction(async (manager) => {
      const form = await manager.save(
        manager.create(Form, {
          name: dto.name,
          description: dto.description ?? '',
          userId,
        }),
      );

      const fields = await manager.save(
        (dto.fields ?? []).map((field) =>
          manager.create(FormField, this.fieldFromDto(form.id, field)),
        ),
      );

      return {
        form: toFormJson(form),
        fields: fields.sort(byFieldOrder).map(toFieldJson),
      };
    });
  }

  async updateForm(
    id: string,
    dto: UpdateFormDto,
    userId: string,
  ): Promise<FormJson> {
    const form = await this.findAccessibleForm(id, userId);
    if (dto.name !== undefined) form.name = dto.name;
    if (dto.description !== undefined) form.description = dto.description;
    return toFormJson(await this.forms.save(form));
  }

  async deleteForm(id: string, userId: string): Promise<void> {
    const form = await this.findAccessibleForm(id, userId);
    await this.forms.delete({ id: form.id });
  }

  async getFormWithFields(
    id: string,
    userId: string,
  ): Promise<FormWithFieldsJson> {
    const form = await this.findAccessibleForm(id, userId);
    return { form: toFormJson(form), fields: await this.listFields(form.id) };
  }

  // ---------------------------------------------------------------------------
  // Fields (owner or admin)
  // ---------------------------------------------------------------------------

  async getFormFields(id: string, userId: string): Promise<FormFieldJson[]> {
    const form = await this.findAccessibleForm(id, userId);
    return this.listFields(form.id);
  }

  async addFieldToForm(
    formId: string,
    dto: CreateFormFieldDto,
    userId: string,
  ): Promise<FormFieldJson> {
    const form = await this.findAccessibleForm(formId, userId);
    const field = await this.fields.save(
      this.fields.create(this.fieldFromDto(form.id, dto)),
    );
    return toFieldJson(field);
  }

  async updateField(
    formId: string,
    fieldId: string,
    dto: UpdateFormFieldDto,
    userId: string,
  ): Promise<FormFieldJson> {
    const field = await this.findFieldOfForm(formId, fieldId, userId);
    if (dto.label !== undefined) field.label = dto.label;
    if (dto.field_type !== undefined) field.fieldType = dto.field_type;
    if (dto.required !== undefined) field.required = dto.required;
    if (dto.options !== undefined) field.options = dto.options;
    if (dto.order_number !== undefined) field.orderNumber = dto.order_number;
    return toFieldJson(await this.fields.save(field));
  }

  async deleteField(
    formId: string,
    fieldId: string,
    userId: string,
  ): Promise<void> {
    const field = await this.findFieldOfForm(formId, fieldId, userId);
    await this.fields.delete({ id: field.id });
  }

  // ---------------------------------------------------------------------------
  // Public endpoints (no authentication)
  // ---------------------------------------------------------------------------

  async getPublicForm(id: string): Promise<FormWithFieldsJson> {
    const form = await this.findFormOrFail(id);
    return { form: toFormJson(form), fields: await this.listFields(form.id) };
  }

  async submitPublicForm(
    formId: string,
    dto: SubmitFormDto,
  ): Promise<SubmissionJson> {
    const form = await this.findFormOrFail(formId);

    const fieldIds = [...new Set(dto.responses.map((r) => r.field_id))];
    const validIds = fieldIds.filter(isValidId);
    const knownFields =
      validIds.length > 0
        ? await this.fields.find({
            where: { formId: form.id, id: In(validIds) },
            select: { id: true },
          })
        : [];
    const known = new Set(knownFields.map((field) => field.id));
    const unknown = fieldIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new BadRequestException(
        `Field(s) ${unknown.join(', ')} do not belong to form ${form.id}`,
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const submission = await manager.save(
        manager.create(FormSubmission, { formId: form.id }),
      );
      await manager.save(
        dto.responses.map((r) =>
          manager.create(SubmissionResponse, {
            submissionId: submission.id,
            fieldId: r.field_id,
            response: r.response,
          }),
        ),
      );
      return toSubmissionJson(submission);
    });
  }

  /**
   * Public by design in the original API: the confirmation page shown to an
   * anonymous respondent loads its own submission by its (unguessable) id.
   */
  async getPublicSubmission(id: string): Promise<SubmissionDetailJson> {
    const submission = isValidId(id)
      ? await this.submissions.findOne({
          where: { id },
          relations: { form: true },
        })
      : null;
    if (!submission?.form) {
      throw new NotFoundException(`Submission with ID ${id} not found`);
    }

    const responses = await this.responses.find({
      where: { submissionId: submission.id },
      relations: { field: true },
      order: { field: FIELD_ORDER },
    });

    return {
      submission: {
        ...toSubmissionJson(submission),
        forms: toFormJson(submission.form),
      },
      responses: responses
        .filter((response) => response.field)
        .map((response) => ({
          ...toResponseJson(response),
          form_fields: toFieldJson(response.field!),
        })),
    };
  }

  // ---------------------------------------------------------------------------
  // Submissions (owner or admin)
  // ---------------------------------------------------------------------------

  async getFormSubmissions(
    formId: string,
    userId: string,
  ): Promise<SubmissionJson[]> {
    const form = await this.findAccessibleForm(formId, userId);
    const submissions = await this.submissions.find({
      where: { formId: form.id },
      order: { submittedAt: 'DESC' },
    });
    return submissions.map(toSubmissionJson);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async isAdmin(userId: string): Promise<boolean> {
    const user = isValidId(userId)
      ? await this.users.findOne({
          where: { id: userId },
          select: { id: true, isAdmin: true },
        })
      : null;
    if (!user) {
      // The token is valid but its user no longer exists.
      throw new UnauthorizedException('User not found');
    }
    return user.isAdmin;
  }

  /**
   * Submission count and newest submission time per form, in one aggregate
   * query. Forms without submissions are absent from the map.
   */
  private async submissionStats(
    formIds: string[],
  ): Promise<Map<string, FormSubmissionStats>> {
    if (formIds.length === 0) return new Map();

    const rows = await this.submissions
      .createQueryBuilder('submission')
      .select('submission.formId', 'form_id')
      .addSelect('COUNT(*)', 'count')
      .addSelect('MAX(submission.submittedAt)', 'last_submitted_at')
      .where('submission.formId IN (:...formIds)', { formIds })
      .groupBy('submission.formId')
      .getRawMany<{
        form_id: string;
        count: string | number;
        last_submitted_at: Date | string | null;
      }>();

    // COUNT(*) is a bigint, which the pg driver returns as a string; MAX() of
    // a timestamp is a Date with pg but may be text with other drivers.
    return new Map(
      rows.map((row) => [
        row.form_id,
        {
          count: Number(row.count),
          lastSubmittedAt:
            row.last_submitted_at === null
              ? null
              : new Date(row.last_submitted_at),
        },
      ]),
    );
  }

  private async findFormOrFail(id: string): Promise<Form> {
    const form = isValidId(id)
      ? await this.forms.findOne({ where: { id } })
      : null;
    if (!form) {
      throw new NotFoundException(`Form with ID ${id} not found`);
    }
    return form;
  }

  private async findAccessibleForm(id: string, userId: string): Promise<Form> {
    const isAdmin = await this.isAdmin(userId);
    const form = await this.findFormOrFail(id);
    if (!isAdmin && form.userId !== userId) {
      throw new ForbiddenException('You do not have access to this form');
    }
    return form;
  }

  private async findFieldOfForm(
    formId: string,
    fieldId: string,
    userId: string,
  ): Promise<FormField> {
    const form = await this.findAccessibleForm(formId, userId);
    const field = isValidId(fieldId)
      ? await this.fields.findOne({ where: { id: fieldId, formId: form.id } })
      : null;
    if (!field) {
      throw new NotFoundException(
        `Field with ID ${fieldId} not found in form ${formId}`,
      );
    }
    return field;
  }

  private async listFields(formId: string): Promise<FormFieldJson[]> {
    const fields = await this.fields.find({
      where: { formId },
      order: FIELD_ORDER,
    });
    return fields.map(toFieldJson);
  }

  private fieldFromDto(
    formId: string,
    dto: CreateFormFieldDto,
  ): Partial<FormField> {
    return {
      formId,
      label: dto.label,
      fieldType: dto.field_type,
      required: dto.required ?? false,
      options: dto.options ?? null,
      orderNumber: dto.order_number,
    };
  }
}

function byFieldOrder(a: FormField, b: FormField): number {
  return (a.orderNumber ?? 0) - (b.orderNumber ?? 0);
}
