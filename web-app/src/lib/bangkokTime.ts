/**
 * Thailand Timezone (Asia/Bangkok, UTC+7) helpers
 * Ensures Vercel serverless functions (which default to UTC) always store
 * consistent Thailand local timestamps in SQLite / Turso.
 */

export function getBangkokDateParts(date: Date = new Date()): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour,
    minute: get('minute'),
    second: get('second'),
  };
}

/** Returns "YYYY-MM-DD HH:MM:SS" in Asia/Bangkok (UTC+7) */
export function getBangkokNowSql(date: Date = new Date()): string {
  const p = getBangkokDateParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** Returns "YYYY-MM-DD" in Asia/Bangkok (UTC+7) */
export function getBangkokDateStr(date: Date = new Date()): string {
  const p = getBangkokDateParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}
