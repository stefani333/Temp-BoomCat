import { api } from '../api';
import { formatDateTime } from '../format';
import { useAsync } from '../hooks';
import { Badge, Button, ErrorState, Loading, PageHeader, Panel, SectionNote } from '../components/ui';

export function SystemPage() {
  const state = useAsync(() => api.system(), []);
  if (state.loading) return <Loading label="加载系统状态" />;
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />;
  if (!state.data) return null;
  const system = state.data;
  const uptimeHours = Math.floor(system.uptimeSeconds / 3600);

  return (
    <>
      <PageHeader
        title="系统状态"
        description="仅展示运行状态与依赖健康度，不展示环境变量、连接串或任何密钥。"
        actions={<Button onClick={state.reload}>刷新</Button>}
      />
      <div className="stat-grid">
        <div className="stat-card stat-card--static">
          <span className="stat-card__label">服务健康</span>
          <strong>{system.health.status}</strong>
          <span className="stat-card__hint">/healthz</span>
        </div>
        <div className="stat-card stat-card--static">
          <span className="stat-card__label">服务就绪</span>
          <strong>{system.ready ? '就绪' : '未就绪'}</strong>
          <span className="stat-card__hint">/readyz</span>
        </div>
        <div className="stat-card stat-card--static">
          <span className="stat-card__label">数据库</span>
          <strong>{system.storageMode === 'memory' ? '内存模式，未使用数据库' : system.database}</strong>
          <span className="stat-card__hint">存储模式：{system.storageMode}</span>
        </div>
        <div className="stat-card stat-card--static">
          <span className="stat-card__label">迁移状态</span>
          <strong>{system.migrations}</strong>
          <span className="stat-card__hint">待执行 {system.migrationPending.length} 项</span>
        </div>
      </div>

      <div className="grid-2">
        <Panel title="服务信息">
          <ul className="kv-list">
            <li><span>服务版本</span><strong>{system.version}</strong></li>
            <li><span>连续运行</span><strong>{uptimeHours} 小时</strong></li>
            <li><span>统计时区</span><strong>{system.timeZone}</strong></li>
            <li><span>审计保留</span><strong>{system.auditRetentionDays} 天</strong></li>
          </ul>
        </Panel>
        <Panel title="启动恢复">
          <ul className="kv-list">
            <li><span>恢复房间</span><strong>{system.recovery.recoveredRooms}</strong></li>
            <li><span>恢复对局</span><strong>{system.recovery.recoveredGames}</strong></li>
            <li><span>隔离房间</span><strong>{system.recovery.isolatedRooms}</strong></li>
          </ul>
          <SectionNote>隔离房间表示快照校验失败，已记录安全错误码，需要开发排查。</SectionNote>
        </Panel>
      </div>

      {system.migrationPending.length > 0 || system.migrationUnexpected.length > 0 ? (
        <Panel title="迁移异常">
          {system.migrationPending.length > 0 ? (
            <p>待执行迁移：{system.migrationPending.join('、')}</p>
          ) : null}
          {system.migrationUnexpected.length > 0 ? (
            <p>数据库中未加载的迁移：{system.migrationUnexpected.join('、')}</p>
          ) : null}
        </Panel>
      ) : null}

      <p className="muted"><Badge tone="ok">说明</Badge> 本页不提供重启、清理或配置修改能力。</p>
    </>
  );
}
