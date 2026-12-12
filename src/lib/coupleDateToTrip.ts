// ============================================================================
// coupleDateToTrip — ENVIAR um encontro (Nós Dois) para VIAGENS.
// ----------------------------------------------------------------------------
// Cria uma viagem a partir do encontro e leva junto o que dá para organizar com
// mais detalhe lá: cronograma → Programação/Agenda (eventos), "o que levar" →
// Checklist, e os custos → Despesas. A viagem fica VINCULADA ao encontro
// (trips.source_couple_date_id), para dar para voltar de um ao outro.
// ============================================================================
import { supabase } from '@/integrations/supabase/client';
import { totalDateCost, type CoupleDate } from '@/hooks/useCoupleDates';

// Monta 'yyyy-MM-ddTHH:mm' a partir da data do encontro + um horário do cronograma.
function dateTime(planned: string | null, time?: string): string | null {
  if (!planned) return null;
  const d = planned.slice(0, 10);
  const t = (time || '00:00').slice(0, 5);
  return `${d}T${/^\d{1,2}:\d{2}$/.test(t) ? t.padStart(5, '0') : '00:00'}`;
}

// Cria a viagem a partir do encontro e devolve o id da viagem criada.
export async function sendCoupleDateToTrip(date: CoupleDate, userId: string): Promise<string> {
  const budget = totalDateCost(date.costs || []);

  // 1) A viagem (vinculada ao encontro).
  const { data: trip, error } = await supabase
    .from('trips')
    .insert({
      user_id: userId,
      name: date.title,
      main_destination: date.location || null,
      start_date: date.planned_date || null,
      end_date: date.planned_date || null,
      budget: budget || 0,
      currency: 'BRL',
      status: 'planning',
      notes: date.how_to || date.notes || null,
      source_couple_date_id: date.id,
    } as any)
    .select('id')
    .single();
  if (error || !trip) throw error || new Error('Falha ao criar viagem');
  const tripId = (trip as any).id as string;

  // 2) Cronograma → eventos (Programação/Agenda). Sem cronograma, cria 1 evento
  // com o próprio encontro para a viagem não nascer vazia.
  const schedule = date.schedule || [];
  const eventos = schedule.length > 0
    ? schedule.map((s, i) => ({
        user_id: userId, trip_id: tripId,
        title: s.activity || 'Atividade',
        event_date: dateTime(date.planned_date, s.time),
        location: date.location || null,
        order_index: i,
      }))
    : [{
        user_id: userId, trip_id: tripId,
        title: date.title,
        event_date: dateTime(date.planned_date),
        location: date.location || null,
        order_index: 0,
      }];
  await supabase.from('trip_events').insert(eventos as any);

  // 3) "O que levar" → Checklist.
  const items = date.items || [];
  if (items.length) {
    await supabase.from('trip_checklist_items').insert(items.map((it, i) => ({
      user_id: userId, trip_id: tripId,
      item_name: it.text, packed: !!it.packed,
      category: 'Geral', quantity: 1, order_index: i,
    })) as any);
  }

  // 4) Custos → Despesas (caminho = transporte; local = outros).
  const costs = (date.costs || []).filter(c => c.label || c.amount);
  if (costs.length) {
    await supabase.from('trip_expenses').insert(costs.map((c, i) => ({
      user_id: userId, trip_id: tripId,
      item: c.label || (c.kind === 'travel' ? 'Caminho' : 'Local'),
      category: c.kind === 'travel' ? 'transport' : 'other',
      amount: Number(c.amount) || 0, currency: 'BRL', paid: false, order_index: i,
    })) as any);
  }

  return tripId;
}

// Descobre quais encontros já têm viagem vinculada (encontro.id -> viagem.id).
export async function getCoupleDateTripLinks(userId: string): Promise<Record<string, string>> {
  const { data } = await supabase
    .from('trips')
    .select('id, source_couple_date_id')
    .eq('user_id', userId)
    .not('source_couple_date_id', 'is', null);
  const map: Record<string, string> = {};
  (data as any[] | null)?.forEach(t => { if (t.source_couple_date_id) map[t.source_couple_date_id] = t.id; });
  return map;
}
