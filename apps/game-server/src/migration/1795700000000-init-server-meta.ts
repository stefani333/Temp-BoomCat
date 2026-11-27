import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 最小基础设施表：记录服务端自身需要的键值元数据。
 * 承载迁移版本之外的运行期标记，业务表在阶段 C 之后按架构文档逐个新增。
 */
export class InitServerMeta1795700000000 implements MigrationInterface {
  name = 'InitServerMeta1795700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "server_meta" (
        "key" character varying(64) NOT NULL,
        "value" text NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "pk_server_meta" PRIMARY KEY ("key")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "server_meta"');
  }
}
