import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { randomBytes, randomUUID } from 'crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { BCRYPT_ROUNDS, isUniqueViolation } from '../auth/auth.service';
import { FormField } from '../forms/entities/form-field.entity';
import { FormSubmission } from '../forms/entities/form-submission.entity';
import { Form } from '../forms/entities/form.entity';
import { SubmissionResponse } from '../forms/entities/submission-response.entity';
import { User } from '../users/entities/user.entity';
import { DEMO_EMAIL } from './demo.constants';
import {
  buildDemoForm,
  DEMO_FORM_TEMPLATES,
  DemoFormTemplate,
} from './demo-data';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Once the newest demo submission is this many days old, all demo
 * submissions are moved forward so the default "last 30 days" analytics view
 * never goes empty on a long-lived deployment.
 */
export const DEMO_STALE_AFTER_DAYS = 2;

/**
 * Owns the shared demo account behind `POST /api/auth/demo`: creates it on
 * first use, (re)seeds any sample form that is missing and keeps the sample
 * submissions recent.
 */
@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async ensureDemoAccount(now = new Date()): Promise<User> {
    const user = await this.findOrCreateDemoUser();

    await this.dataSource.transaction(async (manager) => {
      // Row lock on the demo user: concurrent "Try the demo" clicks seed in
      // turn, and the second one finds the forms the first one created.
      await manager.findOne(User, {
        where: { id: user.id },
        select: { id: true },
        lock: { mode: 'pessimistic_write' },
      });

      const existing = await manager.find(Form, {
        where: { userId: user.id },
        select: { id: true, name: true },
      });
      const names = new Set(existing.map((form) => form.name));
      const missing = DEMO_FORM_TEMPLATES.filter((t) => !names.has(t.name));

      await this.keepSubmissionsRecent(manager, user.id, now);
      for (const template of missing) {
        await this.seedForm(manager, user.id, template, now);
      }
      if (missing.length > 0) {
        this.logger.log(
          `Seeded demo forms: ${missing.map((t) => t.name).join(', ')}`,
        );
      }
    });

    return user;
  }

  private async findOrCreateDemoUser(): Promise<User> {
    const existing = await this.findDemoUser();
    if (existing) {
      if (!existing.isDemo) {
        // An ordinary account registered the reserved address before it was
        // reserved: take it over and make its password unusable.
        this.logger.warn(`Converting user ${existing.id} into the demo user`);
        await this.users.update(
          { id: existing.id },
          { isDemo: true, password: await unguessableHash() },
        );
        existing.isDemo = true;
      }
      return existing;
    }

    try {
      return await this.users.save(
        this.users.create({
          email: DEMO_EMAIL,
          password: await unguessableHash(),
          isDemo: true,
        }),
      );
    } catch (error) {
      // A concurrent request created it first: the unique email index wins.
      if (isUniqueViolation(error)) {
        const winner = await this.findDemoUser();
        if (winner) return winner;
      }
      throw error;
    }
  }

  private findDemoUser(): Promise<User | null> {
    return this.users.findOne({
      where: { email: DEMO_EMAIL },
      select: { id: true, email: true, isDemo: true },
    });
  }

  private async seedForm(
    manager: EntityManager,
    userId: string,
    template: DemoFormTemplate,
    now: Date,
  ): Promise<void> {
    const demo = buildDemoForm(template, now);
    const formId = randomUUID();

    await manager.insert(Form, {
      id: formId,
      name: demo.name,
      description: demo.description,
      userId,
      createdAt: demo.createdAt,
    });

    const fieldIds = new Map<string, string>();
    await manager.insert(
      FormField,
      demo.fields.map((field, index) => {
        const id = randomUUID();
        fieldIds.set(field.label, id);
        return {
          id,
          formId,
          label: field.label,
          fieldType: field.fieldType,
          required: field.required,
          options: field.options?.join(',') ?? null,
          orderNumber: index + 1,
          createdAt: demo.createdAt,
        };
      }),
    );

    const submissions = demo.submissions.map((submission) => ({
      id: randomUUID(),
      formId,
      submittedAt: submission.submittedAt,
      answers: submission.answers,
    }));
    if (submissions.length === 0) return;

    await manager.insert(
      FormSubmission,
      submissions.map(({ id, submittedAt }) => ({ id, formId, submittedAt })),
    );
    await manager.insert(
      SubmissionResponse,
      submissions.flatMap(({ id, submittedAt, answers }) =>
        Object.entries(answers).map(([label, response]) => ({
          submissionId: id,
          fieldId: fieldIds.get(label)!,
          response,
          createdAt: submittedAt,
        })),
      ),
    );
  }

  /** Moves all of the demo user's submissions forward by whole days if stale. */
  private async keepSubmissionsRecent(
    manager: EntityManager,
    userId: string,
    now: Date,
  ): Promise<void> {
    const newest = await manager.findOne(FormSubmission, {
      where: { form: { userId } },
      select: { id: true, submittedAt: true },
      order: { submittedAt: 'DESC' },
    });
    if (!newest) return;

    const days = Math.floor(
      (now.getTime() - new Date(newest.submittedAt).getTime()) / DAY_MS,
    );
    if (days < DEMO_STALE_AFTER_DAYS) return;

    await manager.query(
      `UPDATE "form_submissions" SET "submitted_at" = "submitted_at" + $1::interval
       WHERE "form_id" IN (SELECT "id" FROM "forms" WHERE "user_id" = $2)`,
      [`${days} days`, userId],
    );
  }
}

/** A bcrypt hash of 32 random bytes that are never stored or shown anywhere. */
async function unguessableHash(): Promise<string> {
  return bcrypt.hash(randomBytes(32).toString('base64url'), BCRYPT_ROUNDS);
}
