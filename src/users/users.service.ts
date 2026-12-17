import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Not, Repository } from 'typeorm';
import { BCRYPT_ROUNDS } from '../auth/auth.service';
import { isValidId } from '../common/uuid';
import { DEMO_EMAIL_RESERVED, isDemoEmail } from '../demo/demo.constants';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { User } from './entities/user.entity';

export const DEMO_EMAIL_LOCKED =
  'The shared demo account cannot change its email. Sign up for your own account to try this.';
export const DEMO_PASSWORD_LOCKED =
  'The shared demo account cannot change its password. Sign up for your own account to try this.';

export interface UserProfile {
  id: string;
  email: string;
  created_at: Date;
}

function toProfile(user: User): UserProfile {
  return { id: user.id, email: user.email, created_at: user.createdAt };
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async getUserProfile(userId: string): Promise<UserProfile> {
    return toProfile(await this.findUser(userId));
  }

  async updateProfile(
    userId: string,
    { email }: UpdateProfileDto,
  ): Promise<UserProfile> {
    const user = await this.findUser(userId);
    if (user.isDemo) {
      throw new ForbiddenException(DEMO_EMAIL_LOCKED);
    }
    if (isDemoEmail(email)) {
      throw new ConflictException(DEMO_EMAIL_RESERVED);
    }

    if (await this.users.exists({ where: { email, id: Not(userId) } })) {
      throw new ConflictException('Email is already in use by another account');
    }

    user.email = email;
    return toProfile(await this.users.save(user));
  }

  async changePassword(
    userId: string,
    { currentPassword, newPassword }: ChangePasswordDto,
  ): Promise<{ message: string }> {
    const user = await this.findUser(userId, true);
    if (user.isDemo) {
      throw new ForbiddenException(DEMO_PASSWORD_LOCKED);
    }

    if (!(await bcrypt.compare(currentPassword, user.password))) {
      throw new BadRequestException('Current password is incorrect');
    }

    await this.users.update(
      { id: userId },
      { password: await bcrypt.hash(newPassword, BCRYPT_ROUNDS) },
    );
    return { message: 'Password updated successfully' };
  }

  private async findUser(userId: string, withPassword = false): Promise<User> {
    const user = isValidId(userId)
      ? await this.users.findOne({
          where: { id: userId },
          select: {
            id: true,
            email: true,
            createdAt: true,
            updatedAt: true,
            isAdmin: true,
            isDemo: true,
            password: withPassword,
          },
        })
      : null;
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }
}
