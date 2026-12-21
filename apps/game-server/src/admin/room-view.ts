/** 房间快照解析辅助：后台只读取公开成员、投票与上一局摘要，不触碰游戏私有状态。 */
export interface RoomSnapshotState {
  players?: Array<{
    playerId?: string;
    nickname?: string;
    seat?: number;
    joinSequence?: number;
    isReady?: boolean;
    connection?: string;
    eliminated?: boolean;
    isSpectator?: boolean;
    joinedAt?: number;
  }>;
  vote?: {
    voteId?: string;
    initiatorPlayerId?: string;
    startedAt?: number;
    deadlineAt?: number;
    resumeStatus?: string;
    eligiblePlayerIds?: string[];
    ballots?: Array<{ playerId?: string; choice?: string; votedAt?: number; implicit?: boolean }>;
  } | null;
  lastVote?: unknown;
  lastGame?: unknown;
}

function number(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseSnapshotState(snapshot: unknown): RoomSnapshotState {
  if (!snapshot || typeof snapshot !== 'object') return {};
  const state = (snapshot as { state?: unknown }).state;
  return state && typeof state === 'object' ? (state as RoomSnapshotState) : {};
}

export interface RoomMember {
  playerId: string;
  nickname: string;
  seat: number;
  joinSequence: number;
  isReady: boolean;
  online: boolean;
  eliminated: boolean;
  isSpectator: boolean;
  joinedAt: number;
}

export function parseRoomMembers(snapshot: unknown): RoomMember[] {
  const players = parseSnapshotState(snapshot).players ?? [];
  return players
    .filter(player => typeof player.playerId === 'string')
    .map(player => ({
      playerId: player.playerId as string,
      nickname: typeof player.nickname === 'string' ? player.nickname : '',
      seat: number(player.seat),
      joinSequence: number(player.joinSequence),
      isReady: player.isReady === true,
      online: player.connection === 'online',
      eliminated: player.eliminated === true,
      isSpectator: player.isSpectator === true,
      joinedAt: number(player.joinedAt),
    }));
}

export interface RoomVote {
  voteId: string;
  initiatorPlayerId: string;
  startedAt: number;
  deadlineAt: number;
  resumeStatus: string;
  entries: Array<{ playerId: string; choice: string; votedAt: number | null; implicit: boolean }>;
}

export function parseRoomVote(snapshot: unknown): RoomVote | null {
  const vote = parseSnapshotState(snapshot).vote;
  if (!vote || typeof vote !== 'object') return null;
  const eligible = Array.isArray(vote.eligiblePlayerIds) ? vote.eligiblePlayerIds : [];
  const ballots = Array.isArray(vote.ballots) ? vote.ballots : [];
  return {
    voteId: String(vote.voteId ?? ''),
    initiatorPlayerId: String(vote.initiatorPlayerId ?? ''),
    startedAt: number(vote.startedAt),
    deadlineAt: number(vote.deadlineAt),
    resumeStatus: String(vote.resumeStatus ?? ''),
    entries: eligible.map(playerId => {
      const ballot = ballots.find(item => item.playerId === playerId);
      return {
        playerId,
        choice: ballot?.choice ?? 'pending',
        votedAt: ballot?.votedAt ?? null,
        implicit: ballot?.implicit === true,
      };
    }),
  };
}
