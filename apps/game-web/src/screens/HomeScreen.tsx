import { useState } from 'react';
import { cardDisplayName, type Card } from '@bombcat/game-core';
import {
  Avatar,
  BrandMark,
  Button,
  CardArt,
  Field,
  Modal,
  Pill,
  RoomCodeInput,
  Segmented,
} from '../design/ui';
import { ROOM_CODE_PATTERN } from '../router';

export interface SavedGameSummary {
  playerCount: number;
  turnNumber: number;
  savedAt: string;
}

interface HomeScreenProps {
  savedGame: SavedGameSummary | null;
  onCreate: (count: 2 | 3 | 4 | 5, name: string, seed: number | undefined) => void;
  onContinue: () => void;
  onForgetSave: () => void;
  onJoinCode: (code: string) => void;
  onMultiplayer: () => void;
  onRulesPage: () => void;
  onDemo: () => void;
  onDesign: () => void;
  onPrototype: () => void;
}

const COUNTS: Array<{ value: 2 | 3 | 4 | 5; label: string }> = [
  { value: 2, label: '2 人' },
  { value: 3, label: '3 人' },
  { value: 4, label: '4 人' },
  { value: 5, label: '5 人' },
];

const SHOWCASE: Card[] = [
  { id: 'showcase-bomb', type: 'bomb' },
  { id: 'showcase-defuse', type: 'defuse' },
  { id: 'showcase-nope', type: 'nope' },
  { id: 'showcase-cat', type: 'cat', cat: 'iceCream' },
];

const CARD_CODE: Record<string, string> = {
  bomb: 'BOMB',
  defuse: 'DEFUSE',
  nope: 'NOPE',
  cat: 'CAT',
};

function formatSavedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '时间未知';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

/**
 * G-01 游戏首页。
 * PD-09（单机与多人入口层级）尚未确认，因此两个模式卡采用等权重并列布局，
 * 不通过颜色、尺寸或顺序暗示主次；对照方案见 /design 规范页，不进入产品页面。
 * PD-08（PWA 安装提示）同样未确认，本页不出现任何安装提示。
 */
