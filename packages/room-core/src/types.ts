/** 房间可容纳的玩家人数范围，与产品决策 D-10 / 规则一致。 */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;

/** 解散投票倒计时，按 D-08 / P-16 固定为 2 分钟。 */
export const VOTE_DURATION_MS = 2 * 60 * 1000;

/** 等待房间无有效连接满 30 分钟后符合回收条件（P-07）。 */
export const WAITING_ROOM_RECLAIM_MS = 30 * 60 * 1000;

/** 已结束房间满 24 小时后符合回收条件（P-07）。 */
export const FINISHED_ROOM_RETENTION_MS = 24 * 60 * 60 * 1000;

/** 已结束与废弃对局记录保留 90 天（P-08、P-21-7）。 */
export const GAME_RECORD_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/** 昵称长度限制（P-12）。 */
export const NICKNAME_MIN_LENGTH = 1;
export const NICKNAME_MAX_LENGTH = 24;

/** 房间号长度（D-14、P-06）。 */
export const ROOM_CODE_LENGTH = 6;

export type PlayerCount = 2 | 3 | 4 | 5;

/**
 * 房间生命周期状态。
 * waiting 既包含首局等待，也包含连续多局回到的等待；finished 表示当前一局已结束、等待房主决定再来一局或关闭。
 * 房间状态与对局状态（game-core 的 phase / stateVersion）是两套独立概念。
 */
export type RoomStatus = 'waiting' | 'playing' | 'voting' | 'finished' | 'dissolved' | 'closed';

/** 玩家连接状态。连接断开不等于主动退出，也不释放座位。 */
export type ConnectionState = 'online' | 'offline';

/** 进行中解散投票的状态。 */
export type VoteStatus = 'active';

/** 已结束投票的结果状态。 */
export type VoteResultStatus = 'approved' | 'rejected' | 'expired';

export type VoteChoice = 'approve' | 'reject';

/** 对局结束方式：正常结束或废弃。 */
export type GameOutcome = 'finished' | 'abandoned';

/** 对局结束原因。正常结束固定为 normal_win。 */
export type GameEndReason = 'normal_win' | 'last_player_left' | 'dissolution_vote_passed';

/** 房间解散原因。 */
export type RoomDissolveReason = 'vote_passed' | 'vote_timeout' | 'last_player_left';

/** 房主转移原因。 */
export type HostTransferReason = 'host_left' | 'host_disconnected' | 'vote_rejected';

/** 上一局胜者失去下一局先手候选资格的原因。 */
export type WinnerDisqualifyReason = 'left' | 'disconnected';

/** 房间关闭原因。 */
export type RoomCloseReason = 'waiting_empty_timeout' | 'finished_retention' | 'dissolved_archived';

/**
 * 房间玩家。
 * 只保存仍在座（未离开、未被移除）的玩家；离开后释放座位并从列表移除，重新加入按新玩家处理。
 * connectionId 是传输中立的连接引用，不是 Socket 实例。
 */
export interface RoomPlayer {
  playerId: string;
  nickname: string;
  /** 1 至 5，房间内唯一。 */
  seat: number;
  /** 加入顺序，房间内唯一且单调递增；断线重连不改变，离开后重新加入重新分配。 */
  joinSequence: number;
  isReady: boolean;
  connection: ConnectionState;
  connectionId: string | null;
  /** 是否已在当前局被淘汰；被淘汰玩家保留座位并成为观战者。 */
  eliminated: boolean;
  /** 是否为观战者；与 eliminated 同步。 */
  isSpectator: boolean;
  /** 加入时间（毫秒时间戳），用于判断是否为「本轮 waiting 开始后加入的新玩家」。 */
  joinedAt: number;
}

/** 当前进行中的对局关联信息。只保存房间需要的元数据，不保存任何游戏私有状态。 */
export interface GameReference {
  gameId: string;
  gameNo: number;
  startPlayerId: string;
  startedAt: number;
}

/** 已结束（含废弃）对局的结果摘要。 */
export interface GameResultSummary {
  gameId: string;
  gameNo: number;
  outcome: GameOutcome;
  reason: GameEndReason;
  winnerPlayerId: string | null;
  /** 上一局胜者是否已失去下一局先手候选资格（断线或离开）。 */
  winnerDisqualified: boolean;
  endedAt: number;
}

/** 一名玩家在解散投票中的票型。超时未投票的选票以 implicit=true 补记为同意。 */
export interface VoteBallot {
  playerId: string;
  choice: VoteChoice;
  votedAt: number;
  implicit: boolean;
}

/** 进行中的解散投票。只使用绝对截止时间，不依赖进程内定时器。 */
export interface DissolutionVote {
  voteId: string;
  initiatorPlayerId: string;
  startedAt: number;
  deadlineAt: number;
  /** 投票结束后房间恢复到的状态。 */
  resumeStatus: 'waiting' | 'playing';
  /** 创建投票时冻结的投票名册，包含全部在座玩家（含已淘汰观战者）。 */
  eligiblePlayerIds: string[];
  ballots: VoteBallot[];
}

