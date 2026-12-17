import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { FieldType } from '../entities/form-field.entity';

export class CreateFormFieldDto {
  @IsString()
  label: string;

  @IsEnum(FieldType)
  field_type: FieldType;

  @IsBoolean()
  @IsOptional()
  required?: boolean = false;

  /** Comma-separated choices for radio / checkbox / dropdown fields. */
  @IsString()
  @IsOptional()
  options?: string | null;

  @IsNumber()
  order_number: number;
}
