import { validateNickname } from '@bombcat/room-core';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CARD_SPRITE_INDEX } from '../table/canvas/atlas';
import {
  Avatar,
  Button,
  spriteStyle,
  Field,
  Modal,
  RoomCodeInput,
  Segmented,
} from '../design/ui';
import { loadNickname, saveNickname } from '../multiplayer/api';
import { SOLO_COUNTS, type SoloCount } from '../soloSetup';
import { ROOM_CODE_PATTERN } from '../router';

import { SettingSwitch } from '../design/SettingSwitch';
import { GameIcon } from '../game-ui/icons';
import { visualSettings } from '../visual/settings';
import golden from './lobby/golden.webp';
import './lobby/home.css';

export interface SavedGameSummary {
  playerCount: number;
  turnNumber: number;
  savedAt: string;
}

interface HomeScreenProps {
  savedGame: SavedGameSummary | null;
  soloCount?: SoloCount;
  onSoloCountChange?: (count: SoloCount) => void;
  onCreate: (count: SoloCount, name: string, seed: number | undefined) => void;
  onContinue: () => void;
  onForgetSave: () => void;
  onJoinCode: (code: string) => void;
  onMultiplayer: () => void;
  onRulesPage: () => void;
  onDemo: () => void;
}

const SHOWCASE = ['defuse', 'bomb', 'nope'] as const;

function formatSavedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '时间未知';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

