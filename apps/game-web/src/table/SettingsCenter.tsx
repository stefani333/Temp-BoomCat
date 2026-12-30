import { useState, useSyncExternalStore } from 'react';
import { spriteStyle } from '../design/ui';
import { MenuDialog } from './MenuDialog';
import { SettingSwitch } from '../design/SettingSwitch';
import { visualSettings } from '../visual/settings';
import { tableThemes } from './canvas/materials';
import { version } from '../../package.json';

export function SettingsCenter({ close, home = false }: { close: () => void; home?: boolean }) {
  const [tab, setTab] = useState(0);
  const settings = useSyncExternalStore(visualSettings.subscribe, visualSettings.get, visualSettings.get);
  const volume = settings.musicVolume ?? 4;
  const theme = tableThemes.find(item => item.id === (settings.theme ?? 0))!;
  return <MenuDialog title="设置中心" close={close}>
    <div className={`settings-center${home ? ' settings-center--home' : ''}`}>
      <nav className="center-tabs" aria-label="设置分类">
        {['通用与声音', '牌桌与卡牌', '隐私与其他'].map((label, i) => <button key={label} aria-pressed={tab === i} onClick={() => setTab(i)}>{label}</button>)}
      </nav>
      <section className="center-content" aria-label={['通用与声音', '牌桌与卡牌', '隐私与其他'][tab]}>
        {tab === 0 && <>
          <h4 className="settings-group-title">声音设置 <span>{settings.muted ? '已静音' : '本机偏好'}</span></h4>
          <div className="sound-row">
            <SettingSwitch label="背景音乐" checked={!!settings.music} disabled={!!settings.muted} onChange={music => visualSettings.update({ music })} />
            <label className="ambience-level"><input type="range" aria-label="音乐音量" min={0} max={10} step={1} value={volume} aria-valuetext={`${volume * 10}%`} disabled={!settings.music || !!settings.muted} onChange={e => visualSettings.update({ musicVolume: e.target.valueAsNumber })} /><output>{volume * 10}%</output></label>
          </div>
          <SettingSwitch label="音效" checked={!settings.effectsMuted} disabled={!!settings.muted} onChange={enabled => visualSettings.update({ effectsMuted: !enabled })} />
          <SettingSwitch label="全部静音" checked={!!settings.muted} onChange={muted => visualSettings.update({ muted })} />
          {settings.muted && <small className="mute-note" role="status">已静音，关闭后恢复声音偏好</small>}
          <h4 className="settings-group-title">画面与动态 <span>即时生效</span></h4>
          <SettingSwitch label="减少动态效果" checked={settings.lowFx} onChange={lowFx => visualSettings.update({ lowFx })} />
          <SettingSwitch label="闪光效果" checked={settings.flash} onChange={flash => visualSettings.update({ flash })} />
        </>}
        {tab === 1 && <>
          <div className="theme-preview" style={{ background: `linear-gradient(140deg, ${theme.skyGradient.join(',')})` }}>
            <strong>{theme.title}</strong><div className="preview-felt" style={{ background: theme.felt }}><span className="preview-back">炸弹猫咪</span>{[0, 3, 13].map(id => <span key={id} className="guide-sprite" style={spriteStyle(id)} />)}</div>
          </div>
          <p className="theme-caption">每张牌桌都有自己的配乐</p>
          <div className="theme-choices" aria-label="牌桌主题">{tableThemes.map(item => <button key={item.id} aria-pressed={theme.id === item.id} onClick={() => visualSettings.update({ theme: item.id })}><span className="bc-avatar" style={spriteStyle(item.avatarIndex)} /><span>{item.title}<small>{theme.id === item.id ? '使用中' : item.track}</small></span></button>)}</div>
        </>}
        {tab === 2 && <div className="privacy-content"><h4>本地偏好与隐私</h4><p>声音、牌桌与动态效果偏好仅保存在本机，不上报服务端，也不进入玩家资料。</p><p>单机存档可在首页「存档详情」中查看并确认删除。</p><p>版本 {version}</p></div>}
      </section>
      {home && <footer><button className="btn btn--primary" onClick={close}>完成</button></footer>}
    </div>
  </MenuDialog>;
}
