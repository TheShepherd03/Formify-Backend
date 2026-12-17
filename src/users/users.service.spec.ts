import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import {
  createMockRepository,
  MockRepository,
} from '../../test/utils/mock-repository';
import { User } from './entities/user.entity';
import {
  DEMO_EMAIL_LOCKED,
  DEMO_PASSWORD_LOCKED,
  UsersService,
} from './users.service';

const USER_ID = '7d3c1f1e-2b8a-4c55-9a7e-0f6b1b6f2a11';
const createdAt = new Date('2026-01-01T00:00:00.000Z');

describe('UsersService', () => {
  let service: UsersService;
  let users: MockRepository<User>;

  beforeEach(async () => {
    users = createMockRepository<User>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: users },
      ],
    }).compile();
    service = moduleRef.get(UsersService);
  });

  describe('getUserProfile', () => {
    it('returns id, email and created_at only', async () => {
      users.findOne!.mockResolvedValue({
        id: USER_ID,
        email: 'ada@example.com',
        createdAt,
        isAdmin: true,
      });

      await expect(service.getUserProfile(USER_ID)).resolves.toEqual({
        id: USER_ID,
        email: 'ada@example.com',
        created_at: createdAt,
      });
    });

    it('throws 404 for an unknown user', async () => {
      users.findOne!.mockResolvedValue(null);
      await expect(service.getUserProfile(USER_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('does not query the database for a malformed id', async () => {
      await expect(service.getUserProfile('nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(users.findOne).not.toHaveBeenCalled();
    });
  });

  describe('updateProfile', () => {
    it('updates the email', async () => {
      users.findOne!.mockResolvedValue({
        id: USER_ID,
        email: 'old@example.com',
        createdAt,
      });
      users.exists!.mockResolvedValue(false);

      await expect(
        service.updateProfile(USER_ID, { email: 'new@example.com' }),
      ).resolves.toEqual({
        id: USER_ID,
        email: 'new@example.com',
        created_at: createdAt,
      });
      expect(users.save).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'new@example.com' }),
      );
    });

    it('rejects an email owned by another account', async () => {
      users.findOne!.mockResolvedValue({ id: USER_ID, email: 'a@b.c' });
      users.exists!.mockResolvedValue(true);

      await expect(
        service.updateProfile(USER_ID, { email: 'taken@example.com' }),
      ).rejects.toThrow('Email is already in use by another account');
      expect(users.save).not.toHaveBeenCalled();
    });
  });

  describe('the shared demo account', () => {
    beforeEach(() => {
      users.findOne!.mockResolvedValue({
        id: USER_ID,
        email: 'demo@formify.app',
        isDemo: true,
        password: 'irrelevant-hash',
      });
    });

    it('cannot change its email (403)', async () => {
      const attempt = service.updateProfile(USER_ID, {
        email: 'mine@example.com',
      });
      await expect(attempt).rejects.toBeInstanceOf(ForbiddenException);
      await expect(attempt).rejects.toThrow(DEMO_EMAIL_LOCKED);
      expect(users.save).not.toHaveBeenCalled();
    });

    it('cannot change its password (403)', async () => {
      const attempt = service.changePassword(USER_ID, {
        currentPassword: 'anything',
        newPassword: 'brand-new-pass',
      });
      await expect(attempt).rejects.toBeInstanceOf(ForbiddenException);
      await expect(attempt).rejects.toThrow(DEMO_PASSWORD_LOCKED);
      expect(users.update).not.toHaveBeenCalled();
    });
  });

  it('does not let a regular user take the demo email', async () => {
    users.findOne!.mockResolvedValue({ id: USER_ID, email: 'a@b.c' });
    users.exists!.mockResolvedValue(false);
    await expect(
      service.updateProfile(USER_ID, { email: 'demo@formify.app' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(users.save).not.toHaveBeenCalled();
  });

  describe('changePassword', () => {
    beforeEach(async () => {
      users.findOne!.mockResolvedValue({
        id: USER_ID,
        password: await bcrypt.hash('current-pass', 4),
      });
    });

    it('stores a new bcrypt hash when the current password matches', async () => {
      await expect(
        service.changePassword(USER_ID, {
          currentPassword: 'current-pass',
          newPassword: 'brand-new-pass',
        }),
      ).resolves.toEqual({ message: 'Password updated successfully' });

      const [criteria, changes] = users.update!.mock.calls[0] as [
        object,
        { password: string },
      ];
      expect(criteria).toEqual({ id: USER_ID });
      await expect(
        bcrypt.compare('brand-new-pass', changes.password),
      ).resolves.toBe(true);
    });

    it('rejects a wrong current password', async () => {
      await expect(
        service.changePassword(USER_ID, {
          currentPassword: 'wrong',
          newPassword: 'brand-new-pass',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(users.update).not.toHaveBeenCalled();
    });
  });
});
