// ============================================================================
// tripShare — IMAGEM ELEGANTE DO ROTEIRO DA VIAGEM (para compartilhar)
// ----------------------------------------------------------------------------
// Gera, num canvas, um cartão com estética de convite premium: o roteiro
// organizado por dia, com os trajetos (origem → destino), voos, hospedagens e
// compromissos em ordem de horário. Opcionalmente inclui os custos por
// categoria e o total. Mesmo visual do "Compartilhar encontro". Funciona no
// app Android (usa os helpers nativos de compartilhar/baixar).
// ============================================================================
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { transportModeInfo, formatDuration } from '@/lib/travelEstimate';
import type {
  TripFlight, TripAccommodation, TripEvent, TripTransport, TripDestination, TripMeal, TripExpense,
} from '@/types/trips';

type Ctx = CanvasRenderingContext2D;

// Paleta "convite elegante" (igual ao cartão de encontro, para manter a cara)
const INK = '#58293b';
const BODY = '#4b4b52';
const GOLD = '#b08d57';
const GOLD_SOFT = 'rgba(176,141,87,0.45)';
const MUTED = '#8f7079';
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';

function brl(v: number, currency = 'BRL') {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: currency || 'BRL' }).format(v);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function wrapLines(ctx: Ctx, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(' ');
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; }
      else line = test;
    }
    out.push(line);
  }
  return out;
}

function spaced(text: string, gap = ' ') { return text.split('').join(gap); }

function diamond(ctx: Ctx, cx: number, cy: number, r: number, color: string, filled: boolean) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4);
  if (filled) { ctx.fillStyle = color; ctx.fillRect(-r, -r, r * 2, r * 2); }
  else { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.strokeRect(-r, -r, r * 2, r * 2); }
  ctx.restore();
}

function ornament(ctx: Ctx, cx: number, cy: number, halfW: number) {
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - halfW, cy); ctx.lineTo(cx - 16, cy);
  ctx.moveTo(cx + 16, cy); ctx.lineTo(cx + halfW, cy);
  ctx.stroke();
  diamond(ctx, cx, cy, 6, GOLD, true);
}

// Converte "2026-07-28T14:30" em data local (sem susto de fuso).
function parseLocal(dateStr: string): Date {
  const s = dateStr.substring(0, 16);
  const [datePart, timePart] = s.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  if (timePart) {
    const [h, min] = timePart.split(':').map(Number);
    return new Date(y, m - 1, d, h, min);
  }
  return new Date(y, m - 1, d);
}

// Encurta um endereço longo (de geocodificação) para a parte que importa:
// o nome/rua inicial, juntando a 2ª parte se a 1ª for curta ou só número.
function shortPlace(s: string): string {
  const parts = s.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length <= 1) return s.length > 36 ? s.slice(0, 35) + '…' : s;
  let out = parts[0];
  if ((/^\d+$/.test(out) || out.length < 16) && parts[1]) out += ', ' + parts[1];
  return out.length > 36 ? out.slice(0, 35) + '…' : out;
}

// Custo de um item (respeita "por unidade" x quantidade).
function itemTotal(e: { amount?: number; cost?: number; cost_mode?: string; quantity?: number }) {
  const amount = Number(e.amount ?? e.cost) || 0;
  return e.cost_mode === 'unit' ? amount * (Number(e.quantity) || 1) : amount;
}

export interface TripShareData {
  name: string;
  main_destination: string | null;
  start_date: string | null;
  end_date: string | null;
  currency: string;
  flights: TripFlight[];
  accommodations: TripAccommodation[];
  transport: TripTransport[];
  events: TripEvent[];
  meals: TripMeal[];
  destinations: TripDestination[];
  expenses: TripExpense[];
}

export interface TripShareOptions { includeCosts: boolean; hiddenIds?: string[] }

// Um item do roteiro, com id estável (para ligar/desligar) e a seção de origem.
export interface RoteiroItem {
  id: string;
  section: string;       // chave da seção (destinos, voos, ...)
  sectionLabel: string;  // nome amigável da seção
  date: Date | null;
  time: string;          // 'HH:mm' ou '—'
  title: string;
  subtitle?: string;
}

