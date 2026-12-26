import { param, useSavedFilters } from '../filters';
import { useDetail, CopyId } from '../components/Trace';
import { useState } from 'react';
import { api, downloadAuditCsv } from '../api';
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

export function AuditLogsPage() {
  const { has } = useAuth();
  const [eventType, setEventType] = useState(param('eventType'));
  const [result, setResult] = useState(param('result'));
  const [from, setFrom] = useState(param('from'));
  const [to, setTo] = useState(param('to'));
  const [adminId, setAdminId] = useState(param('adminId'));
  const [snapshot, setSnapshot] = useState<number>();
  const [page, setPage] = useState(() => Math.max(1, Number.parseInt(param('page')) || 1));
  const [applied, setApplied] = useState({ adminId, eventType, result, from, to });
  useSavedFilters(applied, page);
  const { selected, detailLoading, detailError, openDetail, closeDetail } = useDetail(api.auditLog);
  const [exportMessage, setExportMessage] = useState('');
  const [exporting, setExporting] = useState(false);

  const state = useAsync(
    () =>
      api.auditLogs({
        eventType: applied.eventType || undefined,
        result: applied.result || undefined,
        snapshot,
        adminId: applied.adminId || undefined,
        from: applied.from || undefined,
        to: applied.to || undefined,
        page,
        pageSize: 20,
      }),
    [applied, page, snapshot]
  );

  const exportCsv = async () => {
    if (!from || !to || from > to || Date.parse(to) - Date.parse(from) >= 31 * 86400000) {
      setExportMessage('请选择完整的起止日期，最多 31 个自然日。');
      return;
    }
    if (!window.confirm(['确认导出审计日志？', from + ' 至 ' + to, adminId.trim() || '全部管理员',
      eventType.trim() || '全部事件', result || '全部结果', '最多导出前 5000 条，导出操作会被记录。'].join('\n'))) return;
    setExporting(true);
    setExportMessage('');
    try {
      await downloadAuditCsv({
        adminId: adminId.trim() || undefined, eventType: eventType.trim() || undefined,
        result: result || undefined, from, to,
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
        description="保留 90 天。翻页固定查询快照，重新查询获取最新记录。导出按表单条件，须选择日期，最多 31 天、5000 条。"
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
              <Button variant="primary" onClick={() => { setSnapshot(undefined); setExportMessage(''); setPage(1); setApplied({ adminId: adminId.trim(), eventType: eventType.trim(), result, from, to }); }}>
                查询
              </Button>
              <Button onClick={() => { setEventType(''); setResult(''); setFrom(''); setTo(''); setAdminId(''); setSnapshot(undefined); setExportMessage(''); setPage(1); setApplied({ adminId: '', eventType: '', result: '', from: '', to: '' }); }}>
                重置
              </Button>
            </>
          }
        >
          <Field label="管理员 ID">
            <TextInput value={adminId} onChange={e => setAdminId(e.target.value)} placeholder="完整管理员 ID" />
          </Field>
          <Field label="事件类型">
            <input className="input" list="events" value={eventType} onChange={e => setEventType(e.target.value)} placeholder="选择或输入事件" />
            <datalist id="events">
              {Object.entries({'auth.login.success':'登录成功','auth.login.failure':'登录失败','auth.login.locked':'登录锁定','auth.logout':'退出','admin.created':'新建管理员','admin.role.changed':'角色变更','admin.status.changed':'状态变更','access.denied':'访问被拒','data.read.sensitive':'敏感查询','audit.export':'导出日志'}).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            </datalist>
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
              onChange={next => { setSnapshot(state.data?.snapshot); setPage(next); }}
            />
          </>
        )}
      </Panel>

      <Drawer title="审计详情" open={Boolean(selected) || detailLoading || Boolean(detailError)} onClose={closeDetail}>
        {detailLoading && <Loading label="加载审计详情" />}
        {detailError ? <ErrorState message={detailError} /> : null}
        {selected ? (
          <>
            <ul className="kv-list">
              <li><span>日志 ID</span><strong>{selected.id}</strong></li>
              <li><span>时间</span><strong>{formatDateTime(selected.createdAt)}</strong></li>
              <li><span>管理员 ID</span><strong>{selected.adminId ? <CopyId id={selected.adminId} /> : '—'}</strong></li>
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
