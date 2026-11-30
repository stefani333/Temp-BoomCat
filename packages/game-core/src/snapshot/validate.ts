import {
  CARD_COUNTS,
  CARD_NAME_OPTIONS,
  CAT_NAMES,
  type Awaiting,
  type Card,
  type CardType,
  type GameEvent,
  type GameState,
  type PendingAction,
  type PendingKind,
  type Phase,
  type Player,
  type ProcessedActionRecord,
} from '../types';
import {
  SNAPSHOT_SCHEMA_VERSION,
  type GameSnapshot,
  type SnapshotErrorCode,
} from './types';
import {
  MAX_LEGACY_PROCESSED_ACTIONS,
  MAX_PROCESSED_ACTIONS_PER_PLAYER,
  MAX_TOTAL_PROCESSED_ACTIONS,
} from '../idempotency';

const PHASES: readonly Phase[] = ['lobby', 'playing', 'finished'];
const CARD_TYPES: readonly CardType[] = [
  'bomb',
  'defuse',
  'nope',
  'favor',
  'attack',
  'skip',
  'shuffle',
  'seeFuture',
  'cat',
];
const PENDING_KINDS: readonly PendingKind[] = [
  'favor',
  'attack',
  'skip',
  'shuffle',
  'seeFuture',
  'comboTwo',
  'comboThree',
  'comboFive',
  'bomb',
];
const AWAITINGS: readonly Awaiting[] = [
  'counter',
  'favorGive',
  'seeFutureAck',
  'bombDecision',
  'bombInsert',
];
const NAMED_CARD_KEYS = new Set(CARD_NAME_OPTIONS.map((option) => option.key));

/** 整套牌固定 56 张，来自 CARD_COUNTS。 */
export const TOTAL_CARD_COUNT = Object.values(CARD_COUNTS).reduce((sum, count) => sum + count, 0);

const SNAPSHOT_KEYS = ['schemaVersion', 'gameId', 'roomId', 'state'] as const;
const STATE_KEYS: readonly string[] = [
  'gameId',
  'roomId',
  'phase',
  'players',
  'drawPile',
  'discardPile',
  'removedPile',
  'currentPlayerId',
  'turnsRemaining',
  'turnNumber',
  'cardsPlayedThisTurn',
  'pending',
  'winnerPlayerId',
  'hostId',
  'targetPlayerCount',
  'startPlayerId',
  'eventLog',
  'rngState',
  'stateVersion',
  'stepCount',
  'processedActions',
];
const PROCESSED_ACTION_KEYS = ['actionId', 'playerId', 'result'];
const ACTION_RESULT_KEYS = ['ok'];
const PLAYER_KEYS = ['id', 'seat', 'name', 'isBot', 'isHost', 'ready', 'alive', 'hand'];
const CARD_KEYS = ['id', 'type', 'cat'];
const PENDING_KEYS = [
  'id',
  'kind',
  'sourcePlayerId',
  'targetPlayerId',
  'namedCardName',
  'discardCardId',
  'playedCards',
  'drawnBomb',
  'seenCards',
  'awaiting',
  'counterQueue',
  'counterStack',
];
const EVENT_KEYS = ['seq', 'kind', 'message', 'privateTo'];
const COUNTER_ENTRY_KEYS = ['playerId', 'cardId'];

export class SnapshotValidationError extends Error {
  constructor(
    readonly code: SnapshotErrorCode,
    readonly path: string,
    readonly detail: string
  ) {
    super(`${code} @ ${path}: ${detail}`);
    this.name = 'SnapshotValidationError';
  }
}

export function failValidation(code: SnapshotErrorCode, path: string, detail: string): never {
  throw new SnapshotValidationError(code, path, detail);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function expectObject(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainObject(value)) {
    failValidation('invalid_type', path, '必须是普通对象');
  }
  return value;
}

function assertAllowedKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  path: string
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(record)) {
    if (!allowedSet.has(key)) {
      failValidation('unknown_field', `${path}.${key}`, '存在未定义的字段');
    }
  }
}