// Seções do roteiro, na ordem em que aparecem na viagem.
export const ROTEIRO_SECTIONS: { key: string; label: string }[] = [
  { key: 'destinos', label: 'Destinos' },
  { key: 'voos', label: 'Voos' },
  { key: 'hospedagens', label: 'Hospedagens' },
  { key: 'transporte', label: 'Transporte Local' },
  { key: 'agenda', label: 'Programação / Agenda' },
  { key: 'alimentacao', label: 'Alimentação / Mercado' },
];

// Monta TODOS os itens do roteiro (de cada seção), mesmo os sem horário. Cada
// item tem um id estável, para o usuário escolher o que aparece ou ocultar.
export function buildRoteiroItems(d: TripShareData): RoteiroItem[] {
  const out: RoteiroItem[] = [];
  const push = (section: string, sectionLabel: string, id: string, dateStr: string | null | undefined, title: string, subtitle?: string) => {
    const date = dateStr ? parseLocal(dateStr) : null;
    out.push({ id: `${section}:${id}`, section, sectionLabel, date, time: date ? format(date, 'HH:mm') : '—', title, subtitle });
  };

  // Destinos (trajetos origem → destino com transporte e tempo)
  d.destinations.forEach(dest => {
    const quando = dest.depart_at || dest.start_date;
    const m = transportModeInfo(dest.transport_mode);
    const tempo = dest.duration_min != null ? ` · ≈ ${formatDuration(dest.duration_min)}` : '';
    const chega = dest.arrive_at ? ` · chega ${format(parseLocal(dest.arrive_at), 'HH:mm')}` : '';
    const title = (dest.origin && dest.destination) ? `${shortPlace(dest.origin)} → ${shortPlace(dest.destination)}` : (dest.location ? shortPlace(dest.location) : 'Trajeto');
    const subtitle = (dest.origin && dest.destination) ? `${m.label}${tempo}${chega}`.trim() : undefined;
    push('destinos', 'Destinos', dest.id, quando, title, subtitle);
  });
  // Voos (opções não escolhidas ficam de fora)
  d.flights.forEach(f => {
    if ((f as any).is_option) return;
    const title = `${f.airline || ''} ${f.flight_code || ''}`.trim() || 'Voo';
    const subtitle = `${f.origin || ''}${f.destination ? ` → ${f.destination}` : ''}`.trim() || undefined;
    push('voos', 'Voos', f.id, f.departure_date, title, subtitle);
  });
  // Hospedagens (check-in e check-out; se não tiver datas, uma linha só)
  d.accommodations.forEach(a => {
    if ((a as any).is_option) return;
    const end = a.address ? shortPlace(a.address) : undefined;
    if (a.checkin_date || a.checkout_date) {
      if (a.checkin_date) push('hospedagens', 'Hospedagens', `${a.id}:in`, a.checkin_date, `Check-in · ${a.name}`, end);
      if (a.checkout_date) push('hospedagens', 'Hospedagens', `${a.id}:out`, a.checkout_date, `Check-out · ${a.name}`, end);
    } else {
      push('hospedagens', 'Hospedagens', a.id, null, a.name, end);
    }
  });
  // Transporte Local
  d.transport.forEach(t => {
    if ((t as any).is_option) return;
    const subtitle = `${t.pickup_location ? shortPlace(t.pickup_location) : ''}${t.dropoff_location ? ` → ${shortPlace(t.dropoff_location)}` : ''}`.trim() || undefined;
    push('transporte', 'Transporte Local', t.id, t.start_date, t.transport_type, subtitle);
  });
  // Programação / Agenda
  d.events.forEach(e => {
    let sub: string | undefined = e.location ? shortPlace(e.location) : undefined;
    if (e.event_date && e.event_end) {
      const mins = Math.round((parseLocal(e.event_end).getTime() - parseLocal(e.event_date).getTime()) / 60000);
      const dur = `até ${format(parseLocal(e.event_end), 'HH:mm')}${mins > 0 ? ` · ${formatDuration(mins)}` : ''}`;
      sub = sub ? `${sub} · ${dur}` : dur;
    }
    push('agenda', 'Programação / Agenda', e.id, e.event_date, e.title, sub);
  });
  // Alimentação / Mercado
  d.meals.forEach(me => {
    const sub = (me as any).address ? shortPlace((me as any).address) : (me.description || undefined);
    push('alimentacao', 'Alimentação / Mercado', me.id, me.meal_date, me.title, sub);
  });

  return out;
}

