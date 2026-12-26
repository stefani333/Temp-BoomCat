/** 按指定时区枚举日期，避免 UTC 与本地日期错位。 */
export function enumerateDays(from: number, to: number, timeZone: string, maxDays = 400): string[] {
  const start = Date.parse(formatDay(from, timeZone));
  const end = Date.parse(formatDay(to, timeZone));
  const result: string[] = [];
  for (let day = start; day <= end && result.length < maxDays; day += 86400000) {
    result.push(new Date(day).toISOString().slice(0, 10));
  }
  return result;
}

/** 通过日期边界定位当地午夜，兼容夏令时切换。 */
export function dayStart(date: string, zone: string, shift = 0) {
  const day = Date.parse(date) + shift * 86400000;
  const target = new Date(day).toISOString().slice(0, 10);
  let low = day - 86400000;
  let high = day + 86400000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (formatDay(mid, zone) < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** 按指定时区把毫秒时间戳格式化为 YYYY-MM-DD。 */
export function formatDay(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(at));
}

/** 校验时区字符串，非法时退回 Asia/Shanghai。 */
export function resolveTimeZone(raw: string | undefined): string {
  const candidate = (raw ?? 'Asia/Shanghai').trim();
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    return candidate;
  } catch {
    return 'Asia/Shanghai';
  }
}