function requirePresent(record: Record<string, unknown>, key: string, path: string): void {
  if (!(key in record)) {
    failValidation('missing_field', `${path}.${key}`, '缺少必填字段');
  }
}

function readString(record: Record<string, unknown>, key: string, path: string): string {
  requirePresent(record, key, path);
  const value = record[key];
  if (typeof value !== 'string') {
    failValidation('invalid_type', `${path}.${key}`, '必须是字符串');
  }
  return value;
}

function readNonEmptyString(record: Record<string, unknown>, key: string, path: string): string {
  const value = readString(record, key, path);
  if (value.length === 0) {
    failValidation('invalid_type', `${path}.${key}`, '不能为空字符串');
  }
  return value;
}

function readBoolean(record: Record<string, unknown>, key: string, path: string): boolean {
  requirePresent(record, key, path);
  const value = record[key];
  if (typeof value !== 'boolean') {
    failValidation('invalid_type', `${path}.${key}`, '必须是布尔值');
  }
  return value;
}

function readInt(
  record: Record<string, unknown>,
  key: string,
  path: string,
  min: number,
  max: number
): number {
  requirePresent(record, key, path);
  const value = record[key];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    failValidation('invalid_type', `${path}.${key}`, '必须是整数');
  }
  if (value < min || value > max) {
    failValidation('invalid_type', `${path}.${key}`, `必须在 ${min} 到 ${max} 之间`);
  }
  return value;
}

function readNullableString(
  record: Record<string, unknown>,
  key: string,
  path: string
): string | null {
  requirePresent(record, key, path);
  const value = record[key];
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string' || value.length === 0) {
    failValidation('invalid_type', `${path}.${key}`, '必须是 null 或非空字符串');
  }
  return value;
}

function readArray(record: Record<string, unknown>, key: string, path: string): unknown[] {
  requirePresent(record, key, path);
  const value = record[key];
  if (!Array.isArray(value)) {
    failValidation('invalid_type', `${path}.${key}`, '必须是数组');
  }
  return value;
}

function readEnum<T extends string>(
  record: Record<string, unknown>,
  key: string,
  path: string,
  allowed: readonly T[],
  code: SnapshotErrorCode = 'invalid_enum'
): T {
  const value = readString(record, key, path);
  if (!(allowed as readonly string[]).includes(value)) {
    failValidation(code, `${path}.${key}`, `取值必须是 ${allowed.join(' / ')} 之一`);
  }
  return value as T;
}

function readOptionalString(
  record: Record<string, unknown>,
  key: string,
  path: string
): string | undefined {
  if (!(key in record)) {
    return undefined;
  }
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    failValidation('invalid_type', `${path}.${key}`, '必须是非空字符串');
  }
  return value;
}

function readCard(value: unknown, path: string): Card {
  const record = expectObject(value, path);
  assertAllowedKeys(record, CARD_KEYS, path);
  const id = readNonEmptyString(record, 'id', path);
  const type = readEnum(record, 'type', path, CARD_TYPES);
  if (type === 'cat') {
    const cat = readEnum(record, 'cat', path, CAT_NAMES);
    return { id, type, cat };
  }
  if ('cat' in record) {
    failValidation('unknown_field', `${path}.cat`, '非特殊猫咪卡牌不应包含 cat 字段');
  }
  return { id, type };
}

function readCardList(record: Record<string, unknown>, key: string, path: string): Card[] {
  return readArray(record, key, path).map((item, index) => readCard(item, `${path}.${key}[${index}]`));
}

/**
 * 读取幂等记录。只允许成功结果：失败动作不占用 actionId，不应出现在快照里。
 */
function readProcessedAction(value: unknown, path: string): ProcessedActionRecord {
  const record = expectObject(value, path);
  assertAllowedKeys(record, PROCESSED_ACTION_KEYS, path);
  const actionId = readNonEmptyString(record, 'actionId', path);
  const playerId = readNullableString(record, 'playerId', path);
  requirePresent(record, 'result', path);
  const resultRecord = expectObject(record.result, `${path}.result`);
  assertAllowedKeys(resultRecord, ACTION_RESULT_KEYS, `${path}.result`);
  requirePresent(resultRecord, 'ok', `${path}.result`);
  if (resultRecord.ok !== true) {
    failValidation('state_contradiction', `${path}.result.ok`, '只应记录成功动作的结果');
  }
  return { actionId, playerId, result: { ok: true } };
}

