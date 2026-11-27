import { describe, expect, it } from 'vitest';
import { evaluateMigrationState } from '../src/service/migration-state';

describe('evaluateMigrationState 三方比对', () => {
  it('三方一致时判定就绪', () => {
    const result = evaluateMigrationState({
      expected: ['A1700000000000', 'B1700000001000'],
      loaded: ['A1700000000000', 'B1700000001000'],
      executed: ['A1700000000000', 'B1700000001000'],
    });
    expect(result.ok).toBe(true);
    expect(result.details.pending).toEqual([]);
    expect(result.details.unexpectedInDatabase).toEqual([]);
    expect(result.details.unlisted).toEqual([]);
  });

  it('登记项未执行时判定为待执行', () => {
    const result = evaluateMigrationState({
      expected: ['A1700000000000', 'B1700000001000'],
      loaded: ['A1700000000000', 'B1700000001000'],
      executed: ['A1700000000000'],
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('不应判定为就绪');
    }
    expect(result.reason).toBe('migrations_pending');
    expect(result.details.pending).toEqual(['B1700000001000']);
    expect(result.details.unexpectedInDatabase).toEqual([]);
  });

  it('数据库存在代码加载不到的迁移时判定为迁移不一致', () => {
    const result = evaluateMigrationState({
      expected: ['A1700000000000'],
      loaded: ['A1700000000000'],
      executed: ['A1700000000000', 'Ghost1795700002000'],
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('不应判定为就绪');
    }
    expect(result.reason).toBe('migrations_unexpected');
    expect(result.details.unexpectedInDatabase).toEqual(['Ghost1795700002000']);
  });

  it('迁移文件已加载但未登记到期望清单时判定为迁移不一致', () => {
    const result = evaluateMigrationState({
      expected: ['A1700000000000'],
      loaded: ['A1700000000000', 'Unlisted1700000009000'],
      executed: ['A1700000000000'],
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('不应判定为就绪');
    }
    expect(result.reason).toBe('migrations_unexpected');
    expect(result.details.unlisted).toEqual(['Unlisted1700000009000']);
  });

  it('待执行与未登记同时存在时优先报告待执行', () => {
    const result = evaluateMigrationState({
      expected: ['A1700000000000', 'B1700000001000'],
      loaded: ['A1700000000000', 'B1700000001000', 'C1700000002000'],
      executed: ['A1700000000000', 'Ghost1700000003000'],
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('不应判定为就绪');
    }
    expect(result.reason).toBe('migrations_pending');
    expect(result.details.pending).toEqual(['B1700000001000']);
    expect(result.details.unlisted).toEqual(['C1700000002000']);
    expect(result.details.unexpectedInDatabase).toEqual(['Ghost1700000003000']);
  });

  it('忽略重复登记的名称', () => {
    const result = evaluateMigrationState({
      expected: ['A1700000000000', 'A1700000000000'],
      loaded: ['A1700000000000'],
      executed: ['A1700000000000'],
    });
    expect(result.ok).toBe(true);
  });
});
