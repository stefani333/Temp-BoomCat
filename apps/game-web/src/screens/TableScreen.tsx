import { TurnTimer } from '../table/TurnTimer';
import type { TurnClock } from '../multiplayer/types';
import { FullscreenButton } from "../table/FullscreenButton";
import { BombStage, TouchPile } from './BombStage';
import { DiscardFan } from './DiscardFan';
import './bombStage.css';

import './choiceStage.css';
import './touchStage.css';
import { InsertionPreview } from '../table/InsertionPreview';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CARD_NAME_OPTIONS, cardDisplayName, type Card, type GameView } from '@bombcat/game-core';
import { Avatar, Banner, Button, Modal, Pill, spriteStyle } from '../design/ui';
import { SettingSwitch } from '../design/SettingSwitch';
import '../table/gameMenu.css';
import { TableGuide } from '../table/TableGuide';
import { TransferLog, useTransferLog } from '../table/TransferLog';
import { spriteIndexOf } from '../table/canvas/atlas';
import { CARD_OVERVIEW } from '../content/rules';
import { TableCanvas } from '../table/TableCanvas';
import { visualSettings } from '../visual/settings';
import { tableThemes } from '../table/canvas/materials';

const EffectGallery = lazy(() => import('../table/EffectGallery'));

export interface PlayExtras {
  targetPlayerId?: string;
  namedCardName?: string;
  discardCardId?: string;
}

export interface VoteSnapshot {
  status: 'active';
  initiatorPlayerId: string;
  deadlineAt: number;
  entries: Array<{ playerId: string; choice: 'approve' | 'reject' | 'pending'; implicit?: boolean }>;
}

export interface TableMeta {
  roomCode?: string;
  demo?: boolean;
  practice?: boolean;
  reconnecting?: boolean;
  busy?: boolean;
  actionPending?: boolean;
  spectator?: boolean;
  ownerPlayerId?: string | null;
  snapshot?: number;
  finishing?: boolean;
  dealOnMount?: boolean;
  onIntroDone?: () => void;
  serverOffset?: number;
  turnClock?: TurnClock;
  onTurnTimeout?: () => void;
  vote?: VoteSnapshot | null;
  offlinePlayerIds?: string[];
  inviteAllowed?: boolean;
  /** 仅演示环境允许改票，真实环境投票后不可更改。 */
  allowVoteChange?: boolean;
  leaveLabel?: string;
  onCopyInvite?: () => void;
  onRequestDissolve?: () => void;
  onCastVote?: (choice: 'approve' | 'reject') => void;
  onLeave?: () => void;
}

interface TableScreenProps {
  view: GameView;
  meta?: TableMeta;
  onPlay: (cardIds: string[], extras: PlayExtras) => boolean;
  onDraw: () => boolean;
  onCounter: (useNope: boolean) => boolean | void;
  onFavorGive: (cardId: string) => void;
  onResolveBomb: (useDefuse: boolean) => void;
  onInsertBomb: (index: number) => void;
  onAckFuture: () => void;
}

type PlayKind = 'single' | 'comboTwo' | 'comboThree' | 'comboFive';
type Classification = { kind: PlayKind } | { error: string };
type PlayStep =
  | { phase: 'target'; kind: PlayKind }
  | { phase: 'name'; targetPlayerId: string }
  | { phase: 'discard' };

type Overlay = 'none' | 'menu' | 'info' | 'discard' | 'rules' | 'log' | 'tracker' | 'gallery' | 'dissolveConfirm' | 'leaveConfirm';

const readingOverlays = new Set<Overlay>(['menu', 'rules', 'info', 'log', 'tracker', 'gallery']);

/** 选牌上限与手牌组合张数保持一致。 */
const MAX_SELECTION = 5;
/** 休想非阻塞提示条的自动放弃时限。 */
const NOPE_WINDOW_MS = 8000;

function classify(cards: Card[]): Classification {
  if (cards.length === 0) return { error: '请先选择要打出的卡牌' };
  if (cards.length === 1) {
    const card = cards[0] as Card;
    if (card.type === 'cat') return { error: '再点同款，或长按凑齐五种' };
    if (card.type === 'defuse') return { error: '抽到炸弹猫时用它保命' };
    if (card.type === 'nope') return { error: '等「休想」出现时再用' };
    if (card.type === 'bomb') return { error: '炸弹猫不能主动打出' };
    return { kind: 'single' };
  }
  if (cards.some(c => c.type !== 'cat')) return { error: '只有猫咪能一起出' };
  if (cards.length === 2 || cards.length === 3) {
    const cat = cards[0]?.cat;
    if (!cat || cards.some(c => c.cat !== cat)) return { error: '选两三张同款，或集齐五种' };
    return { kind: cards.length === 2 ? 'comboTwo' : 'comboThree' };
  }
  if (cards.length === 5) {
    if (new Set(cards.map(c => c.cat)).size !== 5) return { error: '五张猫咪不能重复' };
    return { kind: 'comboFive' };
  }
  return { error: '组合需要 2、3 或 5 张猫咪' };
}

function kindText(kind: PlayKind): string {
  switch (kind) {
    case 'single':
      return '单张卡牌';
    case 'comboTwo':
      return '两张相同猫咪';
    case 'comboThree':
      return '三张相同猫咪';
    case 'comboFive':
      return '五张不同猫咪';
    default:
      return '卡牌';
  }
}

function pendingLabelText(kind: NonNullable<GameView['pending']>['kind']): string {
  switch (kind) {
    case 'favor':
      return '恩惠（调情）';
    case 'attack':
      return '攻击（高潮）';
    case 'skip':
      return '跳过（逃脱）';
    case 'shuffle':
      return '洗混（搅乱）';
    case 'seeFuture':
      return '预见未来（幻觉）';
    case 'comboTwo':
      return '两张相同猫咪';
    case 'comboThree':
      return '三张相同猫咪';
    case 'comboFive':
      return '五张不同猫咪';
    case 'bomb':
      return '炸弹猫';
    default:
      return '卡牌效果';
  }
}

