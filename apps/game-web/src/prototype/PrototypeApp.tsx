/*
 * D-1 可交互高保真原型（/preview）。
 *
 * 隔离说明：
 * - 全部数据来自本文件的本地 Mock 状态，不建立 Socket 连接、不请求 HTTP、不写入 localStorage；
 * - 页面顶部固定标注「本地模拟」，避免被误认为真实房间或数据库写入；
 * - 不替换也不影响 /、/multiplayer、/room/:code 等真实业务路由。
 */
import { useMemo, useState } from 'react';
import type { Card, GameView } from '@bombcat/game-core';
import { HomeScreen } from '../screens/HomeScreen';
import { RoomScreen } from '../screens/RoomScreen';
import { TableScreen, type VoteSnapshot } from '../screens/TableScreen';
import { LobbyView, WaitingRoomView } from '../design/roomViews';
import { Banner, Button, Pill } from '../design/ui';
import { navigate } from '../router';
import type { RoomMemberView, RoomView } from '../multiplayer/types';

const ME = 'demo-me';
const DEMO_HOST = 'demo-host';

type Screen = 'home' | 'soloWaiting' | 'lobby' | 'waiting' | 'table';
type VoteOutcome = 'none' | 'passed' | 'rejected';

const NAMES = ['阿猫', '豆包', '橘子', '小满'];

function buildMembers(size: number, hostIsMe: boolean, allReady = false, hostId?: string): RoomMemberView[] {
  const members: RoomMemberView[] = [];
  const names = hostIsMe ? ['小橘（演示）', ...NAMES] : ['阿猫', '小橘（演示）', ...NAMES.slice(1)];
  for (let index = 0; index < size; index += 1) {
    const isMe = hostIsMe ? index === 0 : index === 1;
    members.push({
      playerId: isMe ? ME : index === 0 ? hostId ?? DEMO_HOST : `demo-p${index + 1}`,
      nickname: names[index] ?? `演示玩家 ${index + 1}`,
      seat: index + 1,
      joinSequence: index + 1,
      isReady: allReady || (!isMe && index !== 0),
      online: true,
      isHost: index === 0,
      eliminated: false,
      isSpectator: false,
    });
  }
  return members;
}

function buildRoom(size: 2 | 3 | 4 | 5, hostIsMe: boolean, allReady = false, code = 'DHKM23'): RoomView {
  return {
    roomId: 'demo-room',
    roomCode: code,
    status: 'waiting',
    ownerPlayerId: hostIsMe ? ME : DEMO_HOST,
    targetPlayerCount: size,
    roomVersion: 1,
    members: buildMembers(size, hostIsMe, allReady),
    createdAt: Date.now(),
    waitingStartedAt: Date.now(),
    finishedAt: null,
    dissolvedAt: null,
    lastGame: null,
    vote: null,
    lastVote: null,
  };
}

const DEMO_HAND: Card[] = [
  { id: 'demo-c1', type: 'attack' },
  { id: 'demo-c2', type: 'skip' },
  { id: 'demo-c3', type: 'seeFuture' },
  { id: 'demo-c4', type: 'cat', cat: 'iceCream' },
  { id: 'demo-c5', type: 'cat', cat: 'fries' },
  { id: 'demo-c6', type: 'defuse' },
];

interface TableState {
  room: RoomView;
  hand: Card[];
  draw: number;
  discard: Card[];
  log: Array<{ seq: number; kind: string; message: string }>;
  turnNumber: number;
}

function buildTable(room: RoomView): TableState {
  const otherNames = room.members.map(member => member.nickname).join('、');
  return {
    room: { ...room, status: 'playing' },
    hand: DEMO_HAND,
    draw: 21,
    discard: [{ id: 'demo-d1', type: 'nope' }],
    turnNumber: 5,
    log: [
      { seq: 1, kind: 'room', message: `${otherNames} 进入对局` },
      { seq: 2, kind: 'play', message: '我 打出 跳过（逃脱）' },
      { seq: 3, kind: 'play', message: '阿猫 打出 预见未来（幻觉）' },
      { seq: 4, kind: 'turn', message: '轮到 我 行动' },
    ],
  };
}

