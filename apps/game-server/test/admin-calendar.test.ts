import { expect, it } from 'vitest';
import { dayStart, enumerateDays, formatDay } from '../src/admin/time';
for (const zone of ['Asia/Shanghai', 'America/New_York']) {
  for (const days of [7, 30, 90]) {
    it(zone + ' natural days ' + days, () => {
      const to = Date.parse('2026-11-03T16:00:00Z');
      const from = dayStart(formatDay(to, zone), zone, 1 - days);
      expect(enumerateDays(from, to, zone)).toHaveLength(days);
      expect(formatDay(from - 1, zone)).not.toEqual(formatDay(from, zone));
    });
  }
}
