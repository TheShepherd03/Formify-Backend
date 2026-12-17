import { ObjectLiteral, Repository } from 'typeorm';

export type MockRepository<T extends ObjectLiteral> = {
  [K in keyof Repository<T>]?: jest.Mock;
};

/** A TypeORM repository whose commonly used methods are jest mocks. */
export function createMockRepository<
  T extends ObjectLiteral,
>(): MockRepository<T> {
  return {
    find: jest.fn(),
    findOne: jest.fn(),
    exists: jest.fn(),
    // create() mirrors TypeORM by returning the plain object it was given.
    create: jest.fn((entity: Partial<T>) => ({ ...entity })),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
    update: jest.fn(),
    delete: jest.fn(),
  };
}