function readPlayer(value: unknown, path: string): Player {
  const record = expectObject(value, path);
  assertAllowedKeys(record, PLAYER_KEYS, path);
  const id = readNonEmptyString(record, 'id', path);
  const seat = readInt(record, 'seat', path, 1, 5);
  const name = readString(record, 'name', path);
  const isBot = readBoolean(record, 'isBot', path);
  const isHost = readBoolean(record, 'isHost', path);
  const ready = readBoolean(record, 'ready', path);
  const alive = readBoolean(record, 'alive', path);
  const hand = readCardList(record, 'hand', path);
  return { id, seat, name, isBot, isHost, ready, alive, hand };
}

function readAwaitingForKind(record: Record<string, unknown>, path: string, kind: PendingKind): Awaiting {
  const awaiting = readEnum(record, 'awaiting', path, AWAITINGS);
  const allowed: Record<PendingKind, readonly Awaiting[]> = {
    favor: ['counter', 'favorGive'],
    attack: ['counter'],
    skip: ['counter'],
    shuffle: ['counter'],
    seeFuture: ['counter', 'seeFutureAck'],
    comboTwo: ['counter'],
    comboThree: ['counter'],
    comboFive: ['counter'],
    bomb: ['bombDecision', 'bombInsert'],
  };
  if (!allowed[kind].includes(awaiting)) {
    failValidation(
      'invalid_pending',
      `${path}.awaiting`,
      `待处理类型 ${kind} 不能处于 ${awaiting} 状态`
    );
  }
  return awaiting;
}

