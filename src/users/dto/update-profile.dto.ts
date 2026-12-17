import { IsEmail, IsOptional, IsString } from 'class-validator';

export class UpdateProfileDto {
  /** Accepted for compatibility with the frontend; not stored. */
  @IsOptional()
  @IsString()
  name?: string;

  @IsEmail()
  email: string;
}
