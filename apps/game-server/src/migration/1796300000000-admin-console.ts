import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 后台管理系统初始化。
 *
 * 设计取舍：
 * - 管理员身份与会话独立建表，不复用 guests / guest_sessions，避免游客令牌获得后台权限。
 * - 会话表只保存令牌哈希与 CSRF 令牌哈希，明文凭据只在登录响应中返回一次。
 * - 审计日志独立于 game_actions：game_actions 只记录成功的游戏动作，不能作为管理操作审计。
 * - 对局参与者快照只保存玩家标识、座位与昵称，不保存手牌、牌堆、种子或任何隐藏状态。
 * - 管理员角色采用固定枚举，权限点由代码矩阵维护，避免首期引入可被误改的权限表。
 */
export class AdminConsole1796300000000 implements MigrationInterface {
  name = 'AdminConsole1796300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "admin_users" (
        "id" uuid PRIMARY KEY,
        "username" text NOT NULL CHECK (char_length("username") BETWEEN 3 AND 64),
        "password_hash" text NOT NULL,
        "display_name" text NOT NULL CHECK (char_length("display_name") BETWEEN 1 AND 64),
        "role" text NOT NULL CHECK ("role" IN ('super_admin', 'operator', 'viewer')),
        "status" text NOT NULL DEFAULT 'active' CHECK ("status" IN ('active', 'disabled')),
        "failed_login_attempts" integer NOT NULL DEFAULT 0 CHECK ("failed_login_attempts" >= 0),
        "locked_until" timestamptz NULL,
        "last_login_at" timestamptz NULL,
        "password_changed_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_admin_users_username" ON "admin_users" ("username")'
    );
    await queryRunner.query('CREATE INDEX "idx_admin_users_role" ON "admin_users" ("role")');

    await queryRunner.query(`
      CREATE TABLE "admin_sessions" (
        "id" uuid PRIMARY KEY,
        "admin_id" uuid NOT NULL REFERENCES "admin_users"("id") ON DELETE CASCADE,
        "token_hash" text NOT NULL,
        "csrf_token_hash" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "expires_at" timestamptz NOT NULL,
        "last_seen_at" timestamptz NOT NULL DEFAULT now(),
        "revoked_at" timestamptz NULL,
        "ip" text NULL,
        "user_agent" text NULL
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_admin_sessions_token_hash" ON "admin_sessions" ("token_hash")'
    );
    await queryRunner.query(
      'CREATE INDEX "idx_admin_sessions_admin" ON "admin_sessions" ("admin_id", "created_at" DESC)'
    );

    await queryRunner.query(`
      CREATE TABLE "admin_audit_logs" (
        "id" bigserial PRIMARY KEY,
        "admin_id" uuid NULL REFERENCES "admin_users"("id") ON DELETE SET NULL,
        "actor_username" text NULL,
        "event_type" text NOT NULL,
        "target_type" text NULL,
        "target_id" text NULL,
        "result" text NOT NULL CHECK ("result" IN ('success', 'failure', 'denied')),
        "request_id" text NULL,
        "ip" text NULL,
        "detail" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "idx_admin_audit_created" ON "admin_audit_logs" ("created_at" DESC)'
    );
    await queryRunner.query(
      'CREATE INDEX "idx_admin_audit_event" ON "admin_audit_logs" ("event_type", "created_at" DESC)'
    );
    await queryRunner.query(
      'CREATE INDEX "idx_admin_audit_admin" ON "admin_audit_logs" ("admin_id", "created_at" DESC)'
    );

    await queryRunner.query(`
      CREATE TABLE "game_participants" (
        "id" bigserial PRIMARY KEY,
        "game_id" uuid NOT NULL REFERENCES "games"("id") ON DELETE CASCADE,
        "player_id" uuid NOT NULL,
        "seat" smallint NOT NULL CHECK ("seat" BETWEEN 1 AND 5),
        "nickname" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_game_participants_game_player" ON "game_participants" ("game_id", "player_id")'
    );
    await queryRunner.query(
      'CREATE INDEX "idx_game_participants_player" ON "game_participants" ("player_id", "game_id")'
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "game_participants"');
    await queryRunner.query('DROP TABLE IF EXISTS "admin_audit_logs"');
    await queryRunner.query('DROP TABLE IF EXISTS "admin_sessions"');
    await queryRunner.query('DROP TABLE IF EXISTS "admin_users"');
  }
}
