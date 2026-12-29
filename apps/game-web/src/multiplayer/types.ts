import type { GameView } from '@bombcat/game-core';

export interface GuestSession {
  guestId: string;
  displayName: string;
  sessionToken: string;
  expiresAt: number;
}

export interface RoomMemberView {
  playerId: string;
  nickname: string;
  seat: number;
  joinSequence: number;
  isReady: boolean;
  online: boolean;
  isHost: boolean;
  eliminated: boolean;
  isSpectator: boolean;
}

export interface VoteEntryView {
  playerId: string;
  choice: 'approve' | 'reject' | 'pending';
  votedAt: number | null;
  implicit: boolean;
}

export interface VoteView {
  voteId: string;
  status: 'active';
  initiatorPlayerId: string;
  startedAt: number;
  deadlineAt: number;
  remainingMs: number;
  resumeStatus: 'waiting' | 'playing';
  entries: VoteEntryView[];
}

export interface GameResultSummary {
  gameId: string;
  gameNo: number;
  outcome: 'finished' | 'abandoned';
  reason: string;
  winnerPlayerId: string | null;
  winnerDisqualified: boolean;
  endedAt: number;
}

export interface RoomView {
  roomId: string;
  roomCode: string;
  status: 'waiting' | 'playing' | 'voting' | 'finished' | 'dissolved' | 'closed';
  ownerPlayerId: string | null;
  targetPlayerCount: number;
  roomVersion: number;
  members: RoomMemberView[];
  createdAt: number;
  waitingStartedAt: number | null;
  finishedAt: number | null;
  dissolvedAt: number | null;
  lastGame: GameResultSummary | null;
  vote: VoteView | null;
  lastVote: unknown;
}

export interface SocketAck {
  ok: boolean;
  code?: string;
  message?: string;
  requestId?: string | null;
  roomVersion?: number;
  stateVersion?: number;
  retryable?: boolean;
  resyncRequired?: boolean;
  data?: unknown;
}

export interface GameEndedPayload {
  gameId: string;
  result: GameResultSummary;
  publicEvents: Array<{ seq: number; kind: string; message: string }>;
  room: RoomView;
}

export interface TurnClock {
  gameId: string;
  turnNumber: number;
  playerId: string;
  stateVersion: number;
  remainingMs: number;
  deadlineAt: number | null;
}

export type MultiplayerGameView = GameView & {
  turnClock?: TurnClock;
  roomVersion: number;
  isSpectator: boolean;
  eliminated: boolean;
};
