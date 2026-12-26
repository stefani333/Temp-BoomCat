let dateFormatter: Intl.DateTimeFormat | undefined;

export function setAdminZone(timeZone = 'Asia/Shanghai') {
  dateFormatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
}

export function formatDateTime(value: number | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  if (dateFormatter) return dateFormatter.format(date);
  const pad = (input: number) => String(input).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return '—';
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} 秒`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds === 0 ? `${minutes} 分钟` : `${minutes} 分 ${seconds} 秒`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
}

export function formatPercent(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(1)}%`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('zh-CN').format(value);
}

export const ROOM_STATUS_LABELS: Record<string, string> = {
  waiting: '等待中',
  playing: '对局中',
  voting: '投票中',
  finished: '已结束',
  dissolved: '已解散',
  closed: '已关闭',
};

export const GAME_STATUS_LABELS: Record<string, string> = {
  playing: '进行中',
  finished: '已结束',
  abandoned: '已中止',
};

export const ROLE_LABELS: Record<string, string> = {
  super_admin: '超级管理员',
  operator: '运营',
  viewer: '只读',
};

export const RESULT_LABELS: Record<string, string> = {
  success: '成功',
  failure: '失败',
  denied: '拒绝',
};

export function statusTone(status: string): 'ok' | 'warn' | 'danger' | 'muted' {
  if (status === 'playing' || status === 'waiting' || status === 'success') return 'ok';
  if (status === 'voting' || status === 'finished') return 'warn';
  if (status === 'dissolved' || status === 'abandoned' || status === 'failure' || status === 'denied') {
    return 'danger';
  }
  return 'muted';
}

export function toDateInput(date: Date): string {
  if (dateFormatter) return dateFormatter.format(date);
  const pad = (input: number) => String(input).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
