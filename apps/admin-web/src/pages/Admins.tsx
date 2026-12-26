import { useState } from 'react';
import { api, ApiError, type AdminRole, type AdminUser } from '../api';
import { useAuth } from '../auth';
import { formatDateTime, ROLE_LABELS, statusTone } from '../format';
import { useAsync } from '../hooks';
import {
  Badge,
  Button,
  DataTable,
  ErrorState,
  Field,
  Loading,
  PageHeader,
  Panel,
  SectionNote,
  Select,
  TextInput,
} from '../components/ui';

const ROLES: Array<{ value: AdminRole; label: string }> = [
  { value: 'super_admin', label: '超级管理员' },
  { value: 'operator', label: '运营' },
  { value: 'viewer', label: '只读' },
];

export function AdminsPage() {
  const { admin, has } = useAuth();
  const state = useAsync(() => api.admins(), []);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [roleDraft, setRoleDraft] = useState<Record<string, AdminRole>>({});
  const [form, setForm] = useState({ username: '', password: '', displayName: '', role: 'viewer' as AdminRole });
  const [creating, setCreating] = useState(false);

  const canManage = has('admins.manage');

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    setError('');
    setMessage('');
    try {
      await work();
      state.reload();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '操作失败');
    } finally {
      setBusy('');
    }
  };

  const create = () =>
    run('create', async () => {
      await api.createAdmin({
        username: form.username.trim(),
        password: form.password,
        displayName: form.displayName.trim() || form.username.trim(),
        role: form.role,
      });
      setMessage('管理员已创建');
      setCreating(false);
      setForm({ username: '', password: '', displayName: '', role: 'viewer' });
    });

  const updateRole = (target: AdminUser) => {
    const role = roleDraft[target.adminId] ?? target.role;
    if (role === target.role || !window.confirm(
      '确认将 ' + target.username + ' 从「' + ROLE_LABELS[target.role] + '」改为「' + ROLE_LABELS[role] + '」？'
    )) return;
    void run(`role-${target.adminId}`, async () => {
      await api.updateAdmin(target.adminId, { role });
      setMessage(`已更新 ${target.username} 的角色`);
    });
  };

  const toggleStatus = (target: AdminUser) => {
    const status = target.status === 'active' ? 'disabled' : 'active';
    const action = status === 'disabled' ? '停用' : '启用';
    if (!window.confirm('确认' + action + '管理员 ' + target.username + '？')) return;
    void run(`status-${target.adminId}`, async () => {
      await api.updateAdmin(target.adminId, { status });
      setMessage(`已${status === 'active' ? '启用' : '停用'} ${target.username}`);
    });
  };

  return (
    <>
      <PageHeader
        title="管理员"
        description="管理员身份与游客身份完全分离；不允许停用或降级最后一个有效超级管理员。"
        actions={
          canManage ? (
            <Button variant="primary" onClick={() => setCreating(value => !value)}>
              {creating ? '取消新建' : '新建管理员'}
            </Button>
          ) : (
            <span className="muted">当前角色无管理权限</span>
          )
        }
      />
      {message ? <p className="inline-note" role="status">{message}</p> : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      {canManage && creating ? (
        <Panel title="新建管理员">
          <div className="form-grid">
            <Field label="账号">
              <TextInput value={form.username} onChange={event => setForm({ ...form, username: event.target.value })} placeholder="3-64 位字母数字" />
            </Field>
            <Field label="显示名称">
              <TextInput value={form.displayName} onChange={event => setForm({ ...form, displayName: event.target.value })} placeholder="可选" />
            </Field>
            <Field label="初始密码" hint="至少 12 位，包含大小写字母、数字与符号，且不能包含账号名">
              <TextInput type="password" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} />
            </Field>
            <Field label="角色">
              <Select
                ariaLabel="新管理员角色"
                value={form.role}
                onChange={value => setForm({ ...form, role: value as AdminRole })}
                options={ROLES}
              />
            </Field>
          </div>
          <div className="form-actions">
            <Button variant="primary" disabled={Boolean(busy)} loading={busy === 'create'} onClick={() => void create()}>
              创建
            </Button>
          </div>
          <SectionNote>创建与角色变更都会写入审计日志；密码只保存哈希，创建后无法查看。</SectionNote>
        </Panel>
      ) : null}

      <Panel>
        {state.loading ? (
          <Loading label="加载管理员列表" />
        ) : state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} />
        ) : (
          <DataTable
            rows={state.data?.items ?? []}
            rowKey={row => row.adminId}
            empty="暂无管理员"
            columns={[
              { key: 'username', title: '账号', render: row => row.username },
              { key: 'display', title: '显示名称', render: row => row.displayName },
              {
                key: 'role',
                title: '角色',
                render: row =>
                  canManage && row.adminId !== admin?.adminId ? (
                    <Select
                      ariaLabel={`角色-${row.username}`}
                      value={roleDraft[row.adminId] ?? row.role}
                      onChange={value =>
                        setRoleDraft(current => ({ ...current, [row.adminId]: value as AdminRole }))
                      }
                      options={ROLES}
                    />
                  ) : (
                    <Badge tone="brand">{ROLE_LABELS[row.role] ?? row.role}</Badge>
                  ),
              },
              {
                key: 'status',
                title: '状态',
                render: row => (
                  <Badge tone={row.status === 'active' ? 'ok' : 'danger'}>
                    {row.status === 'active' ? '启用' : '停用'}
                  </Badge>
                ),
              },
              { key: 'lastLogin', title: '最近登录', render: row => formatDateTime(row.lastLoginAt) },
              {
                key: 'locked',
                title: '安全状态',
                render: row =>
                  row.lockedUntil && row.lockedUntil > Date.now()
                    ? `锁定至 ${formatDateTime(row.lockedUntil)}`
                    : `失败 ${row.failedLoginAttempts} 次`,
              },
              {
                key: 'actions',
                title: '操作',
                render: row =>
                  canManage ? (
                    row.adminId === admin?.adminId ? (
                      <span className="muted">当前登录账号</span>
                    ) : (
                      <div className="row-actions">
                        <Button
                          disabled={Boolean(busy) || (roleDraft[row.adminId] ?? row.role) === row.role}
                          loading={busy === `role-${row.adminId}`}
                          onClick={() => updateRole(row)}
                        >
                          保存角色
                        </Button>
                        <Button
                          variant={row.status === 'active' ? 'danger' : 'secondary'}
                          disabled={Boolean(busy)}
                          loading={busy === `status-${row.adminId}`}
                          onClick={() => toggleStatus(row)}
                        >
                          {row.status === 'active' ? '停用' : '启用'}
                        </Button>
                      </div>
                    )
                  ) : (
                    <span className="muted">只读</span>
                  ),
              },
            ]}
          />
        )}
      </Panel>
      <SectionNote>账号状态与角色变更会立即撤销该管理员的现有会话。</SectionNote>
    </>
  );
}
