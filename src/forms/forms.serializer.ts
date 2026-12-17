import { FormField } from './entities/form-field.entity';
import { FormSubmission } from './entities/form-submission.entity';
import { Form } from './entities/form.entity';
import { SubmissionResponse } from './entities/submission-response.entity';

/*
 * The API speaks snake_case JSON (the original schema's column names), while
 * the entities use idiomatic camelCase. These functions are the single place
 * where that mapping happens.
 */

export interface FormJson {
  id: string;
  name: string;
  description: string | null;
  user_id: string;
  created_at: Date;
}

/** A form in the `GET /forms` list, with its submission statistics. */
export interface FormListItemJson extends FormJson {
  response_count: number;
  /** ISO-8601 time of the newest submission, or null when there is none. */
  last_response_at: string | null;
}

/** Aggregated submissions of one form. */
export interface FormSubmissionStats {
  count: number;
  lastSubmittedAt: Date | null;
}

export interface FormFieldJson {
  id: string;
  form_id: string;
  label: string;
  field_type: string;
  required: boolean;
  options: string | null;
  order_number: number | null;
  created_at: Date;
}

export interface FormWithFieldsJson {
  form: FormJson;
  fields: FormFieldJson[];
}

export interface SubmissionJson {
  id: string;
  form_id: string;
  submitted_at: Date;
}

export interface SubmissionResponseJson {
  id: string;
  submission_id: string;
  field_id: string;
  response: string | null;
  created_at: Date;
}

export interface SubmissionDetailJson {
  submission: SubmissionJson & { forms: FormJson };
  responses: (SubmissionResponseJson & { form_fields: FormFieldJson })[];
}

export const toFormJson = (form: Form): FormJson => ({
  id: form.id,
  name: form.name,
  description: form.description,
  user_id: form.userId,
  created_at: form.createdAt,
});

export const toFormListItemJson = (
  form: Form,
  stats?: FormSubmissionStats,
): FormListItemJson => ({
  ...toFormJson(form),
  response_count: stats?.count ?? 0,
  last_response_at: stats?.lastSubmittedAt?.toISOString() ?? null,
});

export const toFieldJson = (field: FormField): FormFieldJson => ({
  id: field.id,
  form_id: field.formId,
  label: field.label,
  field_type: field.fieldType,
  required: field.required,
  options: field.options,
  order_number: field.orderNumber,
  created_at: field.createdAt,
});

export const toSubmissionJson = (
  submission: FormSubmission,
): SubmissionJson => ({
  id: submission.id,
  form_id: submission.formId,
  submitted_at: submission.submittedAt,
});

export const toResponseJson = (
  response: SubmissionResponse,
): SubmissionResponseJson => ({
  id: response.id,
  submission_id: response.submissionId,
  field_id: response.fieldId,
  response: response.response,
  created_at: response.createdAt,
});