function readPending(value: unknown, path: string): PendingAction {
  if (value === null) {
    failValidation('invalid_pending', path, '待处理动作不能为 null');
  }
  const record = expectObject(value, path);
  assertAllowedKeys(record, PENDING_KEYS, path);
  const id = readNonEmptyString(record, 'id', path);
  const kind = readEnum(record, 'kind', path, PENDING_KINDS);
  const sourcePlayerId = readNonEmptyString(record, 'sourcePlayerId', path);
  const awaiting = readAwaitingForKind(record, path, kind);
  const targetPlayerId = readOptionalString(record, 'targetPlayerId', path);
  const namedCardName = readOptionalString(record, 'namedCardName', path);
  const discardCardId = readOptionalString(record, 'discardCardId', path);
  const playedCards = readCardList(record, 'playedCards', path);
  const counterQueue = readArray(record, 'counterQueue', path).map((item, index) => {
    if (typeof item !== 'string' || item.length === 0) {
      failValidation('invalid_type', `${path}.counterQueue[${index}]`, '必须是玩家 ID 字符串');
    }
    return item;
  });
  const counterStack = readArray(record, 'counterStack', path).map((item, index) => {
    const entryPath = `${path}.counterStack[${index}]`;
    const entry = expectObject(item, entryPath);
    assertAllowedKeys(entry, COUNTER_ENTRY_KEYS, entryPath);
    return {
      playerId: readNonEmptyString(entry, 'playerId', entryPath),
      cardId: readNonEmptyString(entry, 'cardId', entryPath),
    };
  });

  let drawnBomb: Card | undefined;
  if ('drawnBomb' in record) {
    drawnBomb = readCard(record.drawnBomb, `${path}.drawnBomb`);
  }
  let seenCards: Card[] | undefined;
  if ('seenCards' in record) {
    seenCards = readCardList(record, 'seenCards', path);
  }

  const needsTarget = kind === 'favor' || kind === 'comboTwo' || kind === 'comboThree';
  if (needsTarget && !targetPlayerId) {
    failValidation('invalid_pending', `${path}.targetPlayerId`, `${kind} 必须指定目标玩家`);
  }
  if (!needsTarget && targetPlayerId) {
    failValidation('invalid_pending', `${path}.targetPlayerId`, `${kind} 不应包含目标玩家`);
  }
  if (kind === 'comboThree') {
    if (!namedCardName) {
      failValidation('invalid_pending', `${path}.namedCardName`, '三张组合必须指定卡牌名称');
    }
    if (!NAMED_CARD_KEYS.has(namedCardName)) {
      failValidation('invalid_pending', `${path}.namedCardName`, '指定的卡牌名称不在允许范围内');
    }
  } else if (namedCardName) {
    failValidation('invalid_pending', `${path}.namedCardName`, `${kind} 不应指定卡牌名称`);
  }
  if (kind === 'comboFive') {
    if (!discardCardId) {
      failValidation('invalid_pending', `${path}.discardCardId`, '五张组合必须指定弃牌');
    }
  } else if (discardCardId) {
    failValidation('invalid_pending', `${path}.discardCardId`, `${kind} 不应指定弃牌`);
  }
  if (kind === 'bomb') {
    if (!drawnBomb) {
      failValidation('invalid_pending', `${path}.drawnBomb`, '炸弹猫处理必须记录抽到的炸弹猫');
    }
    if (playedCards.length > 0) {
      failValidation('invalid_pending', `${path}.playedCards`, '炸弹猫处理不应包含打出的卡牌');
    }
    if (counterQueue.length > 0 || counterStack.length > 0) {
      failValidation('invalid_pending', path, '炸弹猫处理不应存在反制队列或反制记录');
    }
    if (seenCards) {
      failValidation('invalid_pending', `${path}.seenCards`, '炸弹猫处理不应包含预见的卡牌');
    }
  } else {
    if (drawnBomb) {
      failValidation('invalid_pending', `${path}.drawnBomb`, `${kind} 不应包含抽到的炸弹猫`);
    }
    if (playedCards.length === 0) {
      failValidation('invalid_pending', `${path}.playedCards`, `${kind} 必须记录打出的卡牌`);
    }
  }
  if (kind === 'seeFuture') {
    if (awaiting === 'seeFutureAck') {
      if (!seenCards || seenCards.length === 0) {
        failValidation('invalid_pending', `${path}.seenCards`, '预见未来确认阶段必须包含已查看的卡牌');
      }
      if (seenCards.length > 3) {
        failValidation('invalid_pending', `${path}.seenCards`, '预见未来最多查看三张卡牌');
      }
    } else if (seenCards) {
      failValidation('invalid_pending', `${path}.seenCards`, '反制阶段不应包含已查看的卡牌');
    }
  }
  if (awaiting === 'counter') {
    if (counterQueue.length === 0) {
      failValidation('invalid_pending', `${path}.counterQueue`, '反制阶段必须有待响应玩家');
    }
  } else if (counterQueue.length > 0) {
    failValidation('invalid_pending', `${path}.counterQueue`, '非反制阶段不应存在待响应玩家');
  }

  return {
    id,
    kind,
    sourcePlayerId,
    ...(targetPlayerId ? { targetPlayerId } : {}),
    ...(namedCardName ? { namedCardName } : {}),
    ...(discardCardId ? { discardCardId } : {}),
    playedCards,
    ...(drawnBomb ? { drawnBomb } : {}),
    ...(seenCards ? { seenCards } : {}),
    awaiting,
    counterQueue,
    counterStack,
  };
}

function readEvent(value: unknown, path: string, expectedSeq: number): GameEvent {
  const record = expectObject(value, path);
  assertAllowedKeys(record, EVENT_KEYS, path);
  const seq = readInt(record, 'seq', path, 1, Number.MAX_SAFE_INTEGER);
  if (seq !== expectedSeq) {
    failValidation('state_contradiction', `${path}.seq`, `事件序号必须连续，期望 ${expectedSeq}`);
  }
  const kind = readNonEmptyString(record, 'kind', path);
  const message = readString(record, 'message', path);
  const privateTo = readOptionalString(record, 'privateTo', path);
  return { seq, kind, message, ...(privateTo ? { privateTo } : {}) };
}

