import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { QueryFailedError } from 'typeorm';
import {
  createMockRepository,
  MockRepository,
} from '../../test/utils/mock-repository';
import { User } from '../users/entities/user.entity';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let users: MockRepository<User>;
  let jwt: { sign: jest.Mock };

  beforeEach(async () => {
    users = createMockRepository<User>();
    jwt = { sign: jest.fn().mockReturnValue('signed.jwt.token') };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(User), useValue: users },
        { provide: JwtService, useValue: jwt },
      ],
    }).compile();

    service = moduleRef.get(AuthService);
  });

  describe('signup', () => {
    it('hashes the password, stores the user and returns a token', async () => {
      users.exists!.mockResolvedValue(false);
      users.save!.mockImplementation((u: Partial<User>) =>
        Promise.resolve({ ...u, id: 'user-1' }),
      );

      const result = await service.signup({
        email: 'ada@example.com',
        password: 'secret123',
      });

      const saved = users.save!.mock.calls[0][0] as User;
      expect(saved.email).toBe('ada@example.com');
      expect(saved.password).not.toBe('secret123');
      await expect(bcrypt.compare('secret123', saved.password)).resolves.toBe(
        true,
      );
      expect(jwt.sign).toHaveBeenCalledWith({
        sub: 'user-1',
        email: 'ada@example.com',
      });
      expect(result).toEqual({
        token: 'signed.jwt.token',
        user: { email: 'ada@example.com' },
        message: 'User registered successfully',
      });
    });

    it('rejects an email that is already registered', async () => {
      users.exists!.mockResolvedValue(true);

      await expect(
        service.signup({ email: 'ada@example.com', password: 'secret123' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(users.save).not.toHaveBeenCalled();
    });

    it('reserves the demo account email, whatever its case', async () => {
      await expect(
        service.signup({ email: ' DEMO@formify.app', password: 'secret123' }),
      ).rejects.toThrow('This email address is reserved');
      expect(users.save).not.toHaveBeenCalled();
    });

    it('maps a unique-constraint race to a conflict', async () => {
      users.exists!.mockResolvedValue(false);
      users.save!.mockRejectedValue(
        new QueryFailedError(
          'INSERT',
          [],
          Object.assign(new Error('dup'), {
            code: '23505',
          }),
        ),
      );

      await expect(
        service.signup({ email: 'ada@example.com', password: 'secret123' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('login', () => {
    it('returns a token for valid credentials', async () => {
      users.findOne!.mockResolvedValue({
        id: 'user-1',
        email: 'ada@example.com',
        password: await bcrypt.hash('secret123', 4),
      });

      await expect(
        service.login({ email: 'ada@example.com', password: 'secret123' }),
      ).resolves.toEqual({
        token: 'signed.jwt.token',
        user: { email: 'ada@example.com' },
        message: 'Login successful',
      });
    });

    it('rejects a wrong password', async () => {
      users.findOne!.mockResolvedValue({
        id: 'user-1',
        email: 'ada@example.com',
        password: await bcrypt.hash('secret123', 4),
      });

      await expect(
        service.login({ email: 'ada@example.com', password: 'nope' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('rejects an unknown email', async () => {
      users.findOne!.mockResolvedValue(null);

      await expect(
        service.login({ email: 'ghost@example.com', password: 'secret123' }),
      ).rejects.toThrow('Invalid credentials');
      expect(jwt.sign).not.toHaveBeenCalled();
    });
  });

  describe('demoSession', () => {
    it('returns the same shape as login', () => {
      expect(
        service.demoSession({ id: 'demo-1', email: 'demo@formify.app' }),
      ).toEqual({
        token: 'signed.jwt.token',
        user: { email: 'demo@formify.app' },
        message: 'Demo login successful',
      });
      expect(jwt.sign).toHaveBeenCalledWith({
        sub: 'demo-1',
        email: 'demo@formify.app',
      });
    });
  });
});