export function TableScreen({
  view,
  meta,
  onPlay,
  onDraw,
  onCounter,
  onFavorGive,
  onResolveBomb,
  onInsertBomb,
  onAckFuture,
}: TableScreenProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [additiveSelection, setAdditiveSelection] = useState(false);
  const [playStep, setPlayStep] = useState<PlayStep | null>(null);
  const [note, setNote] = useState('');
  const [noteSeq, setNoteSeq] = useState(0);
  const [handledCounter, setHandledCounter] = useState('');
  const [nopeLeft, setNopeLeft] = useState(0);
  const [revealing, setRevealing] = useState<number | null>(null);
  // A stalled canvas must never prevent a player from responding.
  useEffect(() => {
    if (revealing === null) return;
    const timer = window.setTimeout(() => setRevealing(null), 3200);
    return () => window.clearTimeout(timer);
  }, [revealing]);
  const records = useTransferLog(view);
  const [insertValue, setInsertValue] = useState('1');
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [eliminatedDismissed, setEliminatedDismissed] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>('none');
  const [now, setNow] = useState(() => Date.now());
  const settings = useSyncExternalStore(visualSettings.subscribe, visualSettings.get, visualSettings.get);
  const volume = settings.musicVolume ?? 4;

  const logRef = useRef<HTMLDivElement | null>(null);
  const logFollowRef = useRef(true);

  const pending = view.pending;
  const me = view.myPlayerId;
  const myPlayer = view.players.find(p => p.id === me);
  const myAlive = Boolean(myPlayer?.alive && !meta?.spectator);
  const recentPlays = view.events.filter(event => event.kind !== 'room' && event.kind !== 'game').slice(-40);
  const latestSeq = view.events.length > 0 ? view.events[view.events.length - 1]!.seq : 0;
  const opponents = useMemo(
    () => view.players.filter(p => p.id !== me).sort((a, b) => a.seat - b.seat),
    [view.players, me],
  );
  const selectedCards = useMemo(
    () => selectedIds.map(id => view.myHand.find(c => c.id === id)).filter((c): c is Card => Boolean(c)),
    [selectedIds, view.myHand],
  );
  const classification = classify(selectedCards);
  const myDefuseCount = view.myHand.filter(c => c.type === 'defuse').length;
  const roomLabel = meta?.roomCode ?? view.roomId;
  const busy = Boolean(meta?.busy);
  const actionBusy = busy || Boolean(meta?.actionPending || meta?.vote || !myAlive);
  const [animating, setAnimating] = useState(false);
  // 限时反制独立响应，普通回合操作等整批效果播放完。
  const canAct = view.canAct && !actionBusy && !animating && !meta?.finishing;
  const canInspect = myAlive && view.phase === 'playing' && !playStep && !meta?.finishing
    && !meta?.reconnecting && !actionBusy;
  const offlineIds = meta?.offlinePlayerIds;
  const vote = meta?.vote ?? null;
  const myVote = vote?.entries.find(entry => entry.playerId === me)?.choice ?? 'pending';
  const voteRemaining = vote ? Math.max(0, vote.deadlineAt - (now + (meta?.serverOffset ?? 0))) : 0;

  // 休想响应不阻塞牌桌：只在手牌里有休想时显示倒计时卡，其余情况直接代玩家放弃。
  const counterKey = myAlive && pending?.awaiting === 'counter' && pending.counterResponderId === me
    ? `${view.gameId}:${pending.id}:${pending.counterDepth}`
    : '';
  const hasNope = view.myHand.some(c => c.type === 'nope');
  const showNopePrompt = Boolean(counterKey) && hasNope && handledCounter !== counterKey;
  const nopeSeconds = Math.max(1, Math.ceil(nopeLeft / 1000));

  const awaitingTarget = playStep?.phase === 'target';
  const targetPlayers = useMemo(
    () => (awaitingTarget ? opponents.filter(p => p.alive && p.handCount > 0) : []),
    [awaitingTarget, opponents],
  );
  const targetIds = useMemo(() => targetPlayers.map(p => p.id), [targetPlayers]);

  const playError = 'error' in classification
    ? classification.error
    : classification.kind === 'comboFive' && view.discardPile.length === 0
      ? '弃牌堆为空，无法取回卡牌'
      : '';
  const selectionStatus = !canAct ? '查看手牌' : playError || ('error' in classification ? '' : `可打出：${kindText(classification.kind)}`);

  const onCounterRef = useRef(onCounter);
  onCounterRef.current = onCounter;
  const counterAutoRef = useRef('');

  useEffect(() => {
    setSelectedIds([]);
    setAdditiveSelection(false);
    setPlayStep(null);
    setNote('');
    setConfirmAbandon(false);
  }, [view.gameId, view.stateVersion]);

  useEffect(() => {
    if (selectedIds.length === 0 && additiveSelection) setAdditiveSelection(false);
  }, [selectedIds, additiveSelection]);

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(''), 2800);
    return () => window.clearTimeout(timer);
  }, [note, noteSeq]);

  // 手里没有休想时直接放弃，不再弹出必点确认；
  // 有休想时由提示条倒计时，超时同样自动放弃，原效果继续结算。
  // counterAutoRef 防止同一次待决因 busy 抖动或重渲染被重复提交。
  useEffect(() => {
    if (!counterKey || hasNope || actionBusy) return;
    if (counterAutoRef.current === counterKey) return;
    counterAutoRef.current = counterKey;
    setHandledCounter(counterKey);
    if (onCounterRef.current(false) === false) {
      counterAutoRef.current = '';
      setHandledCounter('');
    }
  }, [counterKey, hasNope, actionBusy]);

  useEffect(() => {
    if (!counterKey || !hasNope || handledCounter === counterKey) {
      setNopeLeft(0);
      return;
    }
    const key = counterKey;
    const deadline = Date.now() + NOPE_WINDOW_MS;
    let shown = Math.ceil(NOPE_WINDOW_MS / 1000);
    setNopeLeft(NOPE_WINDOW_MS);
    const ticker = window.setInterval(() => {
      const left = Math.max(0, deadline - Date.now());
      const secs = Math.max(1, Math.ceil(left / 1000));
      if (secs === shown) return;
      shown = secs;
      setNopeLeft(left);
    }, 200);
    const timeout = window.setTimeout(() => {
      window.clearInterval(ticker);
      setNopeLeft(0);
      setHandledCounter(key);
      if (onCounterRef.current(false) === false) setHandledCounter('');
    }, NOPE_WINDOW_MS);
    return () => {
      window.clearInterval(ticker);
      window.clearTimeout(timeout);
    };
  }, [counterKey, hasNope, handledCounter]);

  // 其他玩家的出牌和换回合不打断阅读。需要本人处理的事件优先于菜单。
  const needsResponse = showNopePrompt || (myAlive && (
    (pending?.awaiting === 'favorGive' && pending.targetPlayerId === me)
    || (pending?.sourcePlayerId === me && (
      pending.awaiting === 'bombDecision' || pending.awaiting === 'bombInsert' || pending.awaiting === 'seeFutureAck'
    ))
  ));
  useEffect(() => {
    setOverlay(current => readingOverlays.has(current) ? current : 'none');
  }, [view.currentPlayerId, view.turnNumber, pending?.id]);

  useEffect(() => {
    setOverlay('none');
  }, [view.gameId, myAlive, meta?.finishing, Boolean(vote), needsResponse]);

  useEffect(() => {
    if (pending?.awaiting === 'bombInsert') {
      setInsertValue(String(view.drawPileCount + 1));
    }
  }, [pending?.awaiting, pending?.id, view.drawPileCount]);

  useEffect(() => {
    if (myAlive) setEliminatedDismissed(false);
  }, [myAlive]);

  useEffect(() => {
    if (!vote) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [vote?.deadlineAt]);

  useEffect(() => {
    const element = logRef.current;
    if (!element || !logFollowRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [latestSeq]);

  const notify = (text: string) => {
    setNote(text);
    setNoteSeq(seq => seq + 1);
  };

  /** 读屏与键盘通道：逐张切换选择，保持与旧逻辑一致。 */
  const toggleCard = (cardId: string) => {
    if (!canInspect) return;
    setNote('');
    if (selectedIds.includes(cardId)) {
      setSelectedIds(selectedIds.filter(id => id !== cardId));
      return;
    }
    if (selectedIds.length >= MAX_SELECTION) {
      notify(`最多一次选择 ${MAX_SELECTION} 张卡牌`);
      return;
    }
    setSelectedIds([...selectedIds, cardId]);
  };

  /**
   * 牌桌点牌：单击只保留这一张（重复点同名牌逐张累加，选满再点取消整组）；
   * 长按、Shift 点击或打开「连选」时按追加处理，用来拼五张不同猫咪。
   */
  const pickGroup = (groupIds: string[], mode: 'replace' | 'add') => {
    if (!canInspect) return;
    setNote('');
    const groupSelected = groupIds.filter(id => selectedIds.includes(id));
    const next = groupIds.find(id => !selectedIds.includes(id));
    if (mode === 'add') {
      if (!next) return;
      if (selectedIds.length >= MAX_SELECTION) {
        notify(`最多一次选择 ${MAX_SELECTION} 张卡牌`);
        return;
      }
      setSelectedIds([...selectedIds, next]);
      return;
    }
    if (groupSelected.length === 0) {
      setSelectedIds([groupIds[0] as string]);
      setPlayStep(null);
      return;
    }
    if (next) {
      if (selectedIds.length >= MAX_SELECTION) {
        notify(`最多一次选择 ${MAX_SELECTION} 张卡牌`);
        return;
      }
      setSelectedIds([...selectedIds, next]);
      return;
    }
    setSelectedIds(selectedIds.filter(id => !groupIds.includes(id)));
  };

  const respondCounter = (useNope: boolean) => {
    if (!counterKey) return;
    setHandledCounter(counterKey);
    if (onCounter(useNope) === false) {
      setHandledCounter('');
      notify(useNope ? '现在无法使用休想，请稍后再试' : '没赶上，请稍后再试');
    }
  };

  const commit = (extras: PlayExtras) => {
    if (!canAct) return;
    const ok = onPlay(selectedIds, extras);
    if (ok && !meta?.roomCode) {
      setSelectedIds([]);
      setAdditiveSelection(false);
      setPlayStep(null);
      setNote('');
    }
  };

  const handlePlayClick = () => {
    if (!canAct || playStep) return;
    const cards = selectedCards;
    if ('error' in classification) {
      notify(classification.error);
      return;
    }
    if (classification.kind === 'comboFive') {
      if (view.discardPile.length === 0) {
        notify('弃牌堆为空，无法取回卡牌');
        return;
      }
      setPlayStep({ phase: 'discard' });
      return;
    }
    if (classification.kind === 'single') {
      if (cards[0]?.type === 'favor') {
        setPlayStep({ phase: 'target', kind: 'single' });
        return;
      }
      commit({});
      return;
    }
    setPlayStep({ phase: 'target', kind: classification.kind });
  };

  const handleTarget = (targetPlayerId: string) => {
    if (!canAct || !playStep || playStep.phase !== 'target') return;
    if (playStep.kind === 'comboThree') {
      setPlayStep({ phase: 'name', targetPlayerId });
      return;
    }
    commit({ targetPlayerId });
  };

  const insertPosition = Number(insertValue);
  const insertValid =
    Number.isInteger(insertPosition) && insertPosition >= 1 && insertPosition <= view.drawPileCount + 1;
  const practiceHint = () => {
    if (!meta?.practice || view.phase !== 'playing' || playStep) return '';
    if (pending) {
      if (pending.sourcePlayerId === me) return pending.awaiting === 'counter' ? '等橘子回应。对手可以用「休想」拦下行动牌。' : '';
      if (pending.awaiting === 'bombDecision') return '橘子抽中了炸弹猫！有拆除就能活下来。';
      if (pending.awaiting === 'bombInsert') return '橘子正在秘密放回炸弹。刚才看到的顺序变了。';
      return '';
    }
    if (!view.isMyTurn) return '轮到橘子了。留意它有没有抽到炸弹猫。';
    if (selectedCards.length) {
      if (playError) return playError;
      switch (selectedCards[0]?.type) {
        case 'seeFuture': return '点「出牌」偷看前三张。看完仍是你的回合。';
        case 'skip': return '点「出牌」就能免抽一次，把风险留给橘子。';
        case 'favor': return '点「出牌」再点橘子，由它选一张牌交给你。';
        default: return selectionStatus;
      }
    }
    const previews = view.myHand.filter(card => card.type === 'seeFuture').length;
    if (view.turnNumber === 1 && previews === 2) return '活到最后就赢了。先点手里的「预见未来」，看看抽牌安全吗。';
    if (view.turnNumber === 1 && previews === 1 && view.discardPile.length === 1)
      return '点抽牌堆拿走第一张，结束回合。第二张就留给橘子了。';
    if (previews && view.turnNumber > 1) return '炸弹可能回到了牌顶。再用「预见未来」看看。';
    return myDefuseCount ? '点牌堆抽牌结束回合。抽到炸弹猫时，可以用拆除保命。'
      : '你没有拆除了。手里有「跳过」就能免抽一次。';
  };
  const tip = practiceHint();
  const stateHint = meta?.actionPending ? '请稍等…' : canAct
    ? '轮到你了，出牌或抽牌吧！'
    : !myAlive
      ? '你已被淘汰，正在观战。'
      : `等待 ${view.currentPlayerName} 行动。`;

  return (
    <div className="bc-page table-page">
      <div className={meta?.finishing ? "bc-game bc-game--finishing" : "bc-game"}>
        <header className="bc-game__head">
          <div className="bc-game__titleline" aria-live="polite">
            <div>
              <h2 className="game__turn">
                <span className="game__turn-round">第 {view.turnNumber} 回合</span>
                {view.isMyTurn ? (
                  <Pill tone="turn">你的回合</Pill>
                ) : (
                  <span className="game__turn-current">当前：{view.currentPlayerName}</span>
                )}
                {view.turnsRemaining > 1 ? <Pill tone="attack">剩余 {view.turnsRemaining} 回合</Pill> : null}
                {!myAlive ? <Pill tone="out">观战中</Pill> : null}
              </h2>
              {!myAlive && view.phase === 'playing' ? (
                <p className="hint hint--warn">你已被淘汰，正在观战。对局仍在进行。</p>
              ) : null}
            </div>
            <div className="bc-piles">
              <div className="pile">
                <span className="pile__label">抽牌堆</span>
                <span className="pile__value">{view.drawPileCount}</span>
              </div>
              <div className="pile">
                <span className="pile__label">弃牌堆</span>
                <span className="pile__value">{view.discardPile.length}</span>
              </div>
            </div>
          </div>
          <div className="bc-btn-row">
            <button className="table-icon" title="游戏菜单" aria-label="游戏菜单" onClick={() => setOverlay('menu')} disabled={busy}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>
            <FullscreenButton />
            <button className="table-icon stage-rules" title="游戏规则" aria-label="游戏规则" onClick={() => setOverlay('rules')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8a5 5 0 1 1 8 4c-2 1-3 1-3 3M12 19v.3" /></svg>
            </button>
          </div>
        </header>

        <div className="bc-banners">
          {tip && <div className="practice-tip" role="status">{tip}</div>}
          {meta?.demo ? (
            <Banner tone="demo">演示模式：以下牌桌状态为本地模拟数据，不连接服务器，也不会写入数据库。</Banner>
          ) : null}
          {meta?.reconnecting ? (
            <Banner tone="error">掉线了，正在重新连接…</Banner>
          ) : null}
          {offlineIds && offlineIds.length > 0 ? (
            <Banner tone="warn">
              {offlineIds
                .map(id => view.players.find(p => p.id === id)?.name ?? '玩家')
                .join('、')}
              已离线，重连后可继续对局。
            </Banner>
          ) : null}
          {vote ? <Banner tone="warn">解散投票进行中：投票结束前无法退出房间，请先完成投票。</Banner> : null}
        </div>

        <div className="bc-table-stage">
          {view.phase === 'playing' && (meta?.turnClock || (meta?.onTurnTimeout && view.isMyTurn)) && (
            <TurnTimer key={view.gameId + ':' + view.turnNumber}
              remote={meta.turnClock} offset={meta.serverOffset ?? 0}
              paused={!!pending || !!vote || !!meta.reconnecting || meta.turnClock?.deadlineAt === null
                || (!meta.turnClock && (!view.canAct || animating || !view.drawPileCount))}
              remind={myAlive && view.isMyTurn && readingOverlays.has(overlay)}
              onExpire={meta.onTurnTimeout} />
          )}
          <TableCanvas
            key={meta?.snapshot}
            onAnimating={setAnimating}
            onRevealPending={setRevealing}
            insertIndex={insertValid ? insertPosition - 1 : undefined}
            dealOnMount={meta?.dealOnMount}
            themeId={settings.theme}
            view={view}
            canInspect={canInspect}
            disabled={!canAct || Boolean(playStep)}
            isSpectator={!myAlive}
            onIntroDone={meta?.onIntroDone}
            onDiscard={() => { if (!playStep) setOverlay('discard'); }}
            selectedIds={selectedIds}
            onSelectGroup={pickGroup}
            additiveSelection={additiveSelection}
            onDraw={() => onDraw()}
            offlinePlayerIds={offlineIds}
            targetIds={targetIds}
            onPickTarget={handleTarget}
          />
          {playStep?.phase === 'target' ? (
            <div className="bc-promptbar bc-promptbar--target" role="group" aria-label="选择目标玩家">
              <span className="bc-promptbar__text">
                {playStep.kind === 'single'
                  ? '恩惠：点击对手'
                  : playStep.kind === 'comboTwo'
                    ? '两张相同猫咪：点对手抽牌'
                    : '三张相同猫咪：点对手后指定'}
              </span>
              <Button size="sm" variant="muted" onClick={() => setPlayStep(null)}>
                取消
              </Button>
              <div className="sr-only">
                {targetPlayers.map(player => (
                  <button
                    key={player.id}
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleTarget(player.id)}
                  >
                    {player.name}（手牌 {player.handCount} 张）
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {pending && showNopePrompt ? (
            <div className="touch-nope" role="group" aria-label="是否使用休想">
              <span className="touch-nope__play">
                {pending.sourceName} 打出{pending.playedCardLabels.join('、') || '卡牌'}
                {pending.counterDepth > 0 ? <strong>{pending.counterDepth % 2 ? '已被拦下，要反击吗？' : '又生效了，要拦下吗？'}</strong> : null}
              </span>
              <span className="touch-nope__clock" role="timer" aria-label="剩余时间"
                style={{ '--time-left': `${100 * nopeLeft / NOPE_WINDOW_MS}%` } as React.CSSProperties}>
                <b>{nopeSeconds}秒</b>
              </span>
              <button type="button" className="touch-nope__use" disabled={!hasNope || actionBusy} onClick={() => respondCounter(true)}>
                <span aria-hidden="true">
                  <span style={spriteStyle(spriteIndexOf('nope') ?? 0)} />
                  休想
                </span>
                使用休想
              </button>
              <button type="button" className="touch-nope__pass" disabled={actionBusy} onClick={() => respondCounter(false)}>
                放弃
              </button>
            </div>
          ) : null}
        </div>

        {/* Canvas 只承担视觉，牌桌信息必须同时存在于 DOM，供读屏与键盘操作 */}
        <section className="sr-only" aria-label="牌桌信息">
          <h3>对手信息</h3>
          <ul>
            {opponents.map(player => (
              <li key={player.id}>
                {player.name}
                {' · 座位 '}{player.seat}{player.id === (meta?.ownerPlayerId ?? view.hostId) ? ' · 房主' : ''}
                {' · '}
                {player.alive ? '存活' : '已淘汰'}
                {' · 手牌 '}
                {player.handCount}
                {' 张'}
                {player.isCurrent ? ' · 行动中' : ''}
                {offlineIds?.includes(player.id) ? ' · 已离线' : ''}
              </li>
            ))}
          </ul>
          <p>
            抽牌堆 {view.drawPileCount} 张，弃牌堆 {view.discardPile.length} 张。
          </p>
          <ul aria-label="我的手牌列表">
            {view.myHand.map(card => (
              <li key={card.id}>
                <button type="button" onClick={() => toggleCard(card.id)} aria-pressed={selectedIds.includes(card.id)} disabled={!canInspect}>
                  {cardDisplayName(card)}
                  {selectedIds.includes(card.id) ? '（已选择）' : ''}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <button className="table-icon stage-log" title="谁拿了谁的牌" aria-label={`谁拿了谁的牌，${records.length} 条`} onClick={() => setOverlay('tracker')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l4 2" /></svg>
        </button>
        <section className="bc-side" aria-label="对局进展">
          {pending ? (
            <div className="bc-pending">
              <strong>{pendingLabelText(pending.kind)}</strong>
              <span>{pendingStatusText(view)}</span>
              {pending.counterDepth > 0 ? <span>已打出 {pending.counterDepth} 张休想</span> : null}
            </div>
          ) : (
            <p className="hint">{stateHint}</p>
          )}

          <div
            className="event-log bc-log"
            ref={logRef}
            aria-live="polite"
            onScroll={event => {
              const el = event.currentTarget;
              logFollowRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            }}
          >
            {recentPlays.map(event => (
              <p key={event.seq} className={`event event--${event.kind}`}>
                {event.message}
              </p>
            ))}
            {recentPlays.length === 0 ? <p className="event">还没人出牌</p> : null}
          </div>
        </section>

        <section className={`bc-hand hand-zone${selectedCards.length ? ' bc-hand--selecting' : ''}`} aria-label="我的手牌">
          <div className="stage-tip" aria-hidden="true">
            <strong>{selectedCards.length ? cardDisplayName(selectedCards[0]!).replace(/（[^）]*）/g, '') + ' · 已选' + selectedCards.length : '手牌 · ' + view.myHand.length}</strong>
            {note ? <span className="stage-tip__warn">{note}</span> : selectedCards.length ? (
              canAct && playError ? <span className="stage-tip__warn">{playError}</span> : selectedCards[0]?.cat
                ? <>两张相同，随机偷一张<br/>三张相同，点名要一张<br/>集齐五种，捡一张弃牌</>
                : CARD_OVERVIEW.find(card => card.type === selectedCards[0]?.type)?.effect
            ) : !myAlive ? '观战中' : canInspect ? '点一张牌看看效果' : null}
          </div>
          <div className="bc-hand__head">
            <h3>我的手牌（{view.myHand.length}）</h3>
            <span className={`bc-pill ${canAct ? 'bc-pill--ready' : 'bc-pill--wait'}`}>
              {canAct ? '轮到你了' : !myAlive ? '观战' : '等待中'}
            </span>
          </div>

          {myAlive ? (
            <p className="hint bc-hand__hint">再点同款可多选，长按可选不同的猫咪。</p>
          ) : (
            <div className="bc-empty">
              <strong>已淘汰，保留观战视角</strong>
              <p>点弃牌堆，看看大家出过哪些牌。</p>
            </div>
          )}

          {selectedCards.length > 0 ? (
            <div
              key={selectedCards.map(card => card.id).join(',')}
              className={`bc-selection${playError ? ' bc-selection--invalid' : ''}`}
              aria-live="polite"
            >
              <span className="bc-selection__names">
                已选 {selectedCards.length} 张：{selectedCards.map(cardDisplayName).join('、')}
              </span>
              <span className={playError ? 'hint hint--warn' : 'hint hint--ok'}>{selectionStatus}</span>
              <button
                type="button"
                className="bc-pickmode touch-pick"
                aria-pressed={additiveSelection}
                title="开启后点击其他牌会累加到当前选择，用于五张不同猫咪"
                onClick={() => setAdditiveSelection(value => !value)}
              >
                {additiveSelection ? '连选中' : '连选'}
              </button>
            </div>
          ) : null}

          {note ? <p key={noteSeq} className="bc-note" role="alert">{note}</p> : null}

          {myAlive ? (
            <div className="bc-actions">
              <Button
                className="bc-action bc-action--play"
                variant="primary"
                onClick={handlePlayClick}
                disabled={!canAct || selectedCards.length === 0 || busy || Boolean(playError) || Boolean(playStep)}
              >
                {playStep?.phase === 'target'
                  ? '请点击对手'
                  : selectedCards.length > 1
                    ? '组合出牌 × ' + selectedCards.length
                    : '出牌'}
              </Button>
              <Button
                className="bc-action bc-action--draw"
                variant="accent"
                onClick={() => onDraw()}
                disabled={!canAct || view.drawPileCount === 0 || busy || Boolean(playStep)}
              >
                抽牌并结束回合
              </Button>
              <Button
                className="bc-action bc-action--clear"
                aria-label="清空选择"
                variant="ghost"
                onClick={() => {
                  setSelectedIds([]);
                  setAdditiveSelection(false);
                  setPlayStep(null);
                  setNote('');
                }}
                disabled={selectedCards.length === 0 || busy}
              >
                <span>清空<span className="clear-detail">选择</span></span>
              </Button>
            </div>
          ) : null}

          {view.drawPileCount === 0 && myAlive ? (
            <p className="hint hint--warn">抽牌堆为空，无法抽牌。</p>
          ) : null}
          {vote ? <p className="hint hint--warn">投票结束后才能离开。</p> : null}
        </section>
      </div>

      {overlay === 'gallery' && (
        <Modal title="特效图鉴" onClose={() => setOverlay('none')} sheet>
          <Suspense fallback={<p role="status">正在加载图鉴</p>}><EffectGallery /></Suspense>
          <Button onClick={() => setOverlay('menu')}>返回游戏菜单</Button>
        </Modal>
      )}
      {overlay === 'log' && (
        <Modal title="出牌记录" onClose={() => setOverlay('none')} sheet>
          {recentPlays.length === 0 && <p>还没人出牌</p>}
          {[...recentPlays].reverse().map(event => <p className="event" key={event.seq}>{event.message}</p>)}
          <Button onClick={() => setOverlay('none')}>关闭</Button>
        </Modal>
      )}
      {overlay === 'tracker' && (
        <TransferLog records={records} close={() => setOverlay('none')} />
      )}
      {/* 操作浮层链：选目标直接点牌桌对手（提示条与隐藏目标按钮在舞台上），只剩指定名称与取回弃牌 */}
      {playStep?.phase === 'name' ? (
        <Modal title="指定卡牌名称" onClose={() => setPlayStep(null)} stage="choice-stage">
          <div className="choice-panel">
            <header>
              <h2>想偷哪张？</h2>
              <button className="choice-close" aria-label="取消" onClick={() => setPlayStep(null)} />
              <p>从 {playerName(view, playStep.targetPlayerId)} 手里点名拿一张</p>
              <p>猜错了，三只猫就空手回来。</p>
            </header>
            <div className="name-grid choice-rail">
              {CARD_NAME_OPTIONS.filter(option => option.key !== 'bomb').map(option => (
                <button
                  key={option.key}
                  className="choice-face"
                  disabled={actionBusy}
                  onClick={() => commit({ targetPlayerId: playStep.targetPlayerId, namedCardName: option.key })}
                >
                  <span className="choice-art" aria-hidden="true" style={spriteStyle(spriteIndexOf(option.key.replace(/^cat:/, '')) ?? 0)} />
                  {option.label}
                </button>
              ))}
            </div>
            <strong>左右滑动查看，点牌指定</strong>
          </div>
        </Modal>
      ) : null}

      {overlay === 'discard' || playStep?.phase === 'discard' ? (
        <DiscardFan cards={view.discardPile} busy={actionBusy}
          close={() => { setOverlay('none'); setPlayStep(null); }}
          take={playStep?.phase === 'discard' ? discardCardId => commit({ discardCardId }) : undefined} />
      ) : null}

      {myAlive && pending?.awaiting === 'favorGive' && pending.targetPlayerId === me ? (
        <Modal title="选择交给对方的手牌" stage="choice-stage">
          <div className="choice-panel">
            <header>
              <h2>交出哪一张？</h2>
              <p>{pending.sourceName} 向你讨了一张牌</p>
            </header>
            <div className="favor-picker choice-rail">
              {view.myHand.map(card => (
                <button className="choice-face" key={card.id} disabled={actionBusy} onClick={() => onFavorGive(card.id)}>
                  <span className="choice-art" aria-hidden="true" style={spriteStyle(spriteIndexOf(card.cat ?? card.type) ?? 0)} />
                  {cardDisplayName(card)}
                </button>
              ))}
            </div>
            <strong>{view.myHand.length ? '点牌交出' : '你没有手牌，无法交出。'}</strong>
          </div>
        </Modal>
      ) : null}

      {myAlive && revealing !== view.stateVersion && pending?.awaiting === 'bombDecision' && pending.sourcePlayerId === me ? (
        <BombStage key={pending.id} title="你抽到了炸弹猫">
          {myDefuseCount > 0 && <p className="fuse-copy">
            剪断引线，再悄悄藏回牌堆。
          </p>}
          <p className="fuse-count">
            {myDefuseCount > 0 ? `拆除卡 × ${myDefuseCount}` : '没有拆除卡了！'}
          </p>
          {confirmAbandon ? (
            <>
              <p className="fuse-warning">确认放弃拆除将立即被淘汰，全部手牌与炸弹移出本局，操作不可撤销。</p>
              <div className="fuse-actions">
                <Button variant="danger" onClick={() => onResolveBomb(false)} disabled={actionBusy}>
                  确认淘汰
                </Button>
                <Button variant="muted" onClick={() => setConfirmAbandon(false)}>
                  取消
                </Button>
              </div>
            </>
          ) : (
            <div className="fuse-actions">
              <Button variant="primary" disabled={myDefuseCount === 0 || actionBusy} onClick={() => onResolveBomb(true)}>
                <svg aria-hidden="true" width="40" height="30" viewBox="0 0 48 32" fill="none" stroke="currentColor" strokeWidth="3.5">
                  <path stroke="#b32920" d="M31 0v32" />
                  <circle cx="8" cy="7" r="5" /><circle cx="8" cy="25" r="5" />
                  <path d="M12 10L44 27M12 22L44 5" />
                </svg>
                使用拆除
              </Button>
              <Button variant="danger" onClick={() => setConfirmAbandon(true)} disabled={actionBusy}>
                放弃并淘汰
              </Button>
            </div>
          )}
        </BombStage>
      ) : null}

      {myAlive && revealing !== view.stateVersion && pending?.awaiting === 'bombInsert' && pending.sourcePlayerId === me ? (
        <BombStage key={pending.id} title="放回炸弹猫" deck={
          <TouchPile count={view.drawPileCount} disabled={actionBusy} select={setInsertValue}>
            <InsertionPreview count={view.drawPileCount} index={insertValid ? insertPosition - 1 : 0} />
          </TouchPile>
        }>
            <div className="fuse-controls">
              <span>{meta?.practice ? '试试牌堆顶部，让橘子下一抽遇险' : '从牌顶数'}</span>
              <strong>第 {insertValid ? insertPosition : '—'} 张</strong>
              <p>{!insertValid ? '请选择位置' : insertPosition === 1 ? '嘘，下一抽就会炸！'
                : '再抽走 ' + (insertPosition - 1) + ' 张，炸弹就露头了'}</p>
              <div className="fuse-grid">
                <button disabled={actionBusy} onClick={() => setInsertValue('1')}>牌堆顶部</button>
                {[-1, 1].map(delta => (
                  <button key={delta} aria-label={delta < 0 ? '往上一张' : '往下一张'}
                    disabled={actionBusy || insertPosition + delta < 1 || insertPosition + delta > view.drawPileCount + 1}
                    onClick={() => setInsertValue(String(insertPosition + delta))}>
                    {delta > 0 ? '+1' : '−1'}
                  </button>
                ))}
                <button disabled={actionBusy} onClick={() => setInsertValue(String(view.drawPileCount + 1))}>牌堆底部</button>
              </div>
              <input type="range" aria-label="放回位置" min={1} max={view.drawPileCount + 1}
                disabled={actionBusy} value={insertPosition} onChange={event => setInsertValue(event.target.value)} />
              <Button variant="primary" disabled={!insertValid || actionBusy} onClick={() => onInsertBomb(insertPosition - 1)}>
                确认放入第 {insertPosition} 张
              </Button>
            </div>
        </BombStage>
      ) : null}

      {!myAlive && view.phase === 'playing' && !eliminatedDismissed ? (
        <Modal title="你已被淘汰">
          <p className="modal__desc outcome-notice">
            你抽到炸弹猫且没有使用拆除，已退出本局。你的手牌已移出，无法继续出牌或抽牌。
          </p>
          <p className="hint">对局仍在进行，你可以继续观战直到结算。</p>
          <div className="modal__actions">
            <Button variant="primary" onClick={() => setEliminatedDismissed(true)}>
              继续观战
            </Button>
          </div>
        </Modal>
      ) : null}

      {myAlive && revealing !== view.stateVersion && pending?.awaiting === 'seeFutureAck' && pending.sourcePlayerId === me ? (
        <Modal title="预见未来：抽牌堆顶部三张" stage="choice-stage">
          <div className="choice-panel choice-preview">
            <header>
              <h2>预见未来</h2>
              <p>{meta?.practice && pending.seenCards?.[0]?.type === 'bomb'
                ? '下一张是炸弹猫。可以跳过，或抽牌后用拆除。'
                : meta?.practice && pending.seenCards?.[1]?.type === 'bomb'
                  ? '第二张是炸弹猫。你抽走第一张，下一抽就有危险。'
                  : '只有你看得到，从左到右依次抽取'}</p>
            </header>
            <ol className="choice-rail">
              {(pending.seenCards ?? []).map((card, index) => (
                <li className="choice-face" key={card.id}>
                  <b>{index === 0 ? '1 · 牌顶' : index + 1}</b>
                  <span className="choice-art" aria-hidden="true" style={spriteStyle(spriteIndexOf(card.cat ?? card.type) ?? 0)} />
                  <span>{cardDisplayName(card)}</span>
                </li>
              ))}
              {(pending.seenCards ?? []).length === 0 ? <li>抽牌堆为空</li> : null}
            </ol>
            <button className="choice-ack" onClick={() => onAckFuture()} disabled={actionBusy}>知道了</button>
          </div>
        </Modal>
      ) : null}

      {/* 游戏菜单 */}
      {overlay === 'menu' ? (
        <Modal title="游戏菜单" onClose={() => setOverlay('none')}>
          <div className="bc-menu ambience">
            <div className="ambience-themes" role="group" aria-label="牌桌主题">
              {tableThemes.map(theme => {
                const selected = (settings.theme ?? 0) === theme.id;
                return (
                  <button key={theme.id} aria-pressed={selected} onClick={() => visualSettings.update({ theme: theme.id })}>
                    <span className="bc-avatar" style={spriteStyle(theme.avatarIndex)} />
                    <strong>{theme.title}</strong>
                    <small>{selected ? '已选' : theme.track}</small>
                  </button>
                );
              })}
            </div>
            <div className="ambience-audio">
              <SettingSwitch label="背景音乐" checked={!!settings.music} onChange={music => visualSettings.update({ music })} />
              <label className="ambience-level">
                <input type="range" aria-label="音乐音量" min={0} max={10} step={1} value={volume}
                  aria-valuetext={`${volume * 10}%`} disabled={!settings.music || settings.muted}
                  onChange={e => visualSettings.update({ musicVolume: e.target.valueAsNumber })} />
                <output>{settings.muted ? '静音' : settings.music ? `${volume * 10}%` : '关闭'}</output>
              </label>
              <SettingSwitch label="音效" checked={!settings.effectsMuted}
                onChange={enabled => visualSettings.update({ effectsMuted: !enabled })} />
            </div>
            <div className="ambience-prefs">
              <SettingSwitch label="减少动态效果" checked={settings.lowFx} onChange={lowFx => visualSettings.update({ lowFx })} />
              <SettingSwitch label="闪光效果" checked={settings.flash} onChange={flash => visualSettings.update({ flash })} />
              <SettingSwitch label="全部静音" checked={!!settings.muted} onChange={muted => visualSettings.update({ muted })} />
            </div>
            <div className="ambience-tools">
              <button onClick={() => setOverlay('log')}>出牌记录</button>
              <button onClick={() => setOverlay('rules')}>游戏规则</button>
              <button onClick={() => setOverlay('info')}>房间信息</button>
              <button onClick={() => setOverlay('tracker')}>谁拿了谁的牌 · {records.length}</button>
            </div>
            <div className="ambience-actions">
              {meta?.onLeave && (
                <Button variant="danger" disabled={busy} onClick={() => setOverlay('leaveConfirm')}>
                  {meta.leaveLabel ?? '离开房间'}
                </Button>
              )}
              {meta?.onCopyInvite && meta.inviteAllowed && (
                <Button disabled={busy} onClick={() => {
                  meta.onCopyInvite?.();
                  setOverlay('none');
                }}>复制邀请链接</Button>
              )}
              {meta?.onRequestDissolve && (
                <Button disabled={Boolean(vote) || busy} onClick={() => setOverlay('dissolveConfirm')}>申请解散房间</Button>
              )}
              <Button variant="primary" onClick={() => setOverlay('none')}>完成</Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {overlay === 'info' ? (
        <Modal title="房间信息" onClose={() => setOverlay('none')} sheet>
          <ul className="plain-list">
            {meta?.roomCode ? <li>房间号：{roomLabel}</li> : <li>{meta?.demo ? '演示牌桌' : '单机模式'}</li>}
            <li>
              我的座位：{myPlayer?.seat ?? '-'}{me === (meta?.ownerPlayerId ?? view.hostId) ? ' · 房主' : ''} · 共 {view.targetPlayerCount}
            </li>
            <li>当前回合：第 {view.turnNumber} 回合，剩余 {view.turnsRemaining} 回合</li>
            <li>
              抽牌堆 {view.drawPileCount} 张 · 弃牌堆 {view.discardPile.length} 张
            </li>
          </ul>
          <div className="modal__actions">
            <Button variant="muted" onClick={() => setOverlay('none')}>
              关闭
            </Button>
          </div>
        </Modal>
      ) : null}

      {overlay === 'rules' ? (
        <TableGuide close={() => setOverlay('none')} gallery={() => setOverlay('gallery')} />
      ) : null}

      {overlay === 'dissolveConfirm' ? (
        <Modal
          title="申请解散房间"
          onClose={() => setOverlay('none')}
          narrow
          description="发起后本局暂停，除你之外的所有其他玩家全部同意才解散（一票否决）；任意一名玩家拒绝则继续对局。投票时限 2 分钟，超时按同意处理。"
        >
          <ul className="plain-list">
            <li>投票期间所有主动退出请求暂缓执行。</li>
            <li>投票未通过时，你继续留在当前对局并正常参与游戏。</li>
            <li>投票通过，这局就结束，房间也会解散。</li>
          </ul>
          <div className="modal__actions">
            <Button
              variant="danger"
              onClick={() => {
                setOverlay('none');
                meta?.onRequestDissolve?.();
              }}
            >
              确认发起投票
            </Button>
            <Button variant="muted" onClick={() => setOverlay('none')}>
              取消
            </Button>
          </div>
        </Modal>
      ) : null}

      {overlay === 'leaveConfirm' ? (
        <Modal
          title={meta?.leaveLabel ?? '离开房间'}
          onClose={() => setOverlay('none')}
          narrow
          description={
            meta?.practice ? '本次练习不会保存，重新进入会从发牌开始。' : meta?.onRequestDissolve
              ? '离开会发起解散投票。投票结束前你仍在牌桌上，如果有人反对，这局继续。'
              : '进度会保留，回到首页点「继续上局」就能接着玩。'
          }
        >
          <div className="modal__actions">
            <Button
              variant="danger"
              onClick={() => {
                setOverlay('none');
                meta?.onLeave?.();
              }}
            >
              确认离开
            </Button>
            <Button variant="muted" onClick={() => setOverlay('none')}>
              取消
            </Button>
          </div>
        </Modal>
      ) : null}

      {/* 解散投票：不可关闭 */}
      {vote ? (
        <Modal title="解散投票" narrow>
          <div className="bc-vote">
            <div className="bc-vote__count">
              <strong>{Math.ceil(voteRemaining / 1000)}</strong>
              <span>秒后超时按同意处理</span>
            </div>
            <p className="modal__desc">
              发起人：
              {view.players.find(p => p.id === vote.initiatorPlayerId)?.name ?? '玩家'}。一票否决：任意玩家拒绝即取消投票并继续对局。
            </p>
            <ul className="bc-vote__list">
              {vote.entries.map(entry => {
                const member = view.players.find(p => p.id === entry.playerId);
                const cls =
                  entry.choice === 'approve'
                    ? 'bc-vote__row bc-vote__row--approve'
                    : entry.choice === 'reject'
                      ? 'bc-vote__row bc-vote__row--reject'
                      : 'bc-vote__row';
                return (
                  <li key={entry.playerId} className={cls}>
                    <span>
                      {member?.name ?? '玩家'}
                      {entry.playerId === me ? '（我）' : ''}
                      {entry.playerId === vote.initiatorPlayerId ? '（发起人）' : ''}
                    </span>
                    <span className="bc-vote__choice">
                      {entry.choice === 'pending' ? '未投票' : entry.choice === 'approve' ? '同意' : '拒绝'}
                      {entry.implicit ? '（默认）' : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
            {myVote !== 'pending' ? (
              <p className="bc-vote__note">你已投票，等待其他玩家。投票期间无法退出房间。</p>
            ) : (
              <p className="bc-vote__note">投票期间无法退出房间，请先完成投票。</p>
            )}
          </div>
          <div className="modal__actions">
            <Button
              variant="primary"
              disabled={busy || (myVote !== 'pending' && !meta?.allowVoteChange)}
              onClick={() => meta?.onCastVote?.('approve')}
            >
              同意解散
            </Button>
            <Button
              variant="ghost"
              disabled={busy || (myVote !== 'pending' && !meta?.allowVoteChange)}
              onClick={() => meta?.onCastVote?.('reject')}
            >
              继续对局
            </Button>
          </div>
          {meta?.allowVoteChange && myVote !== 'pending' ? (
            <p className="bc-vote__note">演示模式允许改票，用于查看同意与拒绝两种状态。</p>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}

function playerName(view: GameView, playerId: string): string {
  return view.players.find(p => p.id === playerId)?.name ?? '玩家';
}

function pendingStatusText(view: GameView): string {
  const pending = view.pending;
  if (!pending) return '';
  const who = (id?: string) => (id ? playerName(view, id) : '玩家');
  switch (pending.awaiting) {
    case 'counter':
      return `等待 ${who(pending.counterResponderId)} 决定是否使用休想`;
    case 'favorGive':
      return `等待 ${who(pending.targetPlayerId)} 选择交出的手牌`;
    case 'bombDecision':
      return `等待 ${who(pending.sourcePlayerId)} 决定是否使用拆除`;
    case 'bombInsert':
      return `等待 ${who(pending.sourcePlayerId)} 秘密选择放回位置`;
    case 'seeFutureAck':
      return `等待 ${who(pending.sourcePlayerId)} 查看结果`;
    default:
      return '';
  }
}