function collectCardZones(state: GameState): {
  cards: Array<{ card: Card; path: string }>;
  hands: Map<string, string[]>;
} {
  const cards: Array<{ card: Card; path: string }> = [];
  const hands = new Map<string, string[]>();
  state.players.forEach((player, index) => {
    hands.set(player.id, player.hand.map((card) => card.id));
    player.hand.forEach((card, cardIndex) => {
      cards.push({ card, path: `state.players[${index}].hand[${cardIndex}]` });
    });
  });
  state.drawPile.forEach((card, index) => cards.push({ card, path: `state.drawPile[${index}]` }));
  state.discardPile.forEach((card, index) =>
    cards.push({ card, path: `state.discardPile[${index}]` })
  );
  state.removedPile.forEach((card, index) =>
    cards.push({ card, path: `state.removedPile[${index}]` })
  );
  if (state.pending?.drawnBomb) {
    cards.push({ card: state.pending.drawnBomb, path: 'state.pending.drawnBomb' });
  }
  return { cards, hands };
}

function validateCardConservation(state: GameState): void {
  const { cards } = collectCardZones(state);
  const seen = new Map<string, string>();
  for (const entry of cards) {
    const existing = seen.get(entry.card.id);
    if (existing) {
      failValidation(
        'duplicate_card_id',
        entry.path,
        `卡牌 ID ${entry.card.id} 与 ${existing} 重复`
      );
    }
    seen.set(entry.card.id, entry.path);
  }

  if (state.phase === 'lobby') {
    if (cards.length !== 0) {
      failValidation('card_count_mismatch', 'state', `等待阶段不应持有卡牌，实际 ${cards.length} 张`);
    }
    return;
  }

  if (cards.length !== TOTAL_CARD_COUNT) {
    failValidation(
      'card_count_mismatch',
      'state',
      `卡牌总数必须为 ${TOTAL_CARD_COUNT}，实际 ${cards.length}`
    );
  }

  const counts = new Map<CardType, number>();
  for (const entry of cards) {
    counts.set(entry.card.type, (counts.get(entry.card.type) ?? 0) + 1);
  }
  for (const type of CARD_TYPES) {
    const expected = CARD_COUNTS[type];
    const actual = counts.get(type) ?? 0;
    if (actual !== expected) {
      failValidation(
        'card_type_mismatch',
        'state',
        `${type} 类卡牌数量应为 ${expected}，实际 ${actual}`
      );
    }
  }
}

function validatePendingReferences(state: GameState, playerIds: Set<string>): void {
  const pending = state.pending;
  if (!pending) {
    return;
  }
  const discardIds = new Set(state.discardPile.map((card) => card.id));
  const drawIds = new Set(state.drawPile.map((card) => card.id));
  const handIds = new Set(state.players.flatMap((player) => player.hand.map((card) => card.id)));

  if (!playerIds.has(pending.sourcePlayerId)) {
    failValidation('invalid_pending', 'state.pending.sourcePlayerId', '来源玩家不在房间内');
  }
  if (pending.targetPlayerId) {
    if (!playerIds.has(pending.targetPlayerId)) {
      failValidation('invalid_pending', 'state.pending.targetPlayerId', '目标玩家不在房间内');
    }
    if (pending.targetPlayerId === pending.sourcePlayerId) {
      failValidation('invalid_pending', 'state.pending.targetPlayerId', '目标玩家不能是来源玩家');
    }
  }

  pending.playedCards.forEach((card, index) => {
    if (!discardIds.has(card.id)) {
      failValidation(
        'state_contradiction',
        `state.pending.playedCards[${index}]`,
        `打出的卡牌 ${card.id} 必须位于弃牌堆`
      );
    }
    if (handIds.has(card.id)) {
      failValidation(
        'state_contradiction',
        `state.pending.playedCards[${index}]`,
        `打出的卡牌 ${card.id} 不能同时在手牌中`
      );
    }
  });

  pending.counterStack.forEach((entry, index) => {
    if (!playerIds.has(entry.playerId)) {
      failValidation(
        'invalid_pending',
        `state.pending.counterStack[${index}].playerId`,
        '反制玩家不在房间内'
      );
    }
    if (!discardIds.has(entry.cardId)) {
      failValidation(
        'state_contradiction',
        `state.pending.counterStack[${index}].cardId`,
        `反制卡牌 ${entry.cardId} 必须位于弃牌堆`
      );
    }
  });

  const queued = new Set<string>();
  pending.counterQueue.forEach((playerId, index) => {
    if (!playerIds.has(playerId)) {
      failValidation('invalid_pending', `state.pending.counterQueue[${index}]`, '待响应玩家不在房间内');
    }
    if (queued.has(playerId)) {
      failValidation('invalid_pending', `state.pending.counterQueue[${index}]`, '待响应玩家不能重复');
    }
    queued.add(playerId);
  });

  if (pending.discardCardId && !discardIds.has(pending.discardCardId)) {
    failValidation('invalid_pending', 'state.pending.discardCardId', '指定的弃牌不在弃牌堆中');
  }
  pending.seenCards?.forEach((card, index) => {
    if (!drawIds.has(card.id)) {
      failValidation(
        'state_contradiction',
        `state.pending.seenCards[${index}]`,
        `预见的卡牌 ${card.id} 必须仍位于抽牌堆`
      );
    }
  });
}

