import { api } from '../api';
import { ROLE_LABELS } from '../format';
import { useAsync } from '../hooks';
import { Badge, ErrorState, Loading, PageHeader, Panel, SectionNote } from '../components/ui';

const permissions: Record<string, string> = {
  'dashboard.read': '查看概览', 'players.read': '查询玩家', 'rooms.read': '查询房间',
  'games.read': '查询对局', 'statistics.read': '查看统计', 'audit.read': '查阅审计日志',
  'audit.export': '导出审计日志', 'system.read': '查看系统状态', 'admins.read': '查看管理员',
  'admins.manage': '管理账号与角色', 'roles.read': '查看角色权限', 'roles.manage': '管理角色（预留）',
};

export function RolesPage() {
  const state = useAsync(() => api.roles(), []);
  if (state.loading) return <Loading label="加载角色权限" />;
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />;
  const roles = state.data?.items ?? [];

  return (
    <>
      <PageHeader
        title="角色权限"
        description="首期角色矩阵固定，权限由服务端校验；不提供在线修改权限点，避免误操作导致管理权丢失。"
      />
      <div className="grid-3">
        {roles.map(role => (
          <Panel key={role.role} title={ROLE_LABELS[role.role] ?? role.label} extra={<Badge tone="brand">{role.role}</Badge>}>
            <p className="muted">{role.editable ? '可编辑' : '固定权限矩阵'}</p>
            <ul className="chip-list">
              {role.permissions.map(permission => (
                <li key={permission} title={permission}>{permissions[permission] ?? permission}</li>
              ))}
            </ul>
          </Panel>
        ))}
      </div>
      <SectionNote>
        权限点说明：业务查询权限（players.read、rooms.read、games.read、statistics.read）与审计导出权限（audit.export）分离；
        管理员与角色管理仅超级管理员可用。
      </SectionNote>
    </>
  );
}
