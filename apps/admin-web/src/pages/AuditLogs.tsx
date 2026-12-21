import { useState } from 'react';
import { api, downloadAuditCsv, type AuditLog } from '../api';
import { useAuth } from '../auth';
import { formatDateTime, RESULT_LABELS, statusTone } from '../format';
import { useAsync } from '../hooks';
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  ErrorState,
  Field,
  FilterBar,
  Loading,
  PageHeader,
  Pagination,
  Panel,
  SectionNote,
  Select,
  TextInput,
} from '../components/ui';

function toMs(value: string, endOfDay = false): number | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T${endOfDay ? '23:59:59' : '00:00:00'}`);
  return Number.isNaN(date.getTime()) ? undefined : date.getTime();
}

export function AuditLogsPage() {
  const { has } = useAuth();
  const [eventType, setEventType] = useState('');
  const [result, setResult] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [applied, setApplied] = useState({ eventType: '', result: '', from: '', to: '' });
  const [selected, setSelected] = useState<AuditLog | null>(null);
  const [detailError, setDetailError] = useState('');
  const [exportMessage, setExportMessage] = useState('');
  const [exporting, setExporting] = useState(false);

  const state = useAsync(
    () =>
      api.auditLogs({
        eventType: applied.eventType || undefined,
        result: applied.result || undefined,
        from: toMs(applied.from),
        to: toMs(applied.to, true),
        page,
        pageSize: 20,
      }),
    [applied, page]
  );

  const openDetail = async (id: string) => {
    setDetailError('');
    try {
      setSelected(await api.auditLog(id));
    } catch (cause) {
      setSelected(null);
      setDetailError(cause instanceof Error ? cause.message : '加载审计详情失败');
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    setExportMessage('');
    try {
      await downloadAuditCsv({
        eventType: applied.eventType || undefined,
        result: applied.result || undefined,
        from: applied.from ? new Date(`${applied.from}T00:00:00`).toISOString() : undefined,
        to: applied.to ? new Date(`${applied.to}T23:59:59`).toISOString() : undefined,
      });
      setExportMessage('审计日志已导出，导出行为已写入审计记录。');
    } catch (cause) {
      setExportMessage(cause instanceof Error ? cause.message : '导出失败');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="审计日志"
        description="保留 90 天；仅记录安全事件与敏感查询，不记录密码、令牌或 Cookie。"
        actions={
          has('audit.export') ? (
            <Button variant="primary" loading={exporting} onClick={() => void exportCsv()}>
              导出当前筛选
            </Button>
          ) : (
            <span className="muted">当前角色无导出权限</span>
          )
        }
      />
      {exportMessage ? <p className="inline-note" role="status">{exportMessage}</p> : null}
      <Panel>
        <FilterBar
          actions={
            <>
              <Button variant="primary" onClick={() => { setPage(1); setApplied({ eventType: eventType.trim(), result, from, to }); }}>
                查询
              </Button>
              <Button onClick={() => { setEventType(''); setResult(''); setFrom(''); setTo(''); setPage(1); setApplied({ eventType: '', result: '', from: '', to: '' }); }}>
                重置
              </Button>
            </>
          }
        >
          <Field label="事件类型">
            <TextInput value={eventType} onChange={event => setEventType(event.target.value)} placeholder="例如 auth.login.success" />
          </Field>
          <Field label="结果">
            <Select
              ariaLabel="审计结果"
              value={result}
              onChange={setResult}
              options={[
                { value: '', label: '全部结果' },
                { value: 'success', label: '成功' },
                { value: 'failure', label: '失败' },
                { value: 'denied', label: '拒绝' },
              ]}
            />
          </Field>
          <Field label="起">
            <TextInput type="date" value={from} onChange={event => setFrom(event.target.value)} />
          </Field>
          <Field label="止">
            <TextInput type="date" value={to} onChange={event => setTo(event.target.value)} />
          </Field>
        </FilterBar>

        {state.loading ? (
          <Loading label="加载审计日志" />
        ) : state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} />
        ) : (
          <>
            <DataTable
              rows={state.data?.items ?? []}
              rowKey={row => row.id}
              onRowClick={row => void openDetail(row.id)}
              empty="当前筛选条件下没有审计记录"
              columns={[
                { key: 'id', title: '日志 ID', render: row => row.id },
                { key: 'time', title: '时间', render: row => formatDateTime(row.createdAt) },
                { key: 'actor', title: '操作者', render: row => row.actorUsername ?? '系统' },
                { key: 'event', title: '事件类型', render: row => <code>{row.eventType}</code> },
                { key: 'target', title: '目标', render: row => (row.targetType ? `${row.targetType}${row.targetId ? ` / ${row.targetId.slice(0, 8)}…` : ''}` : '—') },
                {
                  key: 'result',
                  title: '结果',
                  render: row => <Badge tone={statusTone(row.result)}>{RESULT_LABELS[row.result] ?? row.result}</Badge>,
                },
                { key: 'request', title: '请求追踪 ID', render: row => row.requestId ?? '—' },
              ]}
            />
            <Pagination
              page={state.data?.page ?? 1}
              pageSize={state.data?.pageSize ?? 20}
              total={state.data?.total ?? 0}
              onChange={setPage}
            />
          </>
        )}
      </Panel>

      <Drawer title="审计详情" open={Boolean(selected) || Boolean(detailError)} onClose={() => { setSelected(null); setDetailError(''); }}>
        {detailError ? <ErrorState message={detailError} /> : null}
        {selected ? (
          <>
            <ul className="kv-list">
              <li><span>日志 ID</span><strong>{selected.id}</strong></li>
              <li><span>时间</span><strong>{formatDateTime(selected.createdAt)}</strong></li>
              <li><span>操作者</span><strong>{selected.actorUsername ?? '系统'}</strong></li>
              <li><span>事件类型</span><strong><code>{selected.eventType}</code></strong></li>
              <li><span>目标</span><strong>{selected.targetType ?? '—'}{selected.targetId ? ` / ${selected.targetId}` : ''}</strong></li>
              <li><span>结果</span><strong>{RESULT_LABELS[selected.result] ?? selected.result}</strong></li>
              <li><span>来源 IP</span><strong>{selected.ip ?? '—'}</strong></li>
              <li><span>请求追踪 ID</span><strong>{selected.requestId ?? '—'}</strong></li>
            </ul>
            <h3>附加信息</h3>
            <pre className="json-block">{JSON.stringify(selected.detail ?? {}, null, 2)}</pre>
            <SectionNote>审计详情不包含密码、令牌、Cookie 或完整认证凭据。</SectionNote>
          </>
        ) : null}
      </Drawer>
    </>
  );
}
