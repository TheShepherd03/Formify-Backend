import { FieldType } from '../forms/entities/form-field.entity';
import {
  buildDemoForm,
  createRandom,
  DEMO_FORM_TEMPLATES,
  DEMO_HISTORY_DAYS,
} from './demo-data';

const now = new Date('2026-12-17T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const CHOICE_TYPES: string[] = [
  FieldType.RADIO,
  FieldType.DROPDOWN,
  FieldType.CHECKBOX,
];

describe('demo data', () => {
  it('defines three distinct sample forms', () => {
    expect(DEMO_FORM_TEMPLATES.map((t) => t.name)).toEqual([
      'Customer Feedback',
      'Event Registration',
      'Job Application',
    ]);
  });

  it('uses most field types, with comma-free choices', () => {
    const types = new Set<string>();
    for (const template of DEMO_FORM_TEMPLATES) {
      expect(template.fields.length).toBeGreaterThanOrEqual(5);
      for (const field of template.fields) {
        types.add(field.fieldType);
        if (CHOICE_TYPES.includes(field.fieldType)) {
          expect(field.options?.length).toBeGreaterThan(1);
          field.options!.forEach((o) => expect(o).not.toContain(','));
        }
      }
    }
    expect([...types].sort()).toEqual([
      'checkbox',
      'date',
      'dropdown',
      'email',
      'number',
      'radio',
      'text',
    ]);
  });

  it('is deterministic for a given seed', () => {
    const a = createRandom(42);
    const b = createRandom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(buildDemoForm(DEMO_FORM_TEMPLATES[0], now)).toEqual(
      buildDemoForm(DEMO_FORM_TEMPLATES[0], now),
    );
  });

  describe.each(DEMO_FORM_TEMPLATES.map((t) => [t.name, t] as const))(
    '%s',
    (_name, template) => {
      const form = buildDemoForm(template, now);
      const fieldsByLabel = new Map(form.fields.map((f) => [f.label, f]));

      it('has 8-15 submissions spread over recent days, none in the future', () => {
        expect(form.submissions.length).toBeGreaterThanOrEqual(8);
        expect(form.submissions.length).toBeLessThanOrEqual(15);
        const days = new Set<string>();
        for (const { submittedAt } of form.submissions) {
          expect(submittedAt.getTime()).toBeLessThan(now.getTime());
          expect(submittedAt.getTime()).toBeGreaterThan(
            now.getTime() - DEMO_HISTORY_DAYS * DAY_MS,
          );
          expect(submittedAt.getTime()).toBeGreaterThan(
            form.createdAt.getTime(),
          );
          days.add(submittedAt.toISOString().slice(0, 10));
        }
        expect(days.size).toBeGreaterThanOrEqual(4);
      });

      it('answers every required field with a valid value', () => {
        const respondents = new Set<string>();
        for (const { answers } of form.submissions) {
          respondents.add(answers['Email']);
          for (const field of form.fields.filter((f) => f.required)) {
            expect(answers[field.label]).toBeTruthy();
          }
          for (const [label, value] of Object.entries(answers)) {
            const field = fieldsByLabel.get(label);
            expect(field).toBeDefined();
            switch (field!.fieldType) {
              case FieldType.RADIO:
              case FieldType.DROPDOWN:
                expect(field!.options).toContain(value);
                break;
              case FieldType.CHECKBOX:
                value
                  .split(',')
                  .forEach((v) => expect(field!.options).toContain(v));
                break;
              case FieldType.NUMBER:
                expect(Number.isInteger(Number(value))).toBe(true);
                break;
              case FieldType.EMAIL:
                expect(value).toMatch(/^[a-z.]+@example\.com$/);
                break;
              case FieldType.DATE:
                expect(value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
                break;
            }
          }
        }
        expect(respondents.size).toBe(form.submissions.length);
      });
    },
  );
});