// Soma os custos por categoria (só as que têm valor), para a seção de custos.
function buildCosts(d: TripShareData): { rows: { label: string; value: number }[]; total: number } {
  const cats: { label: string; value: number }[] = [
    { label: 'Voos', value: d.flights.reduce((s, i) => s + itemTotal(i), 0) },
    { label: 'Hospedagem', value: d.accommodations.reduce((s, i) => s + itemTotal(i), 0) },
    { label: 'Transporte', value: d.transport.reduce((s, i) => s + itemTotal(i), 0) },
    { label: 'Trajetos (carro)', value: d.destinations.reduce((s, i) => s + itemTotal(i), 0) },
    { label: 'Passeios / Agenda', value: d.events.reduce((s, i) => s + itemTotal(i), 0) },
    { label: 'Alimentação', value: d.meals.reduce((s, i) => s + itemTotal(i), 0) },
    { label: 'Outros gastos', value: d.expenses.reduce((s, i) => s + itemTotal(i), 0) },
  ];
  const rows = cats.filter(c => c.value > 0);
  const total = rows.reduce((s, c) => s + c.value, 0);
  return { rows, total };
}

export async function renderTripImage(d: TripShareData, opts: TripShareOptions): Promise<{ blob: Blob; dataUrl: string }> {
  const W = 1080, P = 84;
  const CW = W - 2 * P;
  const cardPadX = 54, cardInnerW = CW - cardPadX * 2;
  const cur = d.currency || 'BRL';

  const hidden = new Set(opts.hiddenIds || []);
  const visible = buildRoteiroItems(d).filter(it => !hidden.has(it.id));
  const timed = visible.filter(i => i.date).sort((a, b) => a.date!.getTime() - b.date!.getTime());
  const untimed = visible.filter(i => !i.date);
  const roteiro = [...timed, ...untimed];
  const costs = buildCosts(d);
  const showCosts = opts.includeCosts && costs.rows.length > 0;

  const m = document.createElement('canvas').getContext('2d')!;

  // --- Mede a seção "Roteiro" (com cabeçalhos de dia) -----------------------
  const dayHeadH = 56, timeH = 34, titleLH = 40, subLH = 34, rowGap = 26;
  // lista achatada de entradas: cabeçalho de dia ou linha
  type Entry = { kind: 'day'; label: string } | { kind: 'row'; row: RoteiroItem };
  const entries: Entry[] = [];
  let lastDay = '';
  for (const row of roteiro) {
    if (row.date) {
      const dayKey = format(row.date, 'yyyy-MM-dd');
      if (dayKey !== lastDay) {
        entries.push({ kind: 'day', label: format(row.date, "EEE, dd 'de' MMMM", { locale: ptBR }).toUpperCase() });
        lastDay = dayKey;
      }
    } else if (lastDay !== 'sem-data') {
      entries.push({ kind: 'day', label: 'SEM HORÁRIO DEFINIDO' });
      lastDay = 'sem-data';
    }
    entries.push({ kind: 'row', row });
  }

  const rowContentH = (row: RoteiroItem, iw: number) => {
    m.font = `29px ${SANS}`;
    const tLines = Math.max(1, wrapLines(m, row.title, iw - 56).length);
    m.font = `25px ${SANS}`;
    const sLines = row.subtitle ? wrapLines(m, row.subtitle, iw - 56).length : 0;
    return timeH + tLines * titleLH + sLines * subLH + rowGap;
  };
  const roteiroH = entries.reduce((h, e) => h + (e.kind === 'day' ? dayHeadH : rowContentH(e.row, cardInnerW)), 0);

  // --- Mede a seção "Custos" ------------------------------------------------
  const costLineH = 48;
  const costsH = showCosts ? costs.rows.length * costLineH + 28 + costLineH : 0;

  // --- Monta a lista de cartões ---------------------------------------------
  const cardTop = 44, cardHeadH = 52, cardHeadGap = 26, cardBottom = 50, cardGap = 30;
  const cards: { heading: string; contentH: number; draw: (ctx: Ctx, ix: number, iy: number, iw: number) => void }[] = [];

  cards.push({
    heading: 'Roteiro',
    contentH: roteiroH || 60,
    draw: (ctx, ix, iy) => {
      const lineX = ix + 9;
      let cy = iy;
      if (entries.length === 0) {
        ctx.font = `italic 26px ${SANS}`; ctx.fillStyle = MUTED; ctx.textAlign = 'left';
        ctx.fillText('Nenhum item selecionado.', ix, cy);
        return;
      }
      for (const e of entries) {
        if (e.kind === 'day') {
          ctx.font = `bold 23px ${SANS}`; ctx.fillStyle = GOLD; ctx.textAlign = 'left';
          ctx.fillText(spaced(e.label, ' '), ix, cy + 6);
          cy += dayHeadH;
          continue;
        }
        const row = e.row;
        const h = rowContentH(row, cardInnerW);
        // ponto da timeline
        ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(lineX, cy + 12, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(lineX, cy + 12, 3.5, 0, Math.PI * 2); ctx.fill();
        const tx = lineX + 42;
        // horário
        ctx.font = `bold 25px ${SANS}`; ctx.fillStyle = GOLD; ctx.textAlign = 'left';
        ctx.fillText(row.time && row.time !== '—' ? `${row.time}` : '—', tx, cy);
        // título
        ctx.font = `29px ${SANS}`; ctx.fillStyle = '#2b2b31';
        let ay = cy + timeH;
        for (const line of wrapLines(ctx, row.title, cardInnerW - (tx - ix))) { ctx.fillText(line, tx, ay); ay += titleLH; }
        // subtítulo
        if (row.subtitle) {
          ctx.font = `25px ${SANS}`; ctx.fillStyle = MUTED;
          for (const line of wrapLines(ctx, row.subtitle, cardInnerW - (tx - ix))) { ctx.fillText(line, tx, ay); ay += subLH; }
        }
        cy += h;
      }
    },
  });

  if (showCosts) {
    cards.push({
      heading: 'Custos',
      contentH: costsH,
      draw: (ctx, ix, iy, iw) => {
        let cy = iy;
        for (const c of costs.rows) {
          ctx.font = `29px ${SANS}`; ctx.fillStyle = BODY;
          ctx.textAlign = 'left'; ctx.fillText(c.label, ix, cy);
          ctx.textAlign = 'right'; ctx.fillText(brl(c.value, cur), ix + iw, cy);
          cy += costLineH;
        }
        cy += 12;
        ctx.strokeStyle = GOLD_SOFT; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ix, cy); ctx.lineTo(ix + iw, cy); ctx.stroke();
        cy += 16;
        ctx.font = `bold 31px ${SERIF}`; ctx.fillStyle = INK;
        ctx.textAlign = 'left'; ctx.fillText('Total', ix, cy);
        ctx.fillStyle = GOLD; ctx.textAlign = 'right'; ctx.fillText(brl(costs.total, cur), ix + iw, cy);
      },
    });
  }

  // --- Mede a altura total ---------------------------------------------------
  const topPad = 150;
  let y = topPad;
  y += 48;
  m.font = `bold 80px ${SERIF}`;
  const titleLines = wrapLines(m, d.name, CW - 40);
  const titleBigLH = 92;
  y += titleLines.length * titleBigLH + 18;
  y += 54;
  // Meta (destino + datas): quebra em linhas para endereços longos não saírem da moldura.
  const metaLH = 38;
  const metaLines: string[] = [];
  m.font = `25px ${SANS}`;
  if (d.main_destination) metaLines.push(...wrapLines(m, d.main_destination, CW - 40));
  if (d.start_date) {
    // parseLocal evita o deslocamento de fuso em datas "yyyy-MM-dd" (que vira o dia anterior).
    const dt = `${format(parseLocal(d.start_date), "dd 'de' MMM", { locale: ptBR })}${d.end_date ? ` – ${format(parseLocal(d.end_date), "dd 'de' MMM", { locale: ptBR })}` : ''}`;
    metaLines.push(dt);
  }
  if (metaLines.length) y += metaLines.length * metaLH + 16;
  y += 40;

  const layout = cards.map(c => {
    const boxH = cardTop + cardHeadH + cardHeadGap + c.contentH + cardBottom;
    const topY = y; y += boxH + cardGap;
    return { c, topY, boxH };
  });
  y += 20 + 64;
  const H = y + 60;

  // --- Desenha ---------------------------------------------------------------
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!;
  ctx.textBaseline = 'top';

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#fdf7f2');
  grad.addColorStop(0.5, '#f8e9ec');
  grad.addColorStop(1, '#f1dae1');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  const glow = (cx: number, cy: number, r: number, color: string) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  };
  glow(W * 0.2, H * 0.08, 420, 'rgba(255,214,224,0.5)');
  glow(W * 0.85, H * 0.3, 460, 'rgba(234,214,245,0.45)');
  glow(W * 0.5, H, 520, 'rgba(255,224,196,0.35)');
  ctx.strokeStyle = GOLD_SOFT; ctx.lineWidth = 2;
  roundRect(ctx, 34, 34, W - 68, H - 68, 20); ctx.stroke();

  // Cabeçalho
  ctx.textAlign = 'center';
  ctx.font = `bold 26px ${SERIF}`; ctx.fillStyle = GOLD;
  const label = spaced('ROTEIRO DA VIAGEM');
  ctx.fillText(label, W / 2, topPad);
  const lw = ctx.measureText(label).width;
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(W / 2 - lw / 2 - 44, topPad + 16); ctx.lineTo(W / 2 - lw / 2 - 20, topPad + 16);
  ctx.moveTo(W / 2 + lw / 2 + 20, topPad + 16); ctx.lineTo(W / 2 + lw / 2 + 44, topPad + 16); ctx.stroke();

  let hy = topPad + 48;
  ctx.font = `bold 80px ${SERIF}`; ctx.fillStyle = INK;
  for (const line of titleLines) { ctx.fillText(line, W / 2, hy); hy += titleBigLH; }
  hy += 10;

  ornament(ctx, W / 2, hy + 14, 150);
  hy += 44;

  if (metaLines.length) {
    ctx.font = `25px ${SANS}`; ctx.fillStyle = MUTED; ctx.textAlign = 'center';
    let my = hy + 8;
    for (const line of metaLines) { ctx.fillText(line, W / 2, my); my += metaLH; }
  }

  // Cartões
  for (const { c, topY, boxH } of layout) {
    ctx.save();
    ctx.shadowColor = 'rgba(88,41,59,0.14)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 12;
    ctx.fillStyle = '#ffffff'; roundRect(ctx, P, topY, CW, boxH, 22); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = GOLD_SOFT; ctx.lineWidth = 1.5; roundRect(ctx, P, topY, CW, boxH, 22); ctx.stroke();

    const ix = P + cardPadX;
    diamond(ctx, ix + 7, topY + cardTop + 18, 7, GOLD, true);
    ctx.font = `bold 38px ${SERIF}`; ctx.fillStyle = INK; ctx.textAlign = 'left';
    ctx.fillText(c.heading, ix + 30, topY + cardTop);
    const hw2 = ctx.measureText(c.heading).width;
    ctx.strokeStyle = GOLD_SOFT; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ix + 30, topY + cardTop + 48); ctx.lineTo(ix + 30 + Math.min(hw2, 150), topY + cardTop + 48); ctx.stroke();

    c.draw(ctx, ix, topY + cardTop + cardHeadH + cardHeadGap, cardInnerW);
  }

  // Rodapé
  ctx.textAlign = 'center';
  diamond(ctx, W / 2, H - 92, 5, GOLD, true);
  ctx.font = `600 24px ${SANS}`; ctx.fillStyle = GOLD;
  ctx.fillText(spaced('VITALIS ESSENCE', '  '), W / 2, H - 72);

  const dataUrl = cv.toDataURL('image/png');
  const blob: Blob = await new Promise((res) => cv.toBlob((b) => res(b!), 'image/png'));
  return { blob, dataUrl };
}
