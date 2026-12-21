/**
 * 后台角色与权限点定义。
 *
 * 约束：
 * - 角色固定为三种，权限矩阵由代码维护，首期不提供在线修改角色权限的写接口。
 * - 权限校验必须在服务端执行，前端隐藏按钮只影响展示。
 * - 业务数据只读权限与审计导出权限必须分离。
 */
export const ADMIN_PERMISSIONS = [
  'dashboard.read',
  'players.read',
  'rooms.read',
  'games.read',
  'statistics.read',
  'audit.read',
  'audit.export',
  'system.read',
  'admins.read',
  'admins.manage',
  'roles.read',
  'roles.manage',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export const ADMIN_ROLES = ['super_admin', 'operator', 'viewer'] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: '超级管理员',
  operator: '运营',
  viewer: '只读',
};

const VIEWER_PERMISSIONS: readonly AdminPermission[] = [
  'dashboard.read',
  'players.read',
  'rooms.read',
  'games.read',
  'statistics.read',
];

const OPERATOR_PERMISSIONS: readonly AdminPermission[] = [
  ...VIEWER_PERMISSIONS,
  'audit.read',
  'system.read',
];

export const ROLE_PERMISSIONS: Record<AdminRole, readonly AdminPermission[]> = {
  super_admin: ADMIN_PERMISSIONS,
  operator: OPERATOR_PERMISSIONS,
  viewer: VIEWER_PERMISSIONS,
};

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && (ADMIN_ROLES as readonly string[]).includes(value);
}

export function isAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === 'string' && (ADMIN_PERMISSIONS as readonly string[]).includes(value);
}

export function permissionsForRole(role: AdminRole): AdminPermission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function roleHasPermission(role: AdminRole, permission: AdminPermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export interface RoleDefinitionView {
  role: AdminRole;
  label: string;
  permissions: AdminPermission[];
  editable: boolean;
}

export function roleDefinitions(): RoleDefinitionView[] {
  return ADMIN_ROLES.map(role => ({
    role,
    label: ADMIN_ROLE_LABELS[role],
    permissions: permissionsForRole(role),
    // 首期角色矩阵固定，避免误操作导致超级管理员失去全部权限。
    editable: false,
  }));
}
