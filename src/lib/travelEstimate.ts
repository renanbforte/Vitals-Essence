// ============================================================================
// travelEstimate — tempo APROXIMADO de uma viagem de um ponto a outro.
// ----------------------------------------------------------------------------
// Não é uma rota real (não usa API de trânsito). Pega a distância em linha reta
// entre origem e destino, aplica um fator de "desvio por estrada" e divide pela
// velocidade média do meio de transporte escolhido. Serve como estimativa.
// ============================================================================
import type { GeoPoint } from './geocode';

// Meios de transporte, com o fator de desvio (estrada vs. linha reta) e a
// velocidade média usada no cálculo.
export const TRANSPORT_MODES = [
  { value: 'carro', label: 'Carro', emoji: '🚗', factor: 1.3, kmh: 75 },
  { value: 'moto', label: 'Moto', emoji: '🏍️', factor: 1.3, kmh: 70 },
  { value: 'onibus', label: 'Ônibus (viagem)', emoji: '🚍', factor: 1.3, kmh: 72 },
  { value: 'transporte_publico', label: 'Transporte público', emoji: '🚌', factor: 1.35, kmh: 28 },
  { value: 'trem', label: 'Trem', emoji: '🚆', factor: 1.15, kmh: 90 },
  { value: 'metro', label: 'Metrô', emoji: '🚇', factor: 1.1, kmh: 35 },
  { value: 'barco', label: 'Barco / Navio', emoji: '🚢', factor: 1.1, kmh: 35 },
  { value: 'a_pe', label: 'A pé', emoji: '🚶', factor: 1.15, kmh: 4.8 },
  { value: 'bicicleta', label: 'Bicicleta', emoji: '🚴', factor: 1.2, kmh: 15 },
  { value: 'aviao', label: 'Avião', emoji: '✈️', factor: 1.0, kmh: 750 },
] as const;

export type TransportMode = (typeof TRANSPORT_MODES)[number]['value'];

export function transportModeInfo(mode: string | null | undefined) {
  return TRANSPORT_MODES.find((m) => m.value === mode) ?? TRANSPORT_MODES[0];
}

// Distância em linha reta (km) entre dois pontos (fórmula de Haversine).
function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Estima distância (por "estrada") e tempo em minutos para o meio escolhido.
export function estimateTravel(a: GeoPoint, b: GeoPoint, mode: string): { distanceKm: number; minutes: number } {
  const m = transportModeInfo(mode);
  const distanceKm = haversineKm(a, b) * m.factor;
  const minutes = Math.round((distanceKm / m.kmh) * 60);
  return { distanceKm, minutes };
}

// "1 h 20 min", "45 min", "2 h".
export function formatDuration(min: number | null | undefined): string {
  if (min == null || min < 0) return '—';
  if (min < 1) return 'menos de 1 min';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

// "12 km" / "1.250 km".
export function formatDistance(km: number | null | undefined): string {
  if (km == null) return '';
  if (km < 10) return `${km.toFixed(1).replace('.', ',')} km`;
  return `${Math.round(km).toLocaleString('pt-BR')} km`;
}

// --- Horários (texto local 'yyyy-MM-ddTHH:mm') -----------------------------
const p2 = (n: number) => String(n).padStart(2, '0');

// 'yyyy-MM-ddTHH:mm' -> Date no fuso local (sem conversão de timezone).
export function parseLocalDateTime(dt: string | null | undefined): Date | null {
  if (!dt) return null;
  const s = dt.substring(0, 16);
  const [datePart, timePart] = s.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  if (!y || !m || !d) return null;
  const [h, min] = (timePart || '00:00').split(':').map(Number);
  return new Date(y, m - 1, d, h || 0, min || 0);
}

// Date -> 'yyyy-MM-ddTHH:mm'.
export function formatLocalDateTime(d: Date): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

// Soma (minutos > 0) ou subtrai (minutos < 0) de um datetime local.
export function shiftLocalDateTime(dt: string, minutes: number): string | null {
  const d = parseLocalDateTime(dt);
  if (!d) return null;
  d.setMinutes(d.getMinutes() + minutes);
  return formatLocalDateTime(d);
}