/** 最近一次已结束的投票摘要。 */
export interface VoteResult {
  voteId: string;
  status: VoteResultStatus;
  initiatorPlayerId: string;
  startedAt: number;
  deadlineAt: number;
  endedAt: number;
  resumeStatus: 'waiting' | 'playing';
  ballots: VoteBallot[];
}

/**
 * 房间领域状态。
 * 房间版本 roomVersion 与游戏状态版本 stateVersion 完全分离：前者由房间成功转换单调递增，
 * 后者由 game-core 维护，本结构不保存也不推导游戏状态版本。
 */
export interface RoomState {
  roomId: string;
  /** 六位房间号，由服务端生成并保证唯一；领域包只做格式校验，不生成、不查重。 */
  roomCode: string;
  status: RoomStatus;
  /** 房主玩家 ID；房间无在座玩家时为 null。 */
  ownerPlayerId: string | null;
  targetPlayerCount: PlayerCount;
  players: RoomPlayer[];
  nextJoinSequence: number;
  /** 房间状态版本，创建时为 0，每次成功且产生变化的转换加 1。 */
  roomVersion: number;
  createdAt: number;
  /** 本轮等待状态开始时间，用于 P-19 判定「本轮新玩家」。 */
  waitingStartedAt: number | null;
  /** 等待房间无在线连接时的起点，用于 30 分钟回收判断；非 waiting 状态为 null。 */
  waitingEmptySince: number | null;
  currentGame: GameReference | null;
  lastGame: GameResultSummary | null;
  vote: DissolutionVote | null;
  lastVote: VoteResult | null;
  finishedAt: number | null;
  dissolvedAt: number | null;
  closedAt: number | null;
}

/** 昵称敏感词过滤接口。领域包不内置词库，由服务端注入真实实现。 */
export interface NicknameFilter {
  /** 返回 true 表示允许通过；false 表示命中敏感词需要拒绝。 */
  isAllowed(nickname: string): boolean;
}

/** 领域事件：供服务端转换为推送、日志或审计，不代表 Socket.IO 协议事件名。 */
export type RoomEvent =
  | { type: 'room_created'; roomId: string; ownerPlayerId: string; targetPlayerCount: PlayerCount }
  | { type: 'player_joined'; playerId: string; seat: number; joinSequence: number; nickname: string }
  | { type: 'player_left'; playerId: string; seat: number }
  | { type: 'player_removed'; playerId: string; seat: number; removedByPlayerId: string }
  | { type: 'player_eliminated'; playerId: string }
  | { type: 'host_transferred'; fromPlayerId: string; toPlayerId: string; reason: HostTransferReason }
  | { type: 'ready_changed'; playerId: string; ready: boolean }
  | {
      type: 'winner_disqualified';
      gameId: string;
      winnerPlayerId: string;
      reason: WinnerDisqualifyReason;
    }
  | { type: 'game_started'; gameId: string; gameNo: number; startPlayerId: string }
  | {
      type: 'game_finished';
      gameId: string;
      gameNo: number;
      winnerPlayerId: string;
      winnerDisqualified: boolean;
    }
  | { type: 'game_abandoned'; gameId: string; gameNo: number; reason: GameEndReason }
  | {
      type: 'vote_started';
      voteId: string;
      initiatorPlayerId: string;
      deadlineAt: number;
      resumeStatus: 'waiting' | 'playing';
    }
  | { type: 'vote_cast'; voteId: string; playerId: string; choice: VoteChoice; implicit: boolean }
  | { type: 'vote_rejected'; voteId: string }
  | { type: 'vote_approved'; voteId: string }
  | { type: 'vote_expired'; voteId: string }
  | { type: 'room_waiting'; waitingStartedAt: number }
  | { type: 'room_dissolved'; reason: RoomDissolveReason }
  | { type: 'room_closed'; reason: RoomCloseReason }
  | { type: 'player_disconnected'; playerId: string }
  | { type: 'player_reconnected'; playerId: string; replacedConnectionId: string | null };

/**
 * 副作用意图：领域包只描述「服务端需要做什么」，不执行任何外部动作。
 */
export type RoomEffect =
  | { type: 'disconnect_replaced_connection'; playerId: string; connectionId: string }
  | { type: 'notify_player_removed'; playerId: string }
  | { type: 'clear_game_snapshot'; gameId: string; gameNo: number }
  | { type: 'schedule_vote_deadline'; voteId: string; deadlineAt: number }
  | { type: 'cancel_vote_deadline'; voteId: string };

/** 开局计划：交给服务端生成 seed、创建并持久化真实对局。 */
export interface GameStartPlan {
  roomId: string;
  /** 生成计划时的房间版本，确认开局时必须与当前版本一致，避免使用过期计划。 */
  roomVersion: number;
  gameNo: number;
  targetPlayerCount: PlayerCount;
  startPlayerId: string;
  /** 按座位升序排列的玩家 ID，服务端据此创建对局席位。 */
  playerOrder: string[];
}
