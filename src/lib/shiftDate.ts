// ============================================================================
// shiftDate — desloca uma data guardada por N dias, mantendo a hora.
// ----------------------------------------------------------------------------
// Serve para "mover a viagem inteira": ao mudar a data de início, todas as datas
// de dentro (cronograma, voos, etc.) andam a mesma quantidade de dias, mantendo
// a posição relativa (quem estava no 3º dia continua no 3º dia) e o horário.
// Funciona para 'yyyy-MM-dd', 'yyyy-MM-ddTHH:mm' e timestamps ('… 13:30:00+00').
// ============================================================================

const p2 = (n: number) => String(n).padStart(2, '0');

// Desloca o valor em `deltaDays` dias, preservando tudo depois da data (hora/fuso).
export function shiftDateStr(value: string | null | undefined, deltaDays: number): string | null {
  if (!value) return null;
  const s = String(value);
  const datePart = s.slice(0, 10);          // yyyy-MM-dd
  const rest = s.slice(10);                 // 'THH:mm...', ' 13:30:00+00' ou ''
  const [y, m, d] = datePart.split('-').map(Number);
  if (!y || !m || !d) return s;
  // UTC só para a aritmética de calendário (não cruza horário de verão).
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return `${dt.getUTCFullYear()}-${p2(dt.getUTCMonth() + 1)}-${p2(dt.getUTCDate())}${rest}`;
}

// Quantos dias de `fromYmd` até `toYmd` (positivo = para frente).
export function daysBetweenYmd(fromYmd: string, toYmd: string): number {
  const a = fromYmd.slice(0, 10).split('-').map(Number);
  const b = toYmd.slice(0, 10).split('-').map(Number);
  if (a.length < 3 || b.length < 3 || !a[0] || !b[0]) return 0;
  const da = Date.UTC(a[0], a[1] - 1, a[2]);
  const db = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((db - da) / 86400000);
}
