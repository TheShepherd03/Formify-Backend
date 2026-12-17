import { BadRequestException } from '@nestjs/common';
import { parseSubmission } from './submit-form.dto';

describe('parseSubmission', () => {
  it('accepts string answers as-is', () => {
    expect(
      parseSubmission({
        form_id: 'ignored',
        responses: [{ field_id: 'f1', response: '' }],
      }),
    ).toEqual({ responses: [{ field_id: 'f1', response: '' }] });
  });

  it('stores non-string answers as text', () => {
    expect(
      parseSubmission({
        responses: [
          { field_id: 'f1', response: 42 },
          { field_id: 'f2', response: true },
          { field_id: 'f3', response: ['a', 'b'] },
        ],
      }).responses.map((r) => r.response),
    ).toEqual(['42', 'true', '["a","b"]']);
  });

  it.each([undefined, null, {}, { responses: 'x' }, { responses: [] }])(
    'rejects a body without responses: %p',
    (body) => {
      expect(() => parseSubmission(body)).toThrow(
        new BadRequestException('No valid responses provided in submission'),
      );
    },
  );

  it('reports the index of an invalid entry', () => {
    expect(() =>
      parseSubmission({
        responses: [
          { field_id: 'f1', response: 'ok' },
          { field_id: 'f2', response: null },
        ],
      }),
    ).toThrow('Missing response value in response at index 1');
    expect(() => parseSubmission({ responses: [{ response: 'x' }] })).toThrow(
      'Missing field_id in response at index 0',
    );
  });
});
