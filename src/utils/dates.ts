const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DAY = 86_400_000;

export function parseISO(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export const toISO = (d: Date) => d.toISOString().slice(0, 10);

export const isValidISO = (s: string | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseISO(s).getTime());

export const addDays = (s: string, n: number) => toISO(new Date(parseISO(s).getTime() + n * DAY));

export const diffDays = (a: string, b: string) =>
  Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / DAY);

export function dateRange(a: string, b: string): string[] {
  const n = diffDays(a, b);
  if (n < 0 || n > 400) return [a];
  return Array.from({ length: n + 1 }, (_, i) => addDays(a, i));
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dayMonth(s: string): string {
  const d = parseISO(s);
  return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
}

export const year = (s: string) => parseISO(s).getUTCFullYear();
export const weekday = (s: string) => DIAS[parseISO(s).getUTCDay()];

/** "25 jan → 12 fev 2027" */
export function rangeArrow(a: string, b: string, withYear = true): string {
  return `${dayMonth(a)} → ${dayMonth(b)}${withYear ? ' ' + year(b) : ''}`;
}

/** "25 jan – 29 jan" */
export const rangeDash = (a: string, b: string) => `${dayMonth(a)} – ${dayMonth(b)}`;

/** "29–31 jan 2027" (compacto quando o mês é o mesmo) */
export function rangeCompact(a: string, b: string): string {
  const da = parseISO(a);
  const db = parseISO(b);
  if (da.getUTCMonth() === db.getUTCMonth() && da.getUTCFullYear() === db.getUTCFullYear()) {
    return `${da.getUTCDate()}–${db.getUTCDate()} ${MESES[db.getUTCMonth()]} ${db.getUTCFullYear()}`;
  }
  return `${dayMonth(a)} – ${dayMonth(b)} ${db.getUTCFullYear()}`;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** Minutos entre início e fim (fim antes do início = passa da meia-noite) */
export function durationMin(start?: string, end?: string): number | undefined {
  if (!start || !end) return undefined;
  const d = toMin(end) - toMin(start);
  return d > 0 ? d : d + 24 * 60;
}

/** "45 min", "2h", "2h30" */
export function fmtDuration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}
