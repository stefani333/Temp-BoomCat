import { Fragment, useState } from 'react';
import { Search } from './Trace';
import { studio } from '../studio';
import { Brand, NavIcon } from '../studio/Brand';
import type { ReactNode } from 'react';
import { useAuth } from '../auth';
import { isActive, navigate } from '../router';
import { ROLE_LABELS } from '../format';
import { Button } from './ui';

const NAV_ITEMS: Array<{ path: string; label: string; permission: string }> = [
  { path: '/dashboard', label: '概览', permission: 'dashboard.read' },
  { path: '/players', label: '玩家管理', permission: 'players.read' },
  { path: '/rooms', label: '房间管理', permission: 'rooms.read' },
  { path: '/games', label: '对局管理', permission: 'games.read' },
  { path: '/statistics', label: '数据统计', permission: 'statistics.read' },
  { path: '/audit-logs', label: '审计日志', permission: 'audit.read' },
  { path: '/system', label: '系统状态', permission: 'system.read' },
  { path: '/admins', label: '管理员', permission: 'admins.read' },
  { path: '/roles', label: '角色权限', permission: 'roles.read' },
];

function BrandMark() {
  return (
    <svg width={28} height={28} viewBox="0 0 64 64" role="img" aria-label="BOMB CAT">
      <rect x="3" y="3" width="58" height="58" rx="14" fill="#c98a4b" stroke="#2a2018" strokeWidth="3" />
      <path d="M15 27 L13 10 L30 18 Z M49 27 L51 10 L34 18 Z" fill="#fffaf0" stroke="#2a2018" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="32" cy="36" r="17" fill="#fffaf0" stroke="#2a2018" strokeWidth="3" />
      <circle cx="25" cy="33" r="2.6" fill="#2a2018" />
      <circle cx="39" cy="33" r="2.6" fill="#2a2018" />
      <path d="M28 42 Q32 46 36 42" fill="none" stroke="#2a2018" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M46 14 Q56 10 54 20" fill="none" stroke="#e2551b" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

export function Layout({ path, children }: { path: string; children: ReactNode }) {
  const { admin, logout, has } = useAuth();
  const [compact, setCompact] = useState(false);
  const group = (path: string) => {
    if (['/admins', '/roles'].includes(path)) return '账号与权限';
    if (['/audit-logs', '/system'].includes(path)) return '安全与系统';
    if (path === '/statistics') return '数据分析';
    return '日常运营';
  };
  const visible = NAV_ITEMS.filter(item => has(item.permission));
  return (
    <div className={compact ? 'shell compact' : 'shell'}>
      <aside className="sidebar">
        <div className="sidebar__brand">
          {studio ? <Brand /> : <BrandMark />}
          <div>
            <strong>BOMB CAT</strong>
            <span>管理后台</span>
          </div>
        </div>
        <nav aria-label="后台导航">
          {visible.map((item, index) => (
            <Fragment key={item.path}>
            {studio && (!index || group(visible[index - 1]!.path) !== group(item.path)) &&
              <span className="nav-group">{group(item.path)}</span>}
            <button
              title={item.label} aria-label={item.label}
              type="button"
              className={`nav-item${isActive(path, item.path) ? ' is-active' : ''}`}
              aria-current={isActive(path, item.path) ? 'page' : undefined}
              onClick={() => navigate(item.path)}
            >
              {studio && <NavIcon path={item.path} />}<span>{item.label}</span>
            </button>
            </Fragment>
          ))}
        </nav>
        <div className="sidebar__foot">
          {studio && <button className="nav-toggle" type="button" aria-expanded={!compact}
            onClick={() => setCompact(!compact)}>{compact ? '展开' : '收起导航'}</button>}
          <span>时间按 {admin?.timeZone ?? 'Asia/Shanghai'} 显示</span>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <span className="topbar__title">{studio ? <>炸弹猫咪　/　<b>{path === '/dashboard' ? '运营概览' : visible.find(item => isActive(path, item.path))?.label ?? '管理后台'}</b></> : '炸弹猫咪后台管理系统'}</span>
          {studio && <Search />}
          <div className="topbar__account">
            {studio && <span className="avatar" aria-hidden="true">{(admin?.displayName || admin?.username)?.slice(0,1).toUpperCase()}</span>}
            <span>
              {admin?.displayName ?? admin?.username}
              <em>{admin ? ROLE_LABELS[admin.role] ?? admin.role : ''}</em>
            </span>
            <Button
              variant="ghost"
              onClick={() => {
                void logout().then(() => navigate('/login', { replace: true })).catch(() => {
                  window.alert('未能确认服务端会话已退出，请检查网络并重试。');
                });
              }}
            >
              退出登录
            </Button>
          </div>
        </header>
        <main className="content" id="main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