function tableView(state: TableState): GameView {
  const { room, hand, draw, discard, log, turnNumber } = state;
  const myIndex = room.members.findIndex(member => member.playerId === ME);
  const me = room.members[myIndex] ?? room.members[0]!;
  return {
    gameId: 'demo-game',
    roomId: room.roomCode,
    phase: 'playing',
    stateVersion: turnNumber,
    targetPlayerCount: room.targetPlayerCount,
    hostId: room.ownerPlayerId,
    startPlayerId: me.playerId,
    players: room.members.map(member => ({
      id: member.playerId,
      seat: member.seat,
      name: member.nickname,
      isBot: false,
      isHost: member.isHost,
      ready: member.isReady,
      alive: !member.eliminated,
      handCount: member.playerId === ME ? hand.length : Math.max(2, 7 - member.seat),
      isCurrent: member.playerId === me.playerId,
    })),
    myPlayerId: ME,
    myHand: hand,
    myReady: true,
    isHost: me.isHost,
    isMyTurn: true,
    canAct: true,
    currentPlayerId: me.playerId,
    currentPlayerName: me.nickname,
    turnsRemaining: 1,
    turnNumber,
    drawPileCount: draw,
    discardPile: discard,
    pending: null,
    winnerPlayerId: null,
    winnerName: null,
    events: log,
    canStart: false,
    startBlockReason: null,
  };
}

function lobbyView(room: RoomView): GameView {
  const me = room.members.find(member => member.playerId === ME) ?? room.members[0]!;
  return {
    gameId: 'demo-lobby',
    roomId: room.roomCode,
    phase: 'lobby',
    stateVersion: 0,
    targetPlayerCount: room.targetPlayerCount,
    hostId: room.ownerPlayerId,
    startPlayerId: null,
    players: room.members.map(member => ({
      id: member.playerId,
      seat: member.seat,
      name: member.nickname,
      isBot: false,
      isHost: member.isHost,
      ready: member.isReady,
      alive: true,
      handCount: 0,
      isCurrent: false,
    })),
    myPlayerId: ME,
    myHand: [],
    myReady: me.isReady,
    isHost: me.isHost,
    isMyTurn: false,
    canAct: false,
    currentPlayerId: null,
    currentPlayerName: '',
    turnsRemaining: 0,
    turnNumber: 0,
    drawPileCount: 0,
    discardPile: [],
    pending: null,
    winnerPlayerId: null,
    winnerName: null,
    events: [],
    canStart:
      room.members.length === room.targetPlayerCount && room.members.every(member => member.isReady),
    startBlockReason:
      room.members.length < room.targetPlayerCount
        ? `还差 ${room.targetPlayerCount - room.members.length} 人`
        : room.members.some(member => !member.isReady)
          ? '有玩家未准备'
          : null,
  };
}

