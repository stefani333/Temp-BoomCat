/*
 * 可浏览设计规范页（/design）。
 * 真实引用 tokens.css 与 design.css 中的变量和组件，不展示截图。
 * 本页不进入产品导航，仅作为 D-1 设计交付物。
 */
import { useState } from 'react';
import type { Card } from '@bombcat/game-core';
import {
  Avatar,
  Banner,
  BrandMark,
  Button,
  CatArt,
  EmptyState,
  FaceDownCard,
  Field,
  GameCard,
  Loading,
  Modal,
  OnlineDot,
  Pill,
  RoomCodeInput,
  Segmented,
  Skeleton,
} from './ui';
import { ModeLayoutVariants } from '../screens/HomeScreen';

const SWATCHES: Array<{ name: string; value: string; usage: string }> = [
  { name: '--bc-paper', value: '#f7e7c8', usage: '页面背景、奶油纸张底' },
  { name: '--bc-paper-white', value: '#fffaf0', usage: '面板、卡牌正面、弹窗' },
  { name: '--bc-paper-2', value: '#eed8b3', usage: '次级底色、分隔区' },
  { name: '--bc-paper-sunk', value: '#f2dfbd', usage: '凹陷区、只读区域' },
  { name: '--bc-kraft', value: '#c98a4b', usage: '纸箱棕、品牌装饰、头像底色' },
  { name: '--bc-kraft-dark', value: '#a86c34', usage: '小标题、辅助强调' },
  { name: '--bc-orange', value: '#e2551b', usage: '主操作、品牌强调、选中态' },
  { name: '--bc-orange-deep', value: '#b23f0e', usage: '主操作描边与硬阴影' },
  { name: '--bc-green', value: '#2f6b4f', usage: '次操作、成功、已准备' },
  { name: '--bc-green-deep', value: '#234f3a', usage: '次操作描边、深绿文字' },
  { name: '--bc-amber', value: '#d99a1e', usage: '警告、提醒条、继续上局' },
  { name: '--bc-red', value: '#b3372a', usage: '危险操作、淘汰、错误' },
  { name: '--bc-blue', value: '#3b6a86', usage: '信息提示、演示标注' },
  { name: '--bc-ink', value: '#2a2018', usage: '主文字、粗描边、深色底' },
  { name: '--bc-ink-2', value: '#5b4a39', usage: '次级文字' },
  { name: '--bc-ink-3', value: '#8b7660', usage: '辅助说明、占位' },
  { name: '--bc-line', value: '#d8bd97', usage: '信息区分隔线' },
  { name: '--bc-table', value: '#6b4527', usage: '牌桌木质底' },
  { name: '--bc-disabled', value: '#c9b79d', usage: '禁用按钮与控件' },
];

const FONT_ROWS = [
  { token: '--bc-fs-3xl', size: 42, label: '结算获胜者数字与标题' },
  { token: '--bc-fs-2xl', size: 30, label: '页面主标题' },
  { token: '--bc-fs-xl', size: 22, label: '区块标题、回合提示' },
  { token: '--bc-fs-lg', size: 17, label: '卡牌区标题、弹窗标题' },
  { token: '--bc-fs-md', size: 15, label: '正文、按钮' },
  { token: '--bc-fs-sm', size: 13, label: '辅助说明、座位信息' },
  { token: '--bc-fs-xs', size: 12, label: '标签、日志、房间号说明' },
];

const DEMO_CARDS: Card[] = [
  { id: 'ds-bomb', type: 'bomb' },
  { id: 'ds-defuse', type: 'defuse' },
  { id: 'ds-nope', type: 'nope' },
  { id: 'ds-favor', type: 'favor' },
  { id: 'ds-attack', type: 'attack' },
  { id: 'ds-skip', type: 'skip' },
  { id: 'ds-shuffle', type: 'shuffle' },
  { id: 'ds-future', type: 'seeFuture' },
  { id: 'ds-cat-1', type: 'cat', cat: 'iceCream' },
  { id: 'ds-cat-2', type: 'cat', cat: 'fries' },
  { id: 'ds-cat-3', type: 'cat', cat: 'burger' },
  { id: 'ds-cat-4', type: 'cat', cat: 'burrito' },
  { id: 'ds-cat-5', type: 'cat', cat: 'friedChicken' },
];

