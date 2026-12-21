import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** 管理员账号：与游客身份完全分离，密码只保存 scrypt 哈希。 */
@Entity('admin_users')
@Index('idx_admin_users_role', ['role'])
export class AdminUserEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Index('uq_admin_users_username', { unique: true })
  @Column({ type: 'text' })
  username!: string;

  @Column({ type: 'text', name: 'password_hash' })
  passwordHash!: string;

  @Column({ type: 'text', name: 'display_name' })
  displayName!: string;

  @Column({ type: 'text' })
  role!: 'super_admin' | 'operator' | 'viewer';

  @Column({ type: 'text', default: 'active' })
  status!: 'active' | 'disabled';

  @Column({ type: 'integer', name: 'failed_login_attempts', default: 0 })
  failedLoginAttempts!: number;

  @Column({ type: 'timestamptz', name: 'locked_until', nullable: true })
  lockedUntil!: Date | null;

  @Column({ type: 'timestamptz', name: 'last_login_at', nullable: true })
  lastLoginAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'password_changed_at', nullable: true })
  passwordChangedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}

/** 管理员会话：只保存令牌与 CSRF 令牌的哈希，明文仅在登录响应中返回一次。 */
@Entity('admin_sessions')
@Index('idx_admin_sessions_admin', ['adminId', 'createdAt'])
export class AdminSessionEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'admin_id' })
  adminId!: string;

  @Index('uq_admin_sessions_token_hash', { unique: true })
  @Column({ type: 'text', name: 'token_hash' })
  tokenHash!: string;

  @Column({ type: 'text', name: 'csrf_token_hash' })
  csrfTokenHash!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', name: 'last_seen_at' })
  lastSeenAt!: Date;

  @Column({ type: 'timestamptz', name: 'revoked_at', nullable: true })
  revokedAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  ip!: string | null;

  @Column({ type: 'text', name: 'user_agent', nullable: true })
  userAgent!: string | null;
}

/**
 * 后台审计日志。
 * 只记录安全事件与敏感查询，不记录密码、令牌、Cookie 或任何认证凭据。
 */
@Entity('admin_audit_logs')
@Index('idx_admin_audit_created', ['createdAt'])
@Index('idx_admin_audit_event', ['eventType', 'createdAt'])
@Index('idx_admin_audit_admin', ['adminId', 'createdAt'])
export class AdminAuditLogEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ type: 'uuid', name: 'admin_id', nullable: true })
  adminId!: string | null;

  @Column({ type: 'text', name: 'actor_username', nullable: true })
  actorUsername!: string | null;

  @Column({ type: 'text', name: 'event_type' })
  eventType!: string;

  @Column({ type: 'text', name: 'target_type', nullable: true })
  targetType!: string | null;

  @Column({ type: 'text', name: 'target_id', nullable: true })
  targetId!: string | null;

  @Column({ type: 'text' })
  result!: 'success' | 'failure' | 'denied';

  @Column({ type: 'text', name: 'request_id', nullable: true })
  requestId!: string | null;

  @Column({ type: 'text', nullable: true })
  ip!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  detail!: object;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}

/**
 * 对局参与者快照。
 * 开局时写入，仅保存后台查询所需的身份与座位信息，不包含手牌、牌堆或任何隐藏状态。
 */
@Entity('game_participants')
@Index('uq_game_participants_game_player', ['gameId', 'playerId'], { unique: true })
@Index('idx_game_participants_player', ['playerId', 'gameId'])
export class GameParticipantEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ type: 'uuid', name: 'game_id' })
  gameId!: string;

  @Column({ type: 'uuid', name: 'player_id' })
  playerId!: string;

  @Column({ type: 'smallint' })
  seat!: number;

  @Column({ type: 'text' })
  nickname!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