export function HomeScreen({
  savedGame,
  onCreate,
  onContinue,
  onForgetSave,
  onJoinCode,
  onMultiplayer,
  onRulesPage,
  onDemo,
  onDesign,
  onPrototype,
}: HomeScreenProps) {
  const [count, setCount] = useState<2 | 3 | 4 | 5>(4);
  const [moreOpen, setMoreOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [name, setName] = useState('我');
  const [seed, setSeed] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  const startSolo = () => {
    const seedValue = seed.trim() === '' ? undefined : Number(seed);
    onCreate(count, name.trim() || '我', Number.isFinite(seedValue) ? seedValue : undefined);
  };

  const join = () => {
    const normalized = code.trim().toUpperCase();
    if (!ROOM_CODE_PATTERN.test(normalized)) {
      setCodeError('请输入六位房间号，且不含 I、O、0、1');
      return;
    }
    setCodeError('');
    onJoinCode(normalized);
  };

  return (
    <div className="bc-page">
      <div className="bc-home">
        <div>
          <section className="bc-hero">
            <div className="bc-hero__brand">
              <BrandMark size={56} />
              <div>
                <p className="bc-eyebrow">BOMB CAT · 原创卡牌桌游</p>
                <h1 className="bc-hero__title">
                  炸弹猫咪
                  <span>别抽到炸弹</span>
                </h1>
              </div>
            </div>
            <p className="bc-hero__desc">
              2 至 5 人回合制抽牌淘汰。轮流出牌互相拆台，抽到炸弹猫时用拆除保命，活到最后的猫获胜。
            </p>
            <div className="bc-hero__facts">
              <Pill>2 至 5 人</Pill>
              <Pill>无需注册</Pill>
              <Pill>手机与桌面浏览器</Pill>
            </div>
            <div className="bc-hero__actions">
              <span className="bc-note">游客身份 · 无需注册，昵称仅在本局展示</span>
              <Button variant="ghost" size="sm" onClick={() => setRulesOpen(true)}>
                查看规则
              </Button>
            </div>
            <div className="bc-hero__cards" aria-hidden="true">
              {SHOWCASE.map(card => (
                <span key={card.id} className={`card card--${card.type}`}>
                  <span className="card__code">{CARD_CODE[card.type] ?? 'CARD'}</span>
                  <span className="card__art">
                    <CardArt card={card} />
                  </span>
                  <span className="card__name">{cardDisplayName(card)}</span>
                </span>
              ))}
            </div>
          </section>
        </div>

        <div className="bc-hero-side">
          {savedGame ? (
            <section className="bc-continue" aria-label="继续上局">
              <div className="bc-continue__meta">
                <strong>继续上局</strong>
                <span>
                  {savedGame.playerCount} 人 · 第 {savedGame.turnNumber} 回合 · {formatSavedAt(savedGame.savedAt)}
                </span>
              </div>
              <div className="bc-btn-row">
                <Button variant="primary" size="sm" onClick={onContinue}>
                  继续上局
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleteOpen(true)}>
                  删除存档
                </Button>
              </div>
            </section>
          ) : null}

          <div className="bc-mode-grid">
            <section className="bc-mode-card bc-mode-card--solo">
              <div className="bc-mode-card__head">
                <h2>单机模式</h2>
                <Avatar name="猫" size="sm" />
              </div>
              <p>与模拟玩家对局，无需等待其他人，随时开始。</p>
              <Segmented options={COUNTS} value={count} onChange={setCount} ariaLabel="单机模式人数" />
              <div className="bc-mode-card__actions">
                <Button variant="accent" block onClick={startSolo}>
                  创建并进入房间
                </Button>
                <button
                  type="button"
                  className="bc-note"
                  style={{
                    background: 'none',
                    border: 0,
                    cursor: 'pointer',
                    textAlign: 'left',
                    padding: '8px 2px 0',
                  }}
                  onClick={() => setMoreOpen(true)}
                >
                  更多设置（昵称、随机种子）
                </button>
              </div>
            </section>

            <section className="bc-mode-card bc-mode-card--multi">
              <div className="bc-mode-card__head">
                <h2>多人模式</h2>
                <Avatar name="队" size="sm" />
              </div>
              <p>创建房间邀请好友，或输入房间号加入对局。</p>
              <div className="bc-hero__facts">
                <Pill tone="ready">实时同步</Pill>
                <Pill tone="wait">2 至 5 人</Pill>
              </div>
              <div className="bc-mode-card__actions">
                <Button variant="primary" block onClick={onMultiplayer}>
                  多人联机
                </Button>
              </div>
            </section>
          </div>

          <section className="bc-quickjoin" aria-label="房间号快捷加入">
            <h2>有房间号？直接加入</h2>
            <RoomCodeInput
              value={code}
              onChange={value => {
                setCode(value);
                setCodeError('');
              }}
              error={codeError}
              onEnter={join}
            />
            <Button variant="primary" block onClick={join} disabled={code.length === 0}>
              加入房间
            </Button>
          </section>

          <p className="bc-note">单机与多人均为完整可玩模式；首页暂按并列呈现，入口主次仍待产品确认（PD-09）。</p>
        </div>
      </div>

      <footer className="bc-footer">
        <button type="button" onClick={onRulesPage}>
          完整规则
        </button>
        <button type="button" onClick={onDemo}>
          自动演示一局
        </button>
        <button type="button" onClick={onDesign}>
          设计规范（D-1）
        </button>
        <button type="button" onClick={onPrototype}>
          交互原型（本地演示）
        </button>
        <span>BOMB CAT · 纸箱工坊视觉方向</span>
      </footer>

      {moreOpen ? (
        <Modal
          title="单机设置"
          onClose={() => setMoreOpen(false)}
          sheet
          actions={
            <>
              <Button
                variant="primary"
                onClick={() => {
                  setMoreOpen(false);
                  startSolo();
                }}
              >
                开始游戏
              </Button>
              <Button variant="muted" onClick={() => setMoreOpen(false)}>
                收起
              </Button>
            </>
          }
        >
          <Field label="昵称" hint="最多 12 个字符，仅在本局展示">
            <input value={name} maxLength={12} onChange={event => setName(event.target.value)} />
          </Field>
          <Field label="随机种子" hint="留空则使用浏览器安全随机源；填写相同种子可复现对局">
            <input value={seed} inputMode="numeric" placeholder="留空则随机" onChange={event => setSeed(event.target.value)} />
          </Field>
          <p className="panel__note">当前人数：{count} 人。人数在创建后不可修改。</p>
        </Modal>
      ) : null}

      {rulesOpen ? (
        <Modal title="规则摘要" onClose={() => setRulesOpen(false)} sheet>
          <p className="modal__desc">内容摘自规则文档，完整规则以文档为准。</p>
          <div className="bc-ds__stack">
            <section>
              <h4>目标与回合</h4>
              <ul className="bc-rule-list">
                <li>最后存活的玩家获胜。</li>
                <li>回合内可打出任意数量可打出的卡牌，也可以直接抽牌结束回合。</li>
                <li>抽到的不是炸弹猫时加入手牌，然后轮到下一位存活玩家。</li>
              </ul>
            </section>
            <section>
              <h4>炸弹与淘汰</h4>
              <ul className="bc-rule-list">
                <li>抽到炸弹猫必须立即处理。</li>
                <li>有拆除时可打出一张，并秘密把炸弹猫放回抽牌堆任意位置。</li>
                <li>没有拆除则被淘汰，全部手牌移出本局。</li>
              </ul>
            </section>
            <section>
              <h4>房间与投票</h4>
              <ul className="bc-rule-list">
                <li>达到目标人数且全员准备后，房主才能开始游戏。</li>
                <li>申请解散需手动发起，除申请者外全员同意才通过。</li>
                <li>投票时限 2 分钟，超时按同意处理。</li>
              </ul>
            </section>
          </div>
          <div className="modal__actions">
            <Button variant="ghost" onClick={onRulesPage}>
              查看完整规则
            </Button>
            <Button variant="primary" onClick={() => setRulesOpen(false)}>
              知道了
            </Button>
          </div>
        </Modal>
      ) : null}

      {deleteOpen ? (
        <Modal
          title="删除本地存档"
          onClose={() => setDeleteOpen(false)}
          narrow
          description="删除后无法从首页继续上局。该操作只删除本地单机存档，不影响游客会话与其他浏览器数据。"
        >
          <div className="modal__actions">
            <Button
              variant="danger"
              onClick={() => {
                setDeleteOpen(false);
                onForgetSave();
              }}
            >
              确认删除
            </Button>
            <Button variant="muted" onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

/** 供设计规范页复用的入口层级对照稿（PD-09 未确认，仅展示不实现）。 */
export function ModeLayoutVariants() {
  const solo = (
    <section className="bc-mode-card bc-mode-card--solo">
      <div className="bc-mode-card__head">
        <h2>单机模式</h2>
        <Avatar name="猫" size="sm" />
      </div>
      <p>与模拟玩家对局，随时开始。</p>
      <Button variant="accent" block>
        开始单机
      </Button>
    </section>
  );
  const multi = (
    <section className="bc-mode-card bc-mode-card--multi">
      <div className="bc-mode-card__head">
        <h2>多人模式</h2>
        <Avatar name="队" size="sm" />
      </div>
      <p>创建或加入房间。</p>
      <Button variant="primary" block>
        多人联机
      </Button>
    </section>
  );
  return (
    <div className="bc-ds__compare">
      <div>
        <p className="bc-ds__label">方案 A · 并列等权（当前实现，PD-09 待确认）</p>
        <div className="bc-mode-grid">
          {solo}
          {multi}
        </div>
      </div>
      <div>
        <p className="bc-ds__label">方案 B · 多人优先（对照稿，未实现）</p>
        <div className="bc-ds__stack">
          {multi}
          {solo}
        </div>
      </div>
    </div>
  );
}
