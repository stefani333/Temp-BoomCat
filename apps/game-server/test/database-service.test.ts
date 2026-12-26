import { describe, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';
import { DatabaseService, isConnectionError } from '../src/service/database.service';

interface FakePool {
  isInitialized: boolean;
  initializeCalls: number;
  destroyCalls: number;
  migrations: Array<{ name?: string }>;
  initialize(): Promise<void>;
  destroy(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

function fakePool(behavior: (sql: string, params?: unknown[]) => Promise<unknown>): FakePool {
  return {
    isInitialized: false,
    initializeCalls: 0,
    destroyCalls: 0,
    migrations: [],
    async initialize() {
      this.initializeCalls += 1;
      this.isInitialized = true;
    },
    async destroy() {
      this.destroyCalls += 1;
      this.isInitialized = false;
    },
    query(sql: string, params?: unknown[]) {
      return behavior(sql, params);
    },
  };
}

/** 用可控的假连接池替换真实 DataSource，验证单飞初始化与单飞重置。 */
class TestDatabaseService extends DatabaseService {
  readonly pools: FakePool[] = [];

  constructor(private readonly make: (index: number) => FakePool) {
    super();
  }

  protected createDataSource(): DataSource {
    const pool = this.make(this.pools.length);
    this.pools.push(pool);
    return pool as unknown as DataSource;
  }
}

describe('DatabaseService 连接池生命周期', () => {
  it('并发查询只创建一个连接池', async () => {
    const db = new TestDatabaseService(() => fakePool(async () => [[{ ok: 1 }]]));
    const results = await Promise.all(Array.from({ length: 8 }, () => db.query('SELECT 1')));
    expect(results).toHaveLength(8);
    expect(db.pools).toHaveLength(1);
    expect(db.pools[0]?.initializeCalls).toBe(1);
  });

  it('连接层故障时重建连接池并重试成功', async () => {
    const db = new TestDatabaseService(index =>
      index === 0
        ? fakePool(async () => {
            throw new Error('Driver not Connected');
          })
        : fakePool(async () => [[{ ok: 1 }]])
    );
    await expect(db.query('SELECT 1')).resolves.toEqual([[{ ok: 1 }]]);
    expect(db.pools).toHaveLength(2);
    expect(db.pools[0]?.destroyCalls).toBe(1);
    expect(db.pools[1]?.initializeCalls).toBe(1);
  });

  it('并发连接故障共享同一次销毁，不会反复重建', async () => {
    const db = new TestDatabaseService(index =>
      index === 0
        ? fakePool(async () => {
            throw new Error('Connection terminated unexpectedly');
          })
        : fakePool(async () => [[{ ok: 1 }]])
    );
    const results = await Promise.all(
      Array.from({ length: 10 }, () => db.query('SELECT 1'))
    );
    expect(results).toHaveLength(10);
    expect(db.pools).toHaveLength(2);
    expect(db.pools[0]?.destroyCalls).toBe(1);
  });

  it('写入结果未知时不重放，后续请求使用新池', async () => {
    let calls = 0;
    const db = new TestDatabaseService(() => fakePool(async () => {
      if (++calls === 1) throw new Error('Driver not Connected');
      return [];
    }));
    await expect(db.query('INSERT INTO games DEFAULT VALUES')).rejects.toThrow('Driver not Connected');
    expect(calls).toBe(1);
    await db.query('SELECT 1');
    expect(db.pools).toHaveLength(2);
  });

  it('业务错误不触发连接池重建', async () => {
    const db = new TestDatabaseService(() =>
      fakePool(async () => {
        throw new Error('对局状态版本冲突');
      })
    );
    await expect(db.query('UPDATE games SET state = $1')).rejects.toThrow('对局状态版本冲突');
    expect(db.pools).toHaveLength(1);
    expect(db.pools[0]?.destroyCalls).toBe(0);
  });

  it('并发关闭只销毁一次连接池', async () => {
    const db = new TestDatabaseService(() => fakePool(async () => [[{ ok: 1 }]]));
    await db.query('SELECT 1');
    await Promise.all([db.close(), db.close(), db.close()]);
    expect(db.pools[0]?.destroyCalls).toBe(1);
    expect(db.pools[0]?.isInitialized).toBe(false);
  });
});

describe('isConnectionError', () => {
  it('识别 TypeORM 与 pg 的连接层错误', () => {
    expect(isConnectionError(new Error('Driver not Connected'))).toBe(true);
    expect(isConnectionError(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isConnectionError(Object.assign(new Error('connect failed'), { code: 'ECONNREFUSED' }))).toBe(
      true
    );
    expect(isConnectionError(Object.assign(new Error('server closed'), { code: '57P01' }))).toBe(true);
  });

  it('不把业务错误当作连接层错误', () => {
    expect(isConnectionError(new Error('UNIQUE_VIOLATION'))).toBe(false);
    expect(isConnectionError(Object.assign(new Error('版本冲突'), { code: '23505' }))).toBe(false);
    expect(isConnectionError(null)).toBe(false);
  });
});
