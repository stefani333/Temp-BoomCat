import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { createDataSourceOptions } from '../db/data-source-options';
import { hashPassword, validatePasswordPolicy } from './password';
import { TypeOrmAdminStore } from './store-typeorm';
import type { AdminUserRecord } from './store';

/**
 * 一次性管理员初始化 CLI。
 *
 * 用法（在 apps/game-server 下，需先完成构建与迁移）：
 *   BOMBCAT_ADMIN_INIT_CONFIRM=1 \
 *   BOMBCAT_ADMIN_USERNAME=ops \
 *   BOMBCAT_ADMIN_PASSWORD='<强密码>' \
 *   BOMBCAT_ADMIN_ROLE=super_admin \
 *   node dist/admin/cli.js
 *
 * 约束：
 * - 不提供 HTTP 注册接口。
 * - 不写入默认密码；密码只从环境变量读取，且不会输出到日志。
 * - 只允许创建第一个管理员；已存在管理员时拒绝执行，后续账号由后台管理员创建。
 */
async function main(): Promise<void> {
  const confirm = process.env.BOMBCAT_ADMIN_INIT_CONFIRM;
  const username = (process.env.BOMBCAT_ADMIN_USERNAME ?? '').trim();
  const password = process.env.BOMBCAT_ADMIN_PASSWORD ?? '';
  const role = process.env.BOMBCAT_ADMIN_ROLE ?? 'super_admin';
  if (confirm !== '1') {
    throw new Error('必须设置 BOMBCAT_ADMIN_INIT_CONFIRM=1 才能执行初始化');
  }
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(username)) {
    throw new Error('BOMBCAT_ADMIN_USERNAME 必须为 3 至 64 位字母、数字、点、下划线或短横线');
  }
  if (role !== 'super_admin' && role !== 'operator' && role !== 'viewer') {
    throw new Error('BOMBCAT_ADMIN_ROLE 只能是 super_admin、operator 或 viewer');
  }
  const policy = validatePasswordPolicy(password, username);
  if (!policy.ok) {
    throw new Error(`密码不符合策略：${policy.errors.join('；')}`);
  }

  const dataSource = new DataSource(createDataSourceOptions());
  await dataSource.initialize();
  try {
    const store = new TypeOrmAdminStore(dataSource);
    const existing = await store.listAdmins();
    if (existing.length > 0) {
      throw new Error('已存在管理员账号，CLI 只允许初始化第一个管理员');
    }
    const now = Date.now();
    const record: AdminUserRecord = {
      id: randomUUID(),
      username,
      passwordHash: await hashPassword(password),
      displayName: username,
      role,
      status: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      passwordChangedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    await store.createAdmin(record);
    process.stdout.write(`管理员已创建：${username}（${role}）\n`);
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(`管理员初始化失败：${error instanceof Error ? error.message : '未知错误'}\n`);
    process.exitCode = 1;
  });
}
