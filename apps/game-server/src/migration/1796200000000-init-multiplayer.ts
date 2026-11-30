import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 阶段 C 多人联机持久化初始化。
 *
 * 设计取舍：
 * - 房间的完整领域状态由 room-core 维护，集中保存在 rooms.snapshot JSONB；
 *   房间成员与投票明细不重复拆表，避免两套状态源不一致。rooms 仍保留状态、版本、
 *   截止时间等可查询列，供并发控制与定时任务使用。
 * - 游客 ID 同时作为房间内玩家 ID 使用，首发游客身份与房间成员一一对应；
 *   跨房间的 playerId 隔离由平台身份体系承担，不在本阶段引入额外映射表。
 * - games.seed 使用 BIGINT 并加 0～4294967295 范围约束，覆盖完整无符号 32 位种子。
 * - game_actions 唯一键 (game_id, player_id, req_id) 提供数据库级幂等。
 */
export class InitMultiplayer1796200000000 implements MigrationInterface {
  name = 'InitMultiplayer1796200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "guests" (
        "id" uuid PRIMARY KEY,
        "status" text NOT NULL DEFAULT 'active' CHECK ("status" IN ('active', 'blocked')),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "last_seen_at" timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "guest_sessions" (
        "id" uuid PRIMARY KEY,
        "guest_id" uuid NOT NULL REFERENCES "guests"("id") ON DELETE CASCADE,
        "token_hash" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "expires_at" timestamptz NOT NULL,
        "revoked_at" timestamptz NULL,
        "last_seen_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_guest_sessions_token_hash" ON "guest_sessions" ("token_hash")'
    );
    await queryRunner.query(
      'CREATE INDEX "idx_guest_sessions_guest" ON "guest_sessions" ("guest_id", "created_at" DESC)'
    );

    await queryRunner.query(`
      CREATE TABLE "rooms" (
        "id" uuid PRIMARY KEY,
        "code" varchar(6) NOT NULL,
        "status" text NOT NULL CHECK ("status" IN ('waiting', 'playing', 'voting', 'finished', 'dissolved', 'closed')),
        "host_player_id" uuid NULL,
        "target_player_count" smallint NOT NULL CHECK ("target_player_count" BETWEEN 2 AND 5),
        "row_version" bigint NOT NULL DEFAULT 0 CHECK ("row_version" >= 0),
        "snapshot" jsonb NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "waiting_started_at" timestamptz NULL,
        "waiting_empty_since" timestamptz NULL,
        "finished_at" timestamptz NULL,
        "dissolved_at" timestamptz NULL,
        "closed_at" timestamptz NULL,
        "vote_deadline_at" timestamptz NULL,
        "recovery_error" text NULL,
        CONSTRAINT "rooms_code_charset" CHECK ("code" ~ '^[A-HJ-NP-Z2-9]{6}$')
      )
    `);
    await queryRunner.query('CREATE UNIQUE INDEX "uq_rooms_code" ON "rooms" ("code")');
    await queryRunner.query('CREATE INDEX "idx_rooms_status" ON "rooms" ("status")');
    await queryRunner.query(
      'CREATE INDEX "idx_rooms_vote_deadline" ON "rooms" ("vote_deadline_at") WHERE "status" = \'voting\''
    );
    await queryRunner.query(
      'CREATE INDEX "idx_rooms_cleanup" ON "rooms" ("status", "finished_at", "waiting_empty_since") WHERE "closed_at" IS NULL'
    );

    await queryRunner.query(`
      CREATE TABLE "games" (
        "id" uuid PRIMARY KEY,
        "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE CASCADE,
        "game_no" integer NOT NULL CHECK ("game_no" >= 1),
        "start_player_id" uuid NULL,
        "status" text NOT NULL CHECK ("status" IN ('playing', 'finished', 'abandoned')),
        "state_schema_version" integer NOT NULL CHECK ("state_schema_version" >= 1),
        "state" jsonb NULL,
        "state_version" bigint NOT NULL DEFAULT 0 CHECK ("state_version" >= 0),
        "seed" bigint NOT NULL,
        "winner_player_id" uuid NULL,
        "winner_disqualified" boolean NOT NULL DEFAULT false,
        "winner_disqualified_reason" text NULL CHECK ("winner_disqualified_reason" IN ('left', 'disconnected')),
        "result_summary" jsonb NULL,
        "public_events" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "ended_at" timestamptz NULL,
        CONSTRAINT "games_seed_range" CHECK ("seed" >= 0 AND "seed" <= 4294967295),
        CONSTRAINT "games_state_presence" CHECK (
          ("status" = 'playing' AND "state" IS NOT NULL)
          OR ("status" <> 'playing' AND "state" IS NULL)
        ),
        CONSTRAINT "games_ended_at_presence" CHECK (
          ("status" = 'playing' AND "ended_at" IS NULL)
          OR ("status" IN ('finished', 'abandoned') AND "ended_at" IS NOT NULL)
        )
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_games_room_no" ON "games" ("room_id", "game_no")'
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_games_one_playing" ON "games" ("room_id") WHERE "status" = \'playing\''
    );
    await queryRunner.query('CREATE INDEX "idx_games_status" ON "games" ("status")');
    await queryRunner.query(
      'CREATE INDEX "idx_games_ended" ON "games" ("ended_at") WHERE "ended_at" IS NOT NULL'
    );

    await queryRunner.query(`
      CREATE TABLE "game_actions" (
        "id" bigserial PRIMARY KEY,
        "game_id" uuid NOT NULL REFERENCES "games"("id") ON DELETE CASCADE,
        "room_id" uuid NOT NULL REFERENCES "rooms"("id") ON DELETE CASCADE,
        "player_id" uuid NOT NULL,
        "req_id" text NOT NULL CHECK (char_length("req_id") BETWEEN 8 AND 64),
        "action_type" text NOT NULL,
        "state_version" bigint NOT NULL CHECK ("state_version" >= 0),
        "result_code" text NOT NULL,
        "action_payload" jsonb NULL,
        "result" jsonb NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX "uq_game_actions_request" ON "game_actions" ("game_id", "player_id", "req_id")'
    );
    await queryRunner.query(
      'CREATE INDEX "idx_actions_game_version" ON "game_actions" ("game_id", "state_version")'
    );
    await queryRunner.query(
      'CREATE INDEX "idx_game_actions_created" ON "game_actions" ("created_at")'
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "game_actions"');
    await queryRunner.query('DROP TABLE IF EXISTS "games"');
    await queryRunner.query('DROP TABLE IF EXISTS "rooms"');
    await queryRunner.query('DROP TABLE IF EXISTS "guest_sessions"');
    await queryRunner.query('DROP TABLE IF EXISTS "guests"');
  }
}