function validateStateConsistency(state: GameState): void {
  const playerIds = new Set<string>();
  const seats = new Set<number>();
  let hostCount = 0;

  state.players.forEach((player, index) => {
    const path = `state.players[${index}]`;
    if (playerIds.has(player.id)) {
      failValidation('duplicate_id', `${path}.id`, `玩家 ID ${player.id} 重复`);
    }
    playerIds.add(player.id);
    if (seats.has(player.seat)) {
      failValidation('duplicate_seat', `${path}.seat`, `座位 ${player.seat} 重复`);
    }
    seats.add(player.seat);
    if (player.isHost) {
      hostCount += 1;
      if (state.hostId !== player.id) {
        failValidation('state_contradiction', `${path}.isHost`, '房主标记与 hostId 不一致');
      }
    }
    if (!player.alive && player.hand.length > 0) {
      failValidation('state_contradiction', `${path}.hand`, '已淘汰玩家不应持有手牌');
    }
  });

  if (hostCount !== 1) {
    failValidation('state_contradiction', 'state.players', '必须且只能有一名房主');
  }
  if (!state.hostId || !playerIds.has(state.hostId)) {
    failValidation('state_contradiction', 'state.hostId', 'hostId 必须指向房间内的房主');
  }
  if (state.startPlayerId && !playerIds.has(state.startPlayerId)) {
    failValidation('state_contradiction', 'state.startPlayerId', '起始玩家不在房间内');
  }
  if (state.currentPlayerId && !playerIds.has(state.currentPlayerId)) {
    failValidation('state_contradiction', 'state.currentPlayerId', '当前玩家不在房间内');
  }
  if (state.winnerPlayerId) {
    if (!playerIds.has(state.winnerPlayerId)) {
      failValidation('state_contradiction', 'state.winnerPlayerId', '胜者不在房间内');
    }
    const winner = state.players.find((player) => player.id === state.winnerPlayerId);
    if (winner && !winner.alive) {
      failValidation('state_contradiction', 'state.winnerPlayerId', '胜者必须是存活玩家');
    }
  }

  const actionKeys = new Set<string>();
  state.processedActions.forEach((record, index) => {
    // 幂等键为「玩家 + actionId」：不同玩家的同名 actionId 是两条独立记录。
    const key = `${record.playerId ?? '*'}:${record.actionId}`;
    if (actionKeys.has(key)) {
      failValidation('duplicate_id', `state.processedActions[${index}].actionId`, '同一玩家的已处理动作 ID 重复');
    }
    actionKeys.add(key);
  });
  if (state.processedActions.length > state.stepCount) {
    failValidation('state_contradiction', 'state.processedActions', '已处理动作数不能超过步数');
  }

  // 幂等记录窗口：每个玩家与历史 null 桶各自有界，总量有明确上限。
  let legacyCount = 0;
  const perPlayerCounts = new Map<string, number>();
  for (const record of state.processedActions) {
    if (record.playerId === null) {
      legacyCount += 1;
      continue;
    }
    perPlayerCounts.set(record.playerId, (perPlayerCounts.get(record.playerId) ?? 0) + 1);
  }
  for (const count of perPlayerCounts.values()) {
    if (count > MAX_PROCESSED_ACTIONS_PER_PLAYER) {
      failValidation(
        'state_contradiction',
        'state.processedActions',
        `单个玩家的已处理动作记录超过窗口上限 ${MAX_PROCESSED_ACTIONS_PER_PLAYER} 条`
      );
    }
  }
  if (legacyCount > MAX_LEGACY_PROCESSED_ACTIONS) {
    failValidation(
      'state_contradiction',
      'state.processedActions',
      `历史无归属记录超过窗口上限 ${MAX_LEGACY_PROCESSED_ACTIONS} 条`
    );
  }
  if (state.processedActions.length > MAX_TOTAL_PROCESSED_ACTIONS) {
    failValidation(
      'state_contradiction',
      'state.processedActions',
      `已处理动作记录总量超过上限 ${MAX_TOTAL_PROCESSED_ACTIONS} 条`
    );
  }
  if (state.stateVersion > state.stepCount) {
    failValidation('state_contradiction', 'state.stateVersion', '状态版本不能超过步数');
  }

  const aliveCount = state.players.filter((player) => player.alive).length;
  if (state.phase === 'lobby') {
    if (state.pending) {
      failValidation('invalid_pending', 'state.pending', '等待阶段不应存在待处理动作');
    }
    if (state.currentPlayerId !== null) {
      failValidation('state_contradiction', 'state.currentPlayerId', '等待阶段不应有当前玩家');
    }
    if (state.winnerPlayerId !== null) {
      failValidation('state_contradiction', 'state.winnerPlayerId', '等待阶段不应有胜者');
    }
    if (state.turnNumber !== 0) {
      failValidation('state_contradiction', 'state.turnNumber', '等待阶段回合数必须为 0');
    }
    if (state.cardsPlayedThisTurn !== 0) {
      failValidation('state_contradiction', 'state.cardsPlayedThisTurn', '等待阶段出牌数必须为 0');
    }
    if (state.players.length > state.targetPlayerCount) {
      failValidation('state_contradiction', 'state.players', '等待阶段人数不能超过目标人数');
    }
    return;
  }

  if (state.players.length !== state.targetPlayerCount) {
    failValidation('state_contradiction', 'state.players', '开局后人数必须等于目标人数');
  }
  if (!state.startPlayerId) {
    failValidation('state_contradiction', 'state.startPlayerId', '开局后必须记录起始玩家');
  }
  if (state.players.some((player) => !player.ready)) {
    failValidation('state_contradiction', 'state.players', '开局后所有玩家必须已准备');
  }
  if (state.turnNumber < 1) {
    failValidation('state_contradiction', 'state.turnNumber', '开局后回合数必须大于 0');
  }

  if (state.phase === 'playing') {
    if (!state.currentPlayerId) {
      failValidation('state_contradiction', 'state.currentPlayerId', '进行中必须有当前玩家');
    }
    if (state.winnerPlayerId !== null) {
      failValidation('state_contradiction', 'state.winnerPlayerId', '进行中不应有胜者');
    }
    const current = state.players.find((player) => player.id === state.currentPlayerId);
    if (!current || !current.alive) {
      failValidation('state_contradiction', 'state.currentPlayerId', '当前玩家必须存活');
    }
    if (aliveCount < 2) {
      failValidation('state_contradiction', 'state.players', '进行中至少需要两名存活玩家');
    }
  } else {
    if (state.pending) {
      failValidation('invalid_pending', 'state.pending', '已结束对局不应存在待处理动作');
    }
    if (state.currentPlayerId && !playerIds.has(state.currentPlayerId)) {
      failValidation('state_contradiction', 'state.currentPlayerId', '当前玩家不在房间内');
    }
  }

  validatePendingReferences(state, playerIds);
}

