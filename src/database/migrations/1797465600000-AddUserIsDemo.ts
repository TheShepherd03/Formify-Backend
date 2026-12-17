import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flags the shared demo account used by `POST /api/auth/demo`. Existing users
 * are regular accounts, hence the `false` default.
 */
export class AddUserIsDemo1797465600000 implements MigrationInterface {
  name = 'AddUserIsDemo1797465600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "is_demo" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "is_demo"`);
  }
}
