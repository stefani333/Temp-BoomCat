/** 按指定时区枚举日期，避免 UTC 与本地日期错位。 */
export function enumerateDays(from: number, to: number, timeZone: string, maxDays = 400): string[] {
  const result: string[] = [];
  const endDay = formatDay(to, timeZone);
  let cursor = from;
  let last: string | null = null;
  for (let index = 0; index < maxDays; index += 1) {
    const day = formatDay(cursor, timeZone);
    if (day !== last) {
      result.push(day);
      last = day;
    }
    if (day >= endDay) break;
    cursor += 24 * 60 * 60 * 1000;
  }
  if (result.length === 0) result.push(endDay);
  return result;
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