export function validateSnapshot(input: unknown): GameSnapshot {
  const record = expectObject(input, 'snapshot');
  assertAllowedKeys(record, SNAPSHOT_KEYS, 'snapshot');
  requirePresent(record, 'schemaVersion', 'snapshot');
  if (record.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    failValidation(
      'invalid_schema_version',
      'snapshot.schemaVersion',
      `校验入口只接受版本 ${SNAPSHOT_SCHEMA_VERSION}`
    );
  }
  const gameId = readNonEmptyString(record, 'gameId', 'snapshot');
  const roomId = readNonEmptyString(record, 'roomId', 'snapshot');
  requirePresent(record, 'state', 'snapshot');
  const stateRecord = expectObject(record.state, 'snapshot.state');
  assertAllowedKeys(stateRecord, STATE_KEYS, 'state');

  for (const key of STATE_KEYS) {
    requirePresent(stateRecord, key, 'state');
  }

  const stateGameId = readNonEmptyString(stateRecord, 'gameId', 'state');
  const stateRoomId = readNonEmptyString(stateRecord, 'roomId', 'state');
  if (stateGameId !== gameId) {
    failValidation('state_contradiction', 'state.gameId', '对局 ID 与包装层不一致');
  }
  if (stateRoomId !== roomId) {
    failValidation('state_contradiction', 'state.roomId', '房间 ID 与包装层不一致');
  }

  const phase = readEnum(stateRecord, 'phase', 'state', PHASES, 'invalid_phase');
  const players = readArray(stateRecord, 'players', 'state').map((item, index) =>
    readPlayer(item, `state.players[${index}]`)
  );
  if (players.length === 0) {
    failValidation('state_contradiction', 'state.players', '至少需要一名玩家');
  }
  const drawPile = readCardList(stateRecord, 'drawPile', 'state');
  const discardPile = readCardList(stateRecord, 'discardPile', 'state');
  const removedPile = readCardList(stateRecord, 'removedPile', 'state');
  const currentPlayerId = readNullableString(stateRecord, 'currentPlayerId', 'state');
  const turnsRemaining = readInt(stateRecord, 'turnsRemaining', 'state', 1, 5);
  const turnNumber = readInt(stateRecord, 'turnNumber', 'state', 0, Number.MAX_SAFE_INTEGER);
  const cardsPlayedThisTurn = readInt(
    stateRecord,
    'cardsPlayedThisTurn',
    'state',
    0,
    Number.MAX_SAFE_INTEGER
  );
  const pendingValue = stateRecord.pending;
  const pending = pendingValue === null ? null : readPending(pendingValue, 'state.pending');
  const winnerPlayerId = readNullableString(stateRecord, 'winnerPlayerId', 'state');
  const hostId = readNullableString(stateRecord, 'hostId', 'state');
  const targetPlayerCount = readInt(stateRecord, 'targetPlayerCount', 'state', 2, 5);
  const startPlayerId = readNullableString(stateRecord, 'startPlayerId', 'state');
  const eventLog = readArray(stateRecord, 'eventLog', 'state').map((item, index) =>
    readEvent(item, `state.eventLog[${index}]`, index + 1)
  );
  const rngState = readInt(stateRecord, 'rngState', 'state', 0, 0xffffffff);
  const stateVersion = readInt(stateRecord, 'stateVersion', 'state', 0, Number.MAX_SAFE_INTEGER);
  const stepCount = readInt(stateRecord, 'stepCount', 'state', 0, Number.MAX_SAFE_INTEGER);
  const processedActions = readArray(stateRecord, 'processedActions', 'state').map(
    (item, index) => readProcessedAction(item, `state.processedActions[${index}]`)
  );

  const state: GameState = {
    gameId: stateGameId,
    roomId: stateRoomId,
    phase,
    players,
    drawPile,
    discardPile,
    removedPile,
    currentPlayerId,
    turnsRemaining,
    turnNumber,
    cardsPlayedThisTurn,
    pending,
    winnerPlayerId,
    hostId,
    targetPlayerCount,
    startPlayerId,
    eventLog,
    rngState,
    stateVersion,
    stepCount,
    processedActions,
  };

  validateStateConsistency(state);
  validateCardConservation(state);

  return { schemaVersion: SNAPSHOT_SCHEMA_VERSION, gameId, roomId, state };
}
