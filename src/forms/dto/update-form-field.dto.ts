import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { FieldType } from '../entities/form-field.entity';

export class UpdateFormFieldDto {
  @IsString()
  @IsOptional()
  label?: string;

  @IsEnum(FieldType)
  @IsOptional()
  field_type?: FieldType;

  @IsBoolean()
  @IsOptional()
  required?: boolean;

  @IsString()
  @IsOptional()
  options?: string | null;

  @IsNumber()
  @IsOptional()
  order_number?: number;
}
