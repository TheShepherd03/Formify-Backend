import { BadRequestException } from '@nestjs/common';

export interface SubmittedResponse {
  field_id: string;
  response: string;
}

export interface SubmitFormDto {
  responses: SubmittedResponse[];
}

/**
 * Validates a public submission body. Done by hand (rather than with
 * class-validator) to keep the original API's error messages and to accept
 * non-string answers, which are stored as text.
 */
export function parseSubmission(body: unknown): SubmitFormDto {
  const raw = (body as { responses?: unknown } | null)?.responses;
  const responses: unknown[] = Array.isArray(raw) ? raw : [];

  if (responses.length === 0) {
    throw new BadRequestException('No valid responses provided in submission');
  }

  return {
    responses: responses.map((item, index) => {
      const entry = (item ?? {}) as { field_id?: unknown; response?: unknown };
      if (typeof entry.field_id !== 'string' || !entry.field_id) {
        throw new BadRequestException(
          `Missing field_id in response at index ${index}`,
        );
      }
      if (entry.response === undefined || entry.response === null) {
        throw new BadRequestException(
          `Missing response value in response at index ${index}`,
        );
      }
      return {
        field_id: entry.field_id,
        response:
          typeof entry.response === 'string'
            ? entry.response
            : JSON.stringify(entry.response),
      };
    }),
  };
}
