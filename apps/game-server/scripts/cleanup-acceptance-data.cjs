#!/usr/bin/env node
/**
 * 清理本地验收产生的游戏业务数据。
 *
 * 删除范围：game_actions -> game_participants -> games -> rooms -> guest_sessions -> guests。
 * 默认不触碰 admin_users、admin_sessions、admin_audit_logs：管理员账号与审计留痕必须保留。
 * 确需连同审计留痕一起清空时，显式设置 BOMBCAT_CLEANUP_AUDIT=1（默认关闭）。
 *
 * 安全约束：
 * - 必须显式设置 BOMBCAT_CLEANUP_CONFIRM=1；
 * - NODE_ENV=production 时拒绝执行；
 * - 整个删除在单个事务内完成，可重复执行（没有数据时不做任何改动）。
 *
 * 用法（apps/game-server 目录下）：
 *   NODE_ENV=development BOMBCAT_CLEANUP_CONFIRM=1 node scripts/cleanup-acceptance-data.cjs
 *   NODE_ENV=development BOMBCAT_CLEANUP_CONFIRM=1 BOMBCAT_CLEANUP_AUDIT=1 \
 *     node scripts/cleanup-acceptance-data.cjs
 * 连接参数与 game-server 一致：BOMBCAT_DB_HOST / PORT / USER / PASSWORD / NAME，
 * development、test 下会自动读取 apps/game-server/.env.local。
 */
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Client } = require('pg');

const TABLES = [
  'game_actions',
  'game_participants',
  'games',
  'rooms',
  'guest_sessions',
  'guests',
];

/** 仅在显式开启时才加入删除范围，且永远排在业务数据之后。 */
const AUDIT_TABLE = 'admin_audit_logs';

function loadLocalEnv() {
  const env = process.env.NODE_ENV;
  if (env !== 'development' && env !== 'test') return;
  const file = join(__dirname, '..', '.env.local');
  if (!existsSync(file)) return;
  for (const rawLine of readFileSync(file, 'utf8').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}

function fail(message) {
  process.stderr.write(message + '\n');
  process.exit(1);
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    fail('拒绝在生产环境清理验收数据：请显式改为 development 或 test。');
  }
  if (process.env.BOMBCAT_CLEANUP_CONFIRM !== '1') {
    fail('清理会删除全部游客、房间与对局数据，需设置 BOMBCAT_CLEANUP_CONFIRM=1 确认执行。');
  }
  loadLocalEnv();

  const withAudit = process.env.BOMBCAT_CLEANUP_AUDIT === '1';
  const tables = withAudit ? [...TABLES, AUDIT_TABLE] : TABLES;

  const client = new Client({
    host: process.env.BOMBCAT_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.BOMBCAT_DB_PORT ?? 5432),
    user: process.env.BOMBCAT_DB_USER ?? 'bombcat',
    password: process.env.BOMBCAT_DB_PASSWORD ?? '',
    database: process.env.BOMBCAT_DB_NAME ?? 'bombcat',
  });

  await client.connect();
  const removed = {};
  try {
    await client.query('BEGIN');
    for (const table of tables) {
      const result = await client.query(`DELETE FROM ${table}`);
      removed[table] = result.rowCount ?? 0;
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }

  process.stdout.write(
    JSON.stringify({
      event: 'acceptance_data_cleaned',
      removed,
      preserved: withAudit ? 'admin_users, admin_sessions' : 'admin_users, admin_sessions, admin_audit_logs',
    }) + '\n'
  );
}

main().catch(error => fail(error instanceof Error ? error.message : String(error)));
