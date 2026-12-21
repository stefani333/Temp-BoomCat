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
  const visible = NAV_ITEMS.filter(item => has(item.permission));
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar__brand">
          <BrandMark />
          <div>
            <strong>BOMB CAT</strong>
            <span>管理后台</span>
          </div>
        </div>
        <nav aria-label="后台导航">
          {visible.map(item => (
            <button
              key={item.path}
              type="button"
              className={`nav-item${isActive(path, item.path) ? ' is-active' : ''}`}
              aria-current={isActive(path, item.path) ? 'page' : undefined}
              onClick={() => navigate(item.path)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar__foot">
          <span>只读优先 · 操作留痕</span>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <span className="topbar__title">炸弹猫咪后台管理系统</span>
          <div className="topbar__account">
            <span>
              {admin?.displayName ?? admin?.username}
              <em>{admin ? ROLE_LABELS[admin.role] ?? admin.role : ''}</em>
            </span>
            <Button
              variant="ghost"
              onClick={() => {
                void logout().then(() => navigate('/login', { replace: true }));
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
