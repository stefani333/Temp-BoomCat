import { useEffect, type ComponentType } from 'react';
import { useAuth } from './auth';
import { usePath, navigate } from './router';
import { Layout } from './components/Layout';
import { ForbiddenState, Loading } from './components/ui';
import { LoginPage } from './pages/Login';
import { DashboardPage } from './pages/Dashboard';
import { PlayersPage } from './pages/Players';
import { RoomsPage } from './pages/Rooms';
import { GamesPage } from './pages/Games';
import { StatisticsPage } from './pages/Statistics';
import { AuditLogsPage } from './pages/AuditLogs';
import { SystemPage } from './pages/System';
import { AdminsPage } from './pages/Admins';
import { RolesPage } from './pages/Roles';

interface RouteDefinition {
  element: ComponentType;
  permission: string;
}

const ROUTES: Record<string, RouteDefinition> = {
  '/dashboard': { element: DashboardPage, permission: 'dashboard.read' },
  '/players': { element: PlayersPage, permission: 'players.read' },
  '/rooms': { element: RoomsPage, permission: 'rooms.read' },
  '/games': { element: GamesPage, permission: 'games.read' },
  '/statistics': { element: StatisticsPage, permission: 'statistics.read' },
  '/audit-logs': { element: AuditLogsPage, permission: 'audit.read' },
  '/system': { element: SystemPage, permission: 'system.read' },
  '/admins': { element: AdminsPage, permission: 'admins.read' },
  '/roles': { element: RolesPage, permission: 'roles.read' },
};

export function App() {
  const path = usePath();
  const { status, has } = useAuth();

  useEffect(() => {
    if (status === 'anonymous' && path !== '/login') {
      navigate('/login', { replace: true });
    }
    if (status === 'authenticated' && path === '/login') {
      navigate('/dashboard', { replace: true });
    }
    if (status === 'authenticated' && path === '/') {
      navigate('/dashboard', { replace: true });
    }
  }, [status, path]);

  if (status === 'loading') {
    return (
      <div className="boot">
        <Loading label="正在校验管理员会话" />
      </div>
    );
  }

  if (status === 'anonymous' || path === '/login') {
    return <LoginPage />;
  }

  const route = ROUTES[path];
  const RouteComponent = route?.element;
  const content = !route || !RouteComponent ? (
    <div className="state state--empty">
      <strong>页面不存在</strong>
      <p>请从左侧导航进入后台功能页面。</p>
    </div>
  ) : !has(route.permission) ? (
    <ForbiddenState />
  ) : (
    <RouteComponent key={window.location.search} />
  );

  return (
    <Layout path={path}>
      {content}
    </Layout>
  );
}
