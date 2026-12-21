import { api } from '../api';
import { ROLE_LABELS } from '../format';
import { useAsync } from '../hooks';
import { Badge, ErrorState, Loading, PageHeader, Panel, SectionNote } from '../components/ui';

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
                <li key={permission}><code>{permission}</code></li>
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
