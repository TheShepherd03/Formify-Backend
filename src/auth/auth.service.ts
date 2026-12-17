import {
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { QueryFailedError, Repository } from 'typeorm';
import { DEMO_EMAIL_RESERVED, isDemoEmail } from '../demo/demo.constants';
import { User } from '../users/entities/user.entity';
import { AuthResponseDto, LoginDto, SignupDto } from './dto/auth.dto';
import { JwtPayload } from './interfaces/user.interface';

export const BCRYPT_ROUNDS = 10;
const UNIQUE_VIOLATION = '23505';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwtService: JwtService,
  ) {}

  async signup({ email, password }: SignupDto): Promise<AuthResponseDto> {
    if (isDemoEmail(email)) {
      throw new ConflictException(DEMO_EMAIL_RESERVED);
    }
    if (await this.users.exists({ where: { email } })) {
      throw new ConflictException('User with this email already exists');
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

    let user: User;
    try {
      user = await this.users.save(
        this.users.create({ email, password: hashedPassword }),
      );
    } catch (error) {
      // Two concurrent sign-ups with the same email: the unique index wins.
      if (isUniqueViolation(error)) {
        throw new ConflictException('User with this email already exists');
      }
      throw error;
    }

    this.logger.log(`User registered: ${user.id}`);
    return {
      token: this.signToken(user),
      user: { email: user.email },
      message: 'User registered successfully',
    };
  }

  async login({ email, password }: LoginDto): Promise<AuthResponseDto> {
    const user = await this.users.findOne({
      where: { email },
      select: { id: true, email: true, password: true },
    });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return {
      token: this.signToken(user),
      user: { email: user.email },
      message: 'Login successful',
    };
  }

  /** Issues a session for the shared demo account (see DemoService). */
  demoSession(user: Pick<User, 'id' | 'email'>): AuthResponseDto {
    return {
      token: this.signToken(user),
      user: { email: user.email },
      message: 'Demo login successful',
    };
  }

  private signToken(user: Pick<User, 'id' | 'email'>): string {
    const payload: JwtPayload = { sub: user.id, email: user.email };
    return this.jwtService.sign(payload);
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code ===
      UNIQUE_VIOLATION
  );
}
