import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** 游客身份：首发不需要注册，游客长期存在，平台之间不互通。 */
@Entity('guests')
export class GuestEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'text', default: 'active' })
  status!: 'active' | 'blocked';

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'last_seen_at' })
  lastSeenAt!: Date;
}

/** 游客会话：数据库只保存令牌哈希，令牌明文只返回给客户端一次。 */
@Entity('guest_sessions')
@Index('idx_guest_sessions_guest', ['guestId', 'createdAt'])
export class GuestSessionEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'guest_id' })
  guestId!: string;

  @Index('uq_guest_sessions_token_hash', { unique: true })
  @Column({ type: 'text', name: 'token_hash' })
  tokenHash!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', name: 'revoked_at', nullable: true })
  revokedAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'last_seen_at' })
  lastSeenAt!: Date;
}

/** 房间主表：房间领域状态整体保存在 snapshot JSONB 中，版本列用于乐观并发与快速查询。 */
@Entity('rooms')
@Index('idx_rooms_status', ['status'])
@Index('idx_rooms_vote_deadline', ['voteDeadlineAt'])
export class RoomEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Index('uq_rooms_code', { unique: true })
  @Column({ type: 'varchar', length: 6 })
  code!: string;

  @Column({ type: 'text' })
  status!: string;

  @Column({ type: 'uuid', name: 'host_player_id', nullable: true })
  hostPlayerId!: string | null;

  @Column({ type: 'smallint', name: 'target_player_count' })
  targetPlayerCount!: number;

  @Column({ type: 'bigint', name: 'row_version' })
  rowVersion!: string;

  @Column({ type: 'jsonb' })
  snapshot!: object;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;

  @Column({ type: 'timestamptz', name: 'waiting_started_at', nullable: true })
  waitingStartedAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'waiting_empty_since', nullable: true })
  waitingEmptySince!: Date | null;

  @Column({ type: 'timestamptz', name: 'finished_at', nullable: true })
  finishedAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'dissolved_at', nullable: true })
  dissolvedAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'closed_at', nullable: true })
  closedAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'vote_deadline_at', nullable: true })
  voteDeadlineAt!: Date | null;

  @Column({ type: 'text', name: 'recovery_error', nullable: true })
  recoveryError!: string | null;
}

/** 对局主表：进行中保存完整权威快照，结束后清空 state 并保留结果与公开事件。 */
@Entity('games')
@Index('uq_games_room_no', ['roomId', 'gameNo'], { unique: true })
@Index('idx_games_status', ['status'])
@Index('idx_games_ended', ['endedAt'])
export class GameEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'room_id' })
  roomId!: string;

  @Column({ type: 'integer', name: 'game_no' })
  gameNo!: number;

  @Column({ type: 'uuid', name: 'start_player_id', nullable: true })
  startPlayerId!: string | null;

  @Column({ type: 'text' })
  status!: 'playing' | 'finished' | 'abandoned';

  @Column({ type: 'integer', name: 'state_schema_version' })
  stateSchemaVersion!: number;

  @Column({ type: 'jsonb', nullable: true })
  state!: object | null;

  @Column({ type: 'bigint', name: 'state_version' })
  stateVersion!: string;

  @Column({ type: 'bigint' })
  seed!: string;

  @Column({ type: 'uuid', name: 'winner_player_id', nullable: true })
  winnerPlayerId!: string | null;

  @Column({ type: 'boolean', name: 'winner_disqualified', default: false })
  winnerDisqualified!: boolean;

  @Column({ type: 'text', name: 'winner_disqualified_reason', nullable: true })
  winnerDisqualifiedReason!: 'left' | 'disconnected' | null;

  @Column({ type: 'jsonb', name: 'result_summary', nullable: true })
  resultSummary!: object | null;

  @Column({ type: 'jsonb', name: 'public_events', default: () => "'[]'::jsonb" })
  publicEvents!: object;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;

  @Column({ type: 'timestamptz', name: 'ended_at', nullable: true })
  endedAt!: Date | null;
}

/** 游戏动作幂等记录：唯一键 (game_id, player_id, req_id) 是数据库级幂等保证。 */
@Entity('game_actions')
@Index('uq_game_actions_request', ['gameId', 'playerId', 'reqId'], { unique: true })
@Index('idx_actions_game_version', ['gameId', 'stateVersion'])
export class GameActionEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ type: 'uuid', name: 'game_id' })
  gameId!: string;

  @Column({ type: 'uuid', name: 'room_id' })
  roomId!: string;

  @Column({ type: 'uuid', name: 'player_id' })
  playerId!: string;

  @Column({ type: 'text', name: 'req_id' })
  reqId!: string;

  @Column({ type: 'text', name: 'action_type' })
  actionType!: string;

  @Column({ type: 'bigint', name: 'state_version' })
  stateVersion!: string;

  @Column({ type: 'text', name: 'result_code' })
  resultCode!: string;

  @Column({ type: 'jsonb', name: 'action_payload', nullable: true })
  actionPayload!: object | null;

  @Column({ type: 'jsonb', name: 'result', nullable: true })
  result!: object | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