export function HomeScreen({
  savedGame,
  soloCount,
  onSoloCountChange,
  onCreate,
  onContinue,
  onForgetSave,
  onJoinCode,
  onMultiplayer,
  onRulesPage,
  onDemo,
}: HomeScreenProps) {
  const prefs = useSyncExternalStore(visualSettings.subscribe, visualSettings.get);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    const onBack = () => setSettingsOpen(Boolean(window.history.state?.lobbySettings));
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);
  function openSettings() {
    window.history.pushState({ lobbySettings: true }, '');
    setSettingsOpen(true);
  }
  function closeSettings() {
    if (window.history.state?.lobbySettings) window.history.back();
    setSettingsOpen(false);
  }

  const [localCount, setLocalCount] = useState<SoloCount>(4);
  const count = soloCount ?? localCount;
  const setCount = (value: SoloCount) => {
    setLocalCount(value);
    onSoloCountChange?.(value);
  };
  const [dialog, setDialog] = useState<'nickname' | 'join' | 'save' | 'delete' | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [name, setName] = useState(() => {
    try { return loadNickname(); } catch { return ''; }
  });
  const [draft, setDraft] = useState('');
  const [code, setCode] = useState('');
  const [nicknameTouched, setNicknameTouched] = useState(false);
  const nicknameInput = useRef<HTMLInputElement>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const validCode = ROOM_CODE_PATTERN.test(code);
  const close = () => setDialog(null);
  const nicknameIssue = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return '昵称太短';
    const length = Array.from(trimmed).reduce((sum, char) => sum + (/\p{Script=Han}/u.test(char) ? 2 : 1), 0);
    if (length < 4) return '昵称太短';
    if (length > 16) return '昵称过长';
    if (!/^[\p{Script=Han}A-Za-z0-9_]+$/u.test(trimmed)) return '包含不支持字符';
    return validateNickname(trimmed)?.detail ?? '';
  };
  useEffect(() => {
    if (dialog !== 'nickname') return;
    const input = nicknameInput.current;
    input?.focus();
    input?.select();
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setKeyboardOpen(viewport.height < window.innerHeight * .78);
    viewport.addEventListener('resize', update);
    update();
    return () => viewport.removeEventListener('resize', update);
  }, [dialog]);

  const saveInfo = savedGame && (
    <small>{savedGame.playerCount} 人 · 第 {savedGame.turnNumber} 回合 · {formatSavedAt(savedGame.savedAt)}</small>
  );

  return (
    <>
      <main className="lobby" data-quiet={prefs.lowFx}>
        <h1><span>BOMB CAT</span>炸弹猫咪</h1>
        <section className="lobby-save" aria-label="游客存档">
          <button className="lobby-profile" aria-label={`编辑昵称，${name || '游客'}`} onClick={() => {
            setDraft(name);
            setNicknameTouched(false);
            setDialog('nickname');
          }}>
            <img src={golden} alt="" />
            <strong>{name || '游客'}</strong>
            <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
              <path fill="currentColor" d="M2 18l1-5L15 1l4 4L7 17z"/>
            </svg>
          </button>
          {savedGame && <>
            <div className="lobby-resume">
              <button className="honey" onClick={onContinue}>继续上局</button>
              {saveInfo}
            </div>
            <button className="lobby-more" onClick={() => setDialog('save')} aria-label="存档详情">
              <svg width="24" height="8" fill="currentColor" aria-hidden="true">
                {[4, 12, 20].map(cx => <circle key={cx} cx={cx} cy="4" r="2.5" />)}
              </svg>
            </button>
          </>}
        </section>

        <div className="lobby-cat">
          <img src={golden} fetchPriority="high" alt="戴星扣绿领巾、手握爪印卡牌的金渐层猫咪" />
        </div>
        <section className="lobby-solo">
          <div className="lobby-solo-heading">
          <h2>单机模式</h2>
          <div className="lobby-cards" aria-hidden="true">
            {SHOWCASE.map(type => (
              <span key={type} className="bc-showcase" style={spriteStyle(CARD_SPRITE_INDEX[type])} />
            ))}
          </div>
          </div>
          <Segmented options={SOLO_COUNTS} value={count} onChange={setCount} ariaLabel="单机模式人数" />
          <button className="lobby-play honey" onClick={() => onCreate(count, name || '我', undefined)}>
            <svg width="30" height="32" viewBox="0 0 30 32" aria-hidden="true">
              <path d="M4 6Q4 1 9 4L26 14Q29 16 26 18L9 28Q4 31 4 26Z" fill="#fff9df" stroke="#994817" strokeWidth="3"/>
            </svg>
            开始单机
          </button>
        </section>

        <nav>
          <button onClick={() => setRulesOpen(true)}>
            <GameIcon name="info" />查看规则
          </button>
          <button onClick={openSettings}>
            <GameIcon name="settings" />设置
          </button>
          <button className="lobby-tv" onClick={onDemo}>
            <svg viewBox="0 0 86 74" width="82" aria-hidden="true">
              <path d="M29 5L41 18 55 4M20 62v8m46-8v8" stroke="#65351f" strokeWidth="6" strokeLinecap="round" fill="none"/>
              <rect x="3" y="16" width="80" height="50" rx="14" fill="#ffb33e" stroke="#753d21" strokeWidth="4"/>
              <rect x="10" y="22" width="52" height="37" rx="10" fill="#427371" stroke="#fff3c3" strokeWidth="3"/>
              <path d="M30 30v21l17-10Z" fill="#fff9da"/>
              <circle cx="72" cy="32" r="5" fill="#fff3c3"/>
              <path d="M68 45h8m-8 6h8" stroke="#834322" strokeWidth="3" strokeLinecap="round"/>
            </svg>
            新手指引
          </button>
        </nav>

        <section className="lobby-online">
          <h2>多人模式</h2>
          <p>创建房间，邀请好友一起玩</p>
          <button className="lobby-play honey" onClick={onMultiplayer}>
            <GameIcon name="users" size={32} />多人联机
          </button>
          <button className="lobby-join" onClick={() => {
            setCode('');
            setDialog('join');
          }}>加入房间</button>
        </section>
      </main>

      {(dialog === 'join' || dialog === 'nickname') && (
        <Modal title={dialog === 'join' ? '加入房间' : '编辑昵称'} onClose={close} dismissOnBackdrop>
          {dialog === 'nickname' && <button className="home-dialog-close" aria-label="关闭编辑昵称" onClick={close}>×</button>}
          <form className="lobby-editor" onSubmit={event => {
            event.preventDefault();
            if (dialog === 'join') {
              if (validCode) onJoinCode(code);
            } else if (!nicknameIssue(draft)) {
              const trimmed = draft.trim();
              setName(trimmed);
              try { saveNickname(trimmed); } catch { /* 禁用本地存储时仍可在本页使用昵称。 */ }
              close();
            } else {
              setNicknameTouched(true);
            }
          }}>
            {dialog === 'join' ? (
              <RoomCodeInput value={code} onChange={setCode} />
            ) : (
              <label className="nickname-editor-field" data-keyboard-open={keyboardOpen}>
                <span className="nickname-input-wrap">
                  <input ref={nicknameInput} value={draft} maxLength={16} placeholder="请输入昵称" aria-label="昵称"
                    aria-invalid={nicknameTouched && !!nicknameIssue(draft)} onChange={event => { setNicknameTouched(true); setDraft(event.target.value.replace(/^\s+/, '')); }} />
                  {draft && <button type="button" className="nickname-clear" aria-label="清除昵称" onClick={() => setDraft('')}>×</button>}
                </span>
                <span className="nickname-meta"><span>2–8个汉字，或4–16位英文/数字/下划线</span><span>{Array.from(draft.trim()).length}/16</span></span>
                {nicknameTouched && nicknameIssue(draft) && <span className="field__error" role="alert">{nicknameIssue(draft)}</span>}
              </label>
            )}
            <Button variant="muted" onClick={close}>取消</Button>
            <Button type="submit" variant="primary" disabled={dialog === 'join' ? !validCode : !!nicknameIssue(draft)}>
              {dialog === 'join' ? '加入房间' : '确认'}
            </Button>
          </form>
        </Modal>
      )}

      {dialog === 'save' && (
        <Modal title="存档详情" onClose={close} narrow>
          {saveInfo}
          <div className="modal__actions">
            <Button variant="muted" onClick={close}>返回</Button>
            <Button variant="danger" onClick={() => setDialog('delete')}>删除存档</Button>
          </div>
        </Modal>
      )}

      {settingsOpen && (
        <Modal title="设置" onClose={closeSettings} dismissOnBackdrop>
          <button className="home-dialog-close" aria-label="关闭设置" onClick={closeSettings}>×</button>
          <div className="home-settings">
            <SettingSwitch label="减少动态效果" checked={prefs.lowFx} onChange={lowFx => visualSettings.update({ lowFx })} />
            <SettingSwitch label="全部静音" checked={!!prefs.muted} onChange={muted => visualSettings.update({ muted })} />
            <Button variant="primary" onClick={closeSettings}>完成</Button>
          </div>
        </Modal>
      )}

      {rulesOpen ? (
        <Modal title="规则摘要" onClose={() => setRulesOpen(false)}>
          <div className="home-rules-summary" tabIndex={0} role="region" aria-label="规则摘要正文">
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
                <li>人齐并且都准备好后，房主才能开始游戏。</li>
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

      {dialog === 'delete' ? (
        <Modal
          title="确定删除该存档？"
          onClose={close}
          narrow
          description="只删除本地单机存档，不影响游客会话。删除后就不能继续这局单机游戏了。"
        >
          <div className="modal__actions">
            <Button
              variant="danger"
              onClick={() => {
                close();
                onForgetSave();
              }}
            >
              确认删除
            </Button>
            <Button variant="muted" onClick={close}>
              取消
            </Button>
          </div>
        </Modal>
      ) : null}
    </>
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
      <p>和电脑过两招，随时开局。</p>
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
        <p className="bc-ds__label">方案 A · 并列等权（对照稿）</p>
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
