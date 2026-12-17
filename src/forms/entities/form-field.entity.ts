import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Form } from './form.entity';

export enum FieldType {
  TEXT = 'text',
  EMAIL = 'email',
  NUMBER = 'number',
  CHECKBOX = 'checkbox',
  RADIO = 'radio',
  DROPDOWN = 'dropdown',
  FILE = 'file',
  DATE = 'date',
}

@Entity({ name: 'form_fields' })
export class FormField {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'form_id', type: 'uuid' })
  formId: string;

  @Column({ type: 'text' })
  label: string;

  @Column({ name: 'field_type', type: 'text' })
  fieldType: string;

  @Column({ type: 'boolean', default: false })
  required: boolean;

  /** Comma-separated choices for radio / checkbox / dropdown fields. */
  @Column({ type: 'text', nullable: true })
  options: string | null;

  @Column({ name: 'order_number', type: 'integer', nullable: true })
  orderNumber: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => Form, (form) => form.fields, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'form_id' })
  form?: Form;
}
