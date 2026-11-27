import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddServerMetaUpdatedAtIndex1795700001000 implements MigrationInterface {
  name = 'AddServerMetaUpdatedAtIndex1795700001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE INDEX "idx_server_meta_updated_at" ON "server_meta" ("updated_at")'
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "idx_server_meta_updated_at"');
  }
}
