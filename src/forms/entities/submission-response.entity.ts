import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { FormField } from './form-field.entity';
import { FormSubmission } from './form-submission.entity';

@Entity({ name: 'submission_responses' })
export class SubmissionResponse {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'submission_id', type: 'uuid' })
  submissionId: string;

  @Index()
  @Column({ name: 'field_id', type: 'uuid' })
  fieldId: string;

  @Column({ type: 'text', nullable: true })
  response: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => FormSubmission, (submission) => submission.responses, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'submission_id' })
  submission?: FormSubmission;

  @ManyToOne(() => FormField, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'field_id' })
  field?: FormField;
}