export function PrototypeApp({ onExit }: { onExit: () => void }) {
  const [screen, setScreen] = useState<Screen>('home');
  const [room, setRoom] = useState<RoomView | null>(null);
  const [table, setTable] = useState<TableState | null>(null);
  const [vote, setVote] = useState<VoteSnapshot | null>(null);
  const [outcome, setOutcome] = useState<VoteOutcome>('none');
  const [notice, setNotice] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [nickname, setNickname] = useState('小橘（演示）');
  const [target, setTarget] = useState<2 | 3 | 4 | 5>(4);

  const view = useMemo(() => (table ? tableView(table) : null), [table]);

  const resetTo = (next: Screen) => {
    setVote(null);
    setOutcome('none');
    setNotice('');
    setScreen(next);
  };

  const startMultiplayer = (nextRoom: RoomView) => {
    setRoom(nextRoom);
    setNotice('');
    setVote(null);
    setOutcome('none');
    setScreen('waiting');
  };

  const startTable = (sourceRoom: RoomView) => {
    setRoom({ ...sourceRoom, status: 'playing' });
    setTable(buildTable(sourceRoom));
    setVote(null);
    setOutcome('none');
    setNotice('');
    setScreen('table');
  };

  const startVote = (sourceRoom: RoomView) => {
    const initiator = sourceRoom.members.find(member => member.playerId === ME) ?? sourceRoom.members[0]!;
    setVote({
      status: 'active',
      initiatorPlayerId: initiator.playerId,
      deadlineAt: Date.now() + 120_000,
      entries: sourceRoom.members.map(member => ({
        playerId: member.playerId,
        choice: member.playerId === initiator.playerId ? 'approve' : 'pending',
        implicit: false,
      })),
    });
    setOutcome('none');
    setNotice('');
  };

  const passVote = () => {
    if (!vote || !room) return;
    setVote(null);
    setOutcome('passed');
    setRoom({ ...room, status: 'dissolved', dissolvedAt: Date.now() });
    if (table) setTable({ ...table, room: { ...table.room, status: 'dissolved' } });
    setNotice('投票结果：全员同意，房间已解散。本局按对局中止处理，不记胜利。');
  };

  const rejectVote = () => {
    if (!vote) return;
    setVote(null);
    setOutcome('rejected');
    setNotice('投票被否决：有玩家拒绝，投票取消，对局继续。发起人继续留在本局正常参与。');
  };

  const dockWaiting = (
    <div className="bc-proto-dock">
      <span className="bc-proto-dock__label">演示控制</span>
      <Button size="tiny" variant="ghost" onClick={() => room && startMultiplayer(buildRoom(2, room.ownerPlayerId === ME))}>
        2 人房
      </Button>
      <Button size="tiny" variant="ghost" onClick={() => room && startMultiplayer(buildRoom(3, room.ownerPlayerId === ME))}>
        3 人房
      </Button>
      <Button size="tiny" variant="ghost" onClick={() => room && startMultiplayer(buildRoom(5, room.ownerPlayerId === ME))}>
        5 人满员
      </Button>
      <Button
        size="tiny"
        variant="ghost"
        onClick={() => room && startMultiplayer({ ...room, members: room.members.map(member => ({ ...member, isReady: true })) })}
      >
        全员准备
      </Button>
      <Button
        size="tiny"
        variant="ghost"
        onClick={() => room && startMultiplayer({ ...room, members: room.members.map(member => ({ ...member, isReady: member.isHost })) })}
      >
        全部未准备
      </Button>
      <Button
        size="tiny"
        variant="ghost"
        onClick={() =>
          room &&
          startMultiplayer({
            ...room,
            members: room.members.map((member, index) => ({ ...member, online: index !== 1 })),
          })
        }
      >
        模拟一人离线
      </Button>
      <Button size="tiny" variant="ghost" onClick={() => room && startMultiplayer(buildRoom(room.targetPlayerCount as 2 | 3 | 4 | 5, room.ownerPlayerId !== ME))}>
        切换房主视角
      </Button>
    </div>
  );

  const dockTable = (
    <div className="bc-proto-dock">
      <span className="bc-proto-dock__label">演示控制</span>
      <Button size="tiny" variant="ghost" onClick={() => room && startVote(room)}>
        发起解散投票
      </Button>
      <Button size="tiny" variant="ghost" onClick={passVote} disabled={!vote}>
        模拟全员同意
      </Button>
      <Button size="tiny" variant="ghost" onClick={rejectVote} disabled={!vote}>
        模拟有人拒绝
      </Button>
      <Button size="tiny" variant="ghost" onClick={() => vote && setVote(null)} disabled={!vote}>
        撤销投票
      </Button>
      <Button
        size="tiny"
        variant="ghost"
        onClick={() => {
          if (!room) return;
          startTable(buildRoom(room.targetPlayerCount as 2 | 3 | 4 | 5, room.ownerPlayerId === ME, true));
        }}
      >
        重建当前人数牌桌
      </Button>
      <Button size="tiny" variant="ghost" onClick={() => { setNotice(''); setOutcome('none'); resetTo('waiting'); }}>
        返回等待房间
      </Button>
    </div>
  );

  const chrome = (
    <div className="bc-proto-bar">
      <span>
        <strong>交互原型</strong> · 本地模拟数据，不连接服务器、不写入数据库
      </span>
      <span className="bc-ds__row" style={{ gap: 6 }}>
        <button type="button" onClick={() => resetTo('home')}>
          原型首页
        </button>
        <button type="button" onClick={() => navigate('/design')}>
          设计规范
        </button>
        <button type="button" onClick={onExit}>
          返回真实首页
        </button>
      </span>
    </div>
  );

  if (screen === 'home') {
    return (
      <>
        {chrome}
        <HomeScreen
          savedGame={null}
          onCreate={count => {
            const soloRoom = buildRoom(count, true, true, 'SOLO23');
            setRoom(soloRoom);
            setScreen('soloWaiting');
          }}
          onContinue={() => undefined}
          onForgetSave={() => undefined}
          onJoinCode={code => {
            setCodeInput(code);
            startMultiplayer(buildRoom(4, false, false, code));
          }}
          onMultiplayer={() => {
            setRoom(null);
            resetTo('lobby');
          }}
          onRulesPage={() => navigate('/rules')}
          onDemo={() => navigate('/demo')}
          onDesign={() => navigate('/design')}
          onPrototype={() => resetTo('home')}
        />
      </>
    );
  }

  if (screen === 'soloWaiting') {
    const soloRoom = room ?? buildRoom(3, true, true, 'SOLO23');
    return (
      <>
        {chrome}
        <div style={{ padding: '0 var(--bc-space-4) var(--bc-space-4)' }}>
          <Banner tone="demo">演示模式：此处的模拟玩家与开局操作均为本地状态，不会创建真实单机存档。</Banner>
        </div>
        <RoomScreen
          view={lobbyView(soloRoom)}
          onJoinBot={() => {
            if (soloRoom.members.length >= soloRoom.targetPlayerCount) return;
            const seat = soloRoom.members.length + 1;
            setRoom({
              ...soloRoom,
              members: [
                ...soloRoom.members,
                {
                  playerId: `demo-bot-${seat}`,
                  nickname: `演示玩家 ${seat}`,
                  seat,
                  joinSequence: seat,
                  isReady: true,
                  online: true,
                  isHost: false,
                  eliminated: false,
                  isSpectator: false,
                },
              ],
            });
          }}
          onToggleReady={() =>
            setRoom({
              ...soloRoom,
              members: soloRoom.members.map(member =>
                member.playerId === ME ? { ...member, isReady: !member.isReady } : member,
              ),
            })
          }
          onStart={() => startTable(soloRoom)}
          onBack={() => resetTo('home')}
        />
      </>
    );
  }

  if (screen === 'lobby') {
    return (
      <>
        {chrome}
        <LobbyView
          demo
          nickname={nickname}
          codeInput={codeInput}
          target={target}
          busy={false}
          connected
          connecting={false}
          error=""
          onNickname={setNickname}
          onCode={setCodeInput}
          onTarget={setTarget}
          onCreate={() => startMultiplayer(buildRoom(target, true))}
          onJoin={() => startMultiplayer(buildRoom(4, false, false, codeInput || 'DHKM23'))}
          onRetry={() => undefined}
          onBack={() => resetTo('home')}
        />
      </>
    );
  }

  if (screen === 'waiting') {
    const current = room ?? buildRoom(4, true);
    return (
      <>
        {chrome}
        <WaitingRoomView
          demo
          demoNote="演示模式：房间与玩家为本地模拟，不连接服务器。下方控制条可切换人数、准备与离线状态。"
          room={current}
          me={ME}
          busy={false}
          connected
          onToggleReady={() =>
            setRoom({
              ...current,
              members: current.members.map(member =>
                member.playerId === ME ? { ...member, isReady: !member.isReady } : member,
              ),
            })
          }
          onStart={() => startTable(current)}
          onRemove={playerId =>
            setRoom({ ...current, members: current.members.filter(member => member.playerId !== playerId) })
          }
          onLeave={() => {
            setRoom(null);
            resetTo('lobby');
          }}
        />
        <div className="bc-page clay" style={{ paddingTop: 0 }}>
          {dockWaiting}
        </div>
      </>
    );
  }

  const currentRoom = table?.room ?? room ?? buildRoom(4, true, true);
  const currentView = view ?? tableView(buildTable(currentRoom));

  return (
    <>
      {chrome}
      {outcome === 'passed' ? (
        <div className="bc-page clay" style={{ maxWidth: 640 }}>
          <section className="panel">
            <h1 className="bc-title">房间已解散</h1>
            <p className="bc-subtitle" style={{ marginTop: 8 }}>
              {notice}
            </p>
            <div className="bc-btn-row" style={{ marginTop: 16 }}>
              <Button variant="primary" onClick={() => { setRoom(null); setTable(null); resetTo('lobby'); }}>
                返回大厅
              </Button>
              <Button variant="ghost" onClick={() => { setOutcome('none'); setNotice(''); }}>
                留在本页查看
              </Button>
            </div>
          </section>
        </div>
      ) : (
        <>
          {notice ? (
            <div style={{ padding: 'var(--bc-space-3) var(--bc-space-4) 0' }}>
              <Banner tone={outcome === 'rejected' ? 'warn' : 'info'}>{notice}</Banner>
            </div>
          ) : null}
          <TableScreen
            view={currentView}
            meta={{
              roomCode: currentRoom.roomCode,
              demo: true,
              vote,
              allowVoteChange: true,
              inviteAllowed: false,
              onCopyInvite: () => setNotice('演示环境不会生成真实邀请链接。'),
              onRequestDissolve: () => startVote(currentRoom),
              onCastVote: choice => {
                setVote(current =>
                  current
                    ? {
                        ...current,
                        entries: current.entries.map(entry =>
                          entry.playerId === ME ? { ...entry, choice, implicit: false } : entry,
                        ),
                      }
                    : current,
                );
              },
              onLeave: () => {
                setRoom(null);
                setTable(null);
                resetTo('lobby');
              },
              leaveLabel: '离开房间',
            }}
            onPlay={cardIds => {
              if (!table) return false;
              const played = table.hand.filter(card => cardIds.includes(card.id));
              if (played.length === 0) return false;
              const nextHand = table.hand.filter(card => !cardIds.includes(card.id));
              setTable({
                ...table,
                hand: nextHand,
                discard: [...table.discard, ...played],
                log: [
                  ...table.log,
                  {
                    seq: table.log.length + 1,
                    kind: 'play',
                    message: `我 打出 ${played.map(card => (card.type === 'cat' ? '特殊猫咪' : card.type)).join('、')}（演示）`,
                  },
                ],
              });
              return true;
            }}
            onDraw={() => {
              if (!table) return false;
              setTable({
                ...table,
                draw: Math.max(0, table.draw - 1),
                log: [
                  ...table.log,
                  { seq: table.log.length + 1, kind: 'draw', message: '我 抽了一张牌（演示）' },
                ],
              });
              return true;
            }}
            onCounter={() => setNotice('演示环境：休想响应已在真实对局中可用，此处不模拟结算。')}
            onFavorGive={() => setNotice('演示环境：恩惠交牌已在真实对局中可用，此处不模拟结算。')}
            onResolveBomb={() => setNotice('演示环境：炸弹处理已在真实对局中可用，此处不模拟结算。')}
            onInsertBomb={() => setNotice('演示环境：炸弹放回位置已在真实对局中可用。')}
            onAckFuture={() => setNotice('演示环境：预见未来已在真实对局中可用。')}
          />
        </>
      )}
      <div className="bc-page clay" style={{ paddingTop: 0 }}>
        <div className="bc-ds__row" style={{ marginBottom: 8 }}>
          <Pill tone="demo">当前为演示牌桌</Pill>
          <span className="bc-note">
            真实对局规则、随机与结算由服务端与 game-core 执行；本页只演示视觉与交互状态。
          </span>
        </div>
        {dockTable}
      </div>
    </>
  );
}
