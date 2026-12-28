import { useLayoutEffect, useRef, useState } from 'react';
import { createAnimMeta } from '../visual/anim/meta';
import { effectDuration } from '../visual/animation';
import { visualSettings } from '../visual/settings';
import { loadAtlas } from './canvas/atlas';
import { TableRenderer } from './canvas/renderer';

const examples = [
  ['attack', '攻击'], ['burger', '猫咪组合'], ['bomb', '抽到炸弹'], ['boom', '爆炸淘汰'],
  ['defuse', '拆除'], ['insert', '放回'], ['nope', '休想'], ['skip', '跳过'],
  ['shuffle', '洗混'], ['favor', '恩惠'], ['give', '交牌'], ['seeFuture', '预见未来'],
  ['draw', '抽牌'], ['deal', '发牌'], ['turn', '回合切换'], ['win', '胜者入场'],
] as const;

// 图鉴只绘制示例牌，不持有房间视图或任何游戏回调。
export default function EffectGallery() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<TableRenderer | null>(null);
  const [sample, setSample] = useState({ index: 0 });
  const [effect, label] = examples[sample.index]!;

  useLayoutEffect(() => {
    const surface = canvas.current!;
    const table = new TableRenderer(surface, loadAtlas(() => table.renderNow()));
    const prefs = visualSettings.get();
    table.setTheme(prefs.theme ?? 0);
    table.setSettings({ lowFx: prefs.lowFx, flash: prefs.flash });
    table.resize(1060, 510);
    table.setScene({
      phase: 'playing', turn: { number: 1, remaining: 1, currentName: '我', mine: true, canAct: false },
      me: { id: 'self', name: '我', seat: 1, alive: true, handCount: 5, defuseCount: 1, spectator: false },
      opponents: [2, 3].map(seat => ({ id: String(seat), seat, avatarIndex: 5 + seat, name: '玩家 ' + seat,
        alive: true, current: false, offline: false, handCount: 5 })),
      groups: [], piles: { draw: 24, discard: [] }, pending: null, winnerName: '我', selectedIds: [], targets: [],
    });
    renderer.current = table;
    return () => { renderer.current = null; table.dispose(); };
  }, []);

  useLayoutEffect(() => {
    const table = renderer.current!;
    const combo = effect === 'burger';
    const keys = effect === 'seeFuture' ? ['attack', 'skip', 'shuffle']
      : combo ? ['burger', 'burger', 'burger'] : [effect === 'insert' ? 'bomb' : effect];
    const meta = createAnimMeta({
      gameId: 'preview', stateVersion: 0, order: 0, effect,
      type: effect === 'boom' ? 'eliminate' : effect === 'deal' ? 'deal' : 'play',
      sourcePlayerId: effect === 'boom' || effect === 'give' ? '2' : 'self',
      targetPlayerId: effect === 'give' ? 'self' : '2',
      duration: effectDuration(effect, { dealLastDelay: 980, fromPlay: combo || ['attack','skip','shuffle'].includes(effect) }),
      cards: ['give', 'draw'].includes(effect) ? [] : keys.map(key => ({
        cardId: null, key, label: key === 'burger' ? '汉堡猫' : examples.find(([id]) => id === key)?.[1] ?? label,
        visibility: 'public',
      })),
      count: effect === 'deal' ? 15 : 5,
      params: { mine: true, comboCount: combo ? 3 : 0 },
    });
    const start = performance.now();
    let frame = 0;
    const paint = (now: number) => {
      const progress = Math.min(1, (now - start) / meta.duration);
      table.setEffect({ meta, progress });
      table.renderNow();
      if (progress < 1) frame = requestAnimationFrame(paint);
    };
    paint(start);
    return () => cancelAnimationFrame(frame);
  }, [sample, effect, label]);

  return <div className="effect-gallery">
    <p className="hint">静音示例，点击名称重播。当前对局仍在进行。</p>
    <canvas ref={canvas} aria-label={label + '动画示例'} />
    <div className="bc-btn-row">
      {examples.map(([key, name], index) => <button key={key} className="bc-menu__item"
        aria-pressed={effect === key} onClick={() => setSample({ index })}>{name}</button>)}
    </div>
  </div>;
}
