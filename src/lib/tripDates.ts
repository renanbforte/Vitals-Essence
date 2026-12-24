// ============================================================================
// tripDates — modo "SEM DATA": viagem organizada por DIAS (Dia 1, Dia 2...).
// ----------------------------------------------------------------------------
// Quando a viagem ainda não tem data, ela roda em date_mode='days'. Por baixo,
// cada item continua guardando uma data normal, mas ancorada a uma data-base
// fixa (DAY_BASE): Dia 1 = DAY_BASE, Dia 2 = DAY_BASE+1, etc. Assim a tela mostra
// "Dia N · HH:mm" e, quando a pessoa definir a data real, o deslocamento de
// datas (shiftDate) converte tudo para datas de verdade de uma vez.
// ============================================================================
import { daysBetweenYmd, shiftDateStr } from './shiftDate';

// Data-base do "Dia 1" para viagens sem data (um domingo neutro).
export const DAY_BASE = '2000-01-02';

export function isDayMode(trip: { date_mode?: string | null } | null | undefined): boolean {
  return trip?.date_mode === 'days';
}

const p2 = (n: number) => String(n).padStart(2, '0');

// Número do dia (1, 2, 3...) de uma data ancorada em DAY_BASE.
export function dayNumber(value: string | null | undefined): number | null {
  if (!value) return null;
  return daysBetweenYmd(DAY_BASE, String(value).slice(0, 10)) + 1;
}

// A hora 'HH:mm' guardada na data (ou '' se for só dia).
export function timeOf(value: string | null | undefined): string {
  if (!value) return '';
  const s = String(value);
  const t = s.slice(11, 16); // depois de 'yyyy-MM-ddT' ou 'yyyy-MM-dd '
  return /^\d{2}:\d{2}$/.test(t) ? t : '';
}

// Monta a data ancorada em DAY_BASE para o "Dia N" (+ hora opcional).
export function dayToDate(dayN: number, time?: string): string {
  const base = shiftDateStr(DAY_BASE, Math.max(0, (dayN || 1) - 1)) || DAY_BASE;
  const t = (time || '').slice(0, 5);
  return /^\d{1,2}:\d{2}$/.test(t) ? `${base}T${t.padStart(5, '0')}` : base;
}

// Rótulo para exibir: "Dia 3" ou "Dia 3 · 14:00".
export function dayLabel(value: string | null | undefined, withTime = true): string {
  const n = dayNumber(value);
  if (n == null) return '';
  const t = withTime ? timeOf(value) : '';
  return t ? `Dia ${n} · ${t}` : `Dia ${n}`;
}

// Duração em dias de uma faixa de datas ancoradas (para o cabeçalho).
export function spanDays(startValue: string | null | undefined, endValue: string | null | undefined): number | null {
  if (!startValue || !endValue) return null;
  return daysBetweenYmd(String(startValue).slice(0, 10), String(endValue).slice(0, 10)) + 1;
}

export { p2 };
