import { useState, useSyncExternalStore } from 'react';
import { Button, Modal, spriteStyle } from '../design/ui';
import { SettingSwitch } from '../design/SettingSwitch';
import { visualSettings } from '../visual/settings';
import { tableThemes } from './canvas/materials';
import { version } from '../../package.json';

export function SettingsCenter({ close, leave }: { close: () => void; leave?: () => void }) {
  const [tab, setTab] = useState(0);
  const settings = useSyncExternalStore(visualSettings.subscribe, visualSettings.get, visualSettings.get);
  const volume = settings.musicVolume ?? 4;
  const theme = tableThemes.find(item => item.id === (settings.theme ?? 0))!;
  return <Modal title="设置中心" onClose={close} dismissOnBackdrop>
    <div className="settings-center">
      <nav className="center-tabs" aria-label="设置分类">
        {['通用与声音', '牌桌与卡牌', '隐私与其他'].map((label, i) => <button key={label} aria-pressed={tab === i} onClick={() => setTab(i)}>{label}</button>)}
        <button className="center-back" onClick={close}>关闭</button>
      </nav>
      <section className="center-content" aria-label={['通用与声音', '牌桌与卡牌', '隐私与其他'][tab]}>
        {tab === 0 && <>
          <div className="sound-row">
            <SettingSwitch label="背景音乐" checked={!!settings.music} disabled={!!settings.muted} onChange={music => visualSettings.update({ music })} />
            <label className="ambience-level"><input type="range" aria-label="音乐音量" min={0} max={10} step={1} value={volume} aria-valuetext={`${volume * 10}%`} disabled={!settings.music || !!settings.muted} onChange={e => visualSettings.update({ musicVolume: e.target.valueAsNumber })} /><output>{volume * 10}%</output></label>
          </div>
          <SettingSwitch label="音效" checked={!settings.effectsMuted} disabled={!!settings.muted} onChange={enabled => visualSettings.update({ effectsMuted: !enabled })} />
          <SettingSwitch label="全部静音" checked={!!settings.muted} onChange={muted => visualSettings.update({ muted })} />
          {settings.muted && <small role="status">已静音，关闭后恢复音乐与音效偏好</small>}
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
        {tab === 2 && <div className="privacy-content"><h4>本地偏好与隐私</h4><p>声音、牌桌与动态效果偏好仅保存在本机，不上报服务端，也不进入玩家资料。</p><p>单机存档可在首页「存档详情」中查看并确认删除。</p><p>版本 {version}</p>{leave && <div className="center-danger"><Button variant="danger" onClick={leave}>退出对局</Button><small>退出前需要再次确认</small></div>}</div>}
      </section>
      <footer><Button variant="primary" onClick={close}>完成</Button></footer>
    </div>
  </Modal>;
}