export function DesignSystemPage({ onBack }: { onBack: () => void }) {
  const [selected, setSelected] = useState<string[]>(['ds-attack']);
  const [dialog, setDialog] = useState<'none' | 'center' | 'sheet'>('none');
  const [code, setCode] = useState('');
  const [name, setName] = useState('试验田');

  return (
    <div className="bc-page">
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">阶段 D-1 · 设计交付物</p>
          <h1 className="bc-title">纸箱工坊设计规范</h1>
          <p className="bc-subtitle">本页直接引用项目中的 CSS 变量与共享组件，可随代码实时变化。</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          返回首页
        </Button>
      </header>

      <div className="bc-ds">
        <section className="bc-ds__section">
          <h2>品牌视觉</h2>
          <p>
            品牌标识由纸箱底、猫头与引线三部分组成；猫咪插画按品种改变耳形与配饰剪影，全部为原创几何图形，不使用外部 IP 素材。
          </p>
          <div className="bc-ds__row">
            <BrandMark size={72} />
            <BrandMark size={44} />
            <BrandMark size={28} />
            <div className="bc-ds__row" style={{ marginLeft: 24 }}>
              {(['iceCream', 'fries', 'burger', 'burrito', 'friedChicken'] as const).map(cat => (
                <span key={cat} style={{ color: 'var(--bc-kraft-dark)' }}>
                  <CatArt cat={cat} size={48} />
                </span>
              ))}
            </div>
          </div>
          <div className="bc-ds__row">
            {DEMO_CARDS.slice(0, 4).map(card => (
              <GameCard key={card.id} card={card} />
            ))}
            <FaceDownCard />
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>颜色 Token</h2>
          <p>每个颜色都有唯一语义，不允许在页面中直接写十六进制值。卡牌类型色仅用于卡牌顶部色带与图形。</p>
          <div className="bc-swatches">
            {SWATCHES.map(swatch => (
              <div key={swatch.name} className="bc-swatch">
                <span className="bc-swatch__chip" style={{ background: `var(${swatch.name})` }} />
                <strong>{swatch.name}</strong>
                <code>{swatch.value}</code>
                <span>{swatch.usage}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>字体与字号</h2>
          <p>正文使用系统中文字体栈，数字与房间号使用等宽字体；品牌标题使用 900 字重与紧凑行高建立识别度。</p>
          <div className="bc-ds__stack">
            {FONT_ROWS.map(row => (
              <div key={row.token} className="bc-scale-row">
                <code style={{ width: 120 }}>{row.token}</code>
                <span style={{ fontSize: row.size, fontWeight: row.size > 20 ? 900 : 400, lineHeight: 1.2 }}>
                  炸弹猫咪
                </span>
                <span className="bc-note">{row.label}</span>
              </div>
            ))}
            <div className="bc-scale-row">
              <code style={{ width: 120 }}>--bc-font-mono</code>
              <span style={{ fontFamily: 'var(--bc-font-mono)', fontSize: 22, letterSpacing: '0.2em' }}>ABC234</span>
              <span className="bc-note">房间号、手牌数、倒计时</span>
            </div>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>间距、圆角与阴影</h2>
          <div className="bc-ds__grid">
            <div className="bc-ds__stack">
              <p className="bc-ds__label">间距（4 的倍数）</p>
              {[1, 2, 3, 4, 5, 6].map(step => (
                <div key={step} className="bc-ds__row">
                  <code style={{ width: 92 }}>--bc-space-{step}</code>
                  <span
                    style={{ display: 'inline-block', width: `var(--bc-space-${step})`, height: 12, background: 'var(--bc-orange)' }}
                  />
                </div>
              ))}
            </div>
            <div className="bc-ds__stack">
              <p className="bc-ds__label">圆角</p>
              {['xs', 'sm', 'md', 'lg', 'xl', 'pill'].map(radius => (
                <div key={radius} className="bc-ds__row">
                  <code style={{ width: 120 }}>--bc-radius-{radius}</code>
                  <span
                    style={{
                      width: 64,
                      height: 28,
                      background: 'var(--bc-paper-white)',
                      border: '2px solid var(--bc-outline)',
                      borderRadius: `var(--bc-radius-${radius})`,
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="bc-ds__stack">
              <p className="bc-ds__label">阴影</p>
              {['xs', 'sm', 'md', 'lg'].map(shadow => (
                <div
                  key={shadow}
                  style={{
                    padding: '10px 12px',
                    background: 'var(--bc-paper-white)',
                    border: '1.5px solid var(--bc-line)',
                    borderRadius: 10,
                    boxShadow: `var(--bc-shadow-${shadow})`,
                    fontSize: 12,
                  }}
                >
                  --bc-shadow-{shadow}
                </div>
              ))}
              <div
                style={{
                  padding: '10px 12px',
                  background: 'var(--bc-orange)',
                  color: 'var(--bc-ink-invert)',
                  borderRadius: 999,
                  boxShadow: 'var(--bc-shadow-sticker)',
                  fontSize: 12,
                  textAlign: 'center',
                }}
              >
                --bc-shadow-sticker 贴纸硬阴影
              </div>
            </div>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>按钮</h2>
          <p>主按钮橙红、次按钮墨绿、危险按钮深红；其余操作用描边或幽灵按钮，保证同屏只有一个视觉最强操作。</p>
          <div className="bc-ds__row">
            <Button variant="primary">主操作</Button>
            <Button variant="accent">次操作</Button>
            <Button>默认按钮</Button>
            <Button variant="ghost">幽灵按钮</Button>
            <Button variant="danger">危险操作</Button>
            <Button variant="muted">安静按钮</Button>
            <Button variant="primary" disabled>
              禁用
            </Button>
            <Button variant="primary" loading>
              提交中
            </Button>
          </div>
          <div className="bc-ds__row">
            <Button size="sm" variant="primary">
              小号主操作
            </Button>
            <Button size="tiny" variant="ghost">
              极小按钮
            </Button>
            <Button variant="primary" block>
              通栏按钮
            </Button>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>输入框与分段控件</h2>
          <div className="bc-ds__grid">
            <div>
              <Field label="昵称" hint="1 至 24 个字符，仅本局展示">
                <input value={name} maxLength={24} onChange={event => setName(event.target.value)} />
              </Field>
              <Field label="错误示例" error="房间不存在或已关闭">
                <input value="ABC23" readOnly />
              </Field>
            </div>
            <div>
              <RoomCodeInput value={code} onChange={setCode} />
              <div className="field">
                <span>目标人数</span>
                <Segmented
                  options={[
                    { value: 2, label: '2 人' },
                    { value: 3, label: '3 人' },
                    { value: 4, label: '4 人' },
                    { value: 5, label: '5 人' },
                  ]}
                  value={4}
                  onChange={() => undefined}
                  ariaLabel="人数示例"
                />
                <span className="hint">禁用示例</span>
                <Segmented
                  options={[
                    { value: 2, label: '2 人' },
                    { value: 3, label: '3 人' },
                  ]}
                  value={2}
                  onChange={() => undefined}
                  disabled
                  ariaLabel="禁用分段示例"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>标签、头像与在线状态</h2>
          <div className="bc-ds__row">
            <Pill>默认</Pill>
            <Pill tone="host">房主</Pill>
            <Pill tone="me">我</Pill>
            <Pill tone="ready">已准备</Pill>
            <Pill tone="wait">未准备</Pill>
            <Pill tone="offline">离线</Pill>
            <Pill tone="out">已淘汰</Pill>
            <Pill tone="turn">你的回合</Pill>
            <Pill tone="attack">剩余 2 回合</Pill>
            <Pill tone="demo">演示</Pill>
          </div>
          <div className="bc-ds__row">
            <Avatar name="阿猫" size="lg" />
            <Avatar name="豆包" />
            <Avatar name="橘子" size="sm" />
            <Avatar name="小满" size="sm" eliminated />
            <span className="bc-ds__row" style={{ gap: 6 }}>
              <OnlineDot online />
              在线
            </span>
            <span className="bc-ds__row" style={{ gap: 6 }}>
              <OnlineDot online={false} />
              离线
            </span>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>卡牌</h2>
          <p>卡牌固定 3:4 比例；顶部色带区分类型，选中上浮并加橙色描边，不可操作时降低透明度并去饱和。</p>
          <div className="bc-ds__row">
            {DEMO_CARDS.map(card => (
              <GameCard
                key={card.id}
                card={card}
                selected={selected.includes(card.id)}
                onClick={() =>
                  setSelected(prev =>
                    prev.includes(card.id) ? prev.filter(id => id !== card.id) : [...prev, card.id],
                  )
                }
              />
            ))}
          </div>
          <div className="bc-ds__row">
            <GameCard card={DEMO_CARDS[0] as Card} disabled />
            <GameCard card={DEMO_CARDS[1] as Card} disabled />
            <span className="bc-note">不可操作状态</span>
            <GameCard card={DEMO_CARDS[2] as Card} compact />
            <GameCard card={DEMO_CARDS[3] as Card} compact />
            <span className="bc-note">紧凑状态（浮层内使用）</span>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>弹窗、底部抽屉与菜单</h2>
          <div className="bc-ds__row">
            <Button variant="primary" size="sm" onClick={() => setDialog('center')}>
              居中弹窗
            </Button>
            <Button variant="accent" size="sm" onClick={() => setDialog('sheet')}>
              底部抽屉
            </Button>
          </div>
          <div className="bc-menu" style={{ maxWidth: 420 }}>
            <p className="bc-menu__group-title">房间操作</p>
            <button type="button" className="bc-menu__item">
              申请解散房间
              <small>发起后由全员投票决定</small>
            </button>
            <button type="button" className="bc-menu__item" disabled>
              复制邀请链接
              <small>对局进行中禁止新玩家加入</small>
            </button>
            <button type="button" className="bc-menu__item bc-menu__item--danger">
              离开房间
              <small>与申请解散不同，本操作立即离开</small>
            </button>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>状态组件</h2>
          <div className="bc-ds__stack">
            <Banner tone="info">信息提示：正在连接联机服务。</Banner>
            <Banner tone="warn">警告：豆包已离线，重连后可继续对局。</Banner>
            <Banner tone="error" role="alert">
              错误：房间不存在或已关闭。
            </Banner>
            <Banner tone="demo">演示模式：以下状态为本地模拟数据。</Banner>
            <div className="bc-ds__row">
              <Skeleton height={16} width={220} />
              <Skeleton height={44} width={120} />
              <Skeleton height={44} width={120} />
            </div>
            <Loading label="加载状态示例" />
            <EmptyState title="还没有其他玩家" description="把邀请链接发给好友，或等待好友输入房间号加入。" />
            <div className="bc-ds__row">
              <span className="toast" style={{ position: 'static', transform: 'none' }}>
                Toast 示例：邀请链接已复制
              </span>
            </div>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>投票状态</h2>
          <div className="bc-vote" style={{ maxWidth: 420 }}>
            <div className="bc-vote__count">
              <strong>87</strong>
              <span>秒后超时按同意处理</span>
            </div>
            <ul className="bc-vote__list">
              <li className="bc-vote__row bc-vote__row--approve">
                <span>阿猫（发起人）</span>
                <span className="bc-vote__choice">同意</span>
              </li>
              <li className="bc-vote__row">
                <span>我</span>
                <span className="bc-vote__choice">未投票</span>
              </li>
              <li className="bc-vote__row bc-vote__row--reject">
                <span>豆包</span>
                <span className="bc-vote__choice">拒绝</span>
              </li>
              <li className="bc-vote__row">
                <span>橘子</span>
                <span className="bc-vote__choice">未投票（默认同意）</span>
              </li>
            </ul>
          </div>
        </section>

        <section className="bc-ds__section">
          <h2>入口层级对照稿（PD-09 待确认）</h2>
          <p>产品首页当前采用方案 A 并列等权。方案 B 仅用于评审对照，未进入产品页面，也未通过代码默认值替产品决定。</p>
          <ModeLayoutVariants />
        </section>

        <section className="bc-ds__section">
          <h2>待确认设计项</h2>
          <ul className="plain-list">
            <li>PD-07 横竖屏策略：本规范以竖屏为基准，未声明方向锁定，横屏方案待确认。</li>
            <li>PD-08 PWA 安装提示：未实现任何安装提示条。</li>
            <li>PD-09 单机与多人入口层级：产品页并列，对照稿见上一节。</li>
            <li>PD-10 对局中规则帮助形态：牌桌内为速查抽屉，独立规则页并存，最终形态待确认。</li>
            <li>PD-12 主动观战：未提供任何观战入口或分享链接。</li>
            <li>PD-15 本地数据清除：仅提供删除单机存档，未提供全量本地数据清除入口。</li>
          </ul>
        </section>
      </div>

      {dialog === 'center' ? (
        <Modal
          title="居中弹窗"
          onClose={() => setDialog('none')}
          actions={
            <>
              <Button variant="primary" onClick={() => setDialog('none')}>
                主操作
              </Button>
              <Button variant="muted" onClick={() => setDialog('none')}>
                取消
              </Button>
            </>
          }
        >
          <p className="modal__desc">桌面端使用居中浮层，宽度 480px；移动端自动切换为底部抽屉。</p>
        </Modal>
      ) : null}

      {dialog === 'sheet' ? (
        <Modal title="底部抽屉" onClose={() => setDialog('none')} sheet>
          <p className="modal__desc">移动端浮层从底部升起，最大高度 82vh，操作按钮固定在内容末尾。</p>
          <div className="modal__actions">
            <Button variant="primary" onClick={() => setDialog('none')}>
              知道了
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
