// ============================================================================
// tripFinance — VÍNCULO entre um custo de viagem e o módulo Financeiro.
// ----------------------------------------------------------------------------
// Ao "lançar no Financeiro" um custo da viagem, criamos a(s) saída(s) em
// financial_transactions (parceladas nos meses certos), marcadas com de onde
// vieram (trip_source_table/trip_source_id/trip_id). Assim:
//   - a saída aparece no Financeiro automaticamente;
//   - apagar o custo na viagem apaga a saída (gatilho no banco, em cascata);
//   - apagar a saída no Financeiro apaga o custo (tratado em useFinancialFlow);
//   - editar o valor do custo re-sincroniza as parcelas (syncTripCostAmount).
// ============================================================================
import { supabase } from '@/integrations/supabase/client';
import { format, addMonths } from 'date-fns';

export interface LaunchParams {
  userId: string;
  tripId: string;
  sourceTable: string;      // ex.: 'trip_flights'
  sourceId: string;         // id do custo na viagem
  description: string;
  totalAmount: number;      // valor TOTAL do custo
  date: string;             // 'yyyy-MM-dd' (1ª parcela)
  paymentMethod?: string | null;
  cardBank?: string | null;
  installments: number;     // 1 = à vista; 2–12 = parcelado
  costCenterId?: string | null;
  isPlanned?: boolean;
}

// Divide um total em N parcelas com centavos certos (a 1ª absorve a sobra).
function splitInstallments(total: number, n: number): number[] {
  const cents = Math.round((Number(total) || 0) * 100);
  const base = Math.floor(cents / n);
  const rest = cents - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i === 0 ? rest : 0)) / 100);
}

// Cria (ou RE-cria do zero) a saída no Financeiro para um custo de viagem.
export async function launchTripCostToFinance(p: LaunchParams): Promise<void> {
  // Limpa qualquer vínculo anterior deste custo antes de recriar.
  await removeTripCostFinance(p.sourceTable, p.sourceId);

  const n = Math.max(1, Math.min(12, Math.round(p.installments || 1)));
  const valores = splitInstallments(p.totalAmount, n);
  const parcelado = n > 1;
  const baseDate = new Date(`${p.date}T00:00:00`);

  const comum: Record<string, any> = {
    user_id: p.userId,
    type: 'expense',
    description: p.description,
    cost_center_id: p.costCenterId || null,
    payment_method: p.paymentMethod || null,
    card_bank: p.cardBank || null,
    is_planned: p.isPlanned || false,
    is_recurring: parcelado,
    recurrence_mode: parcelado ? 'installments' : null,
    recurrence_type: parcelado ? 'months' : null,
    recurrence_interval: parcelado ? 1 : null,
    installment_total: parcelado ? n : null,
    trip_source_table: p.sourceTable,
    trip_source_id: p.sourceId,
    trip_id: p.tripId,
  };

  // Lançamento "pai" (1ª parcela).
  const { data: parent, error } = await supabase
    .from('financial_transactions')
    .insert({ ...comum, amount: valores[0], date: format(baseDate, 'yyyy-MM-dd'), installment_index: parcelado ? 1 : null } as any)
    .select('id')
    .single();
  if (error) throw error;

  // Demais parcelas, uma por mês.
  if (parcelado && parent) {
    const filhos = [];
    for (let i = 1; i < n; i++) {
      filhos.push({ ...comum, amount: valores[i], date: format(addMonths(baseDate, i), 'yyyy-MM-dd'), parent_transaction_id: (parent as any).id, installment_index: i + 1 });
    }
    if (filhos.length) {
      const { error: e2 } = await supabase.from('financial_transactions').insert(filhos as any);
      if (e2) throw e2;
    }
  }
}

// Apaga a saída no Financeiro vinculada a um custo (todas as parcelas).
export async function removeTripCostFinance(sourceTable: string, sourceId: string): Promise<void> {
  await supabase
    .from('financial_transactions')
    .delete()
    .eq('trip_source_table', sourceTable)
    .eq('trip_source_id', sourceId);
}

// Re-sincroniza SÓ o valor quando o custo muda na viagem (mantém forma/cartão).
// Não faz nada se o custo não estiver vinculado ao Financeiro.
export async function syncTripCostAmount(sourceTable: string, sourceId: string, newTotal: number): Promise<void> {
  const { data: rows } = await supabase
    .from('financial_transactions')
    .select('id, installment_total, installment_index')
    .eq('trip_source_table', sourceTable)
    .eq('trip_source_id', sourceId)
    .order('installment_index', { ascending: true, nullsFirst: true });
  if (!rows || rows.length === 0) return;
  const n = (rows[0] as any).installment_total || rows.length || 1;
  const valores = splitInstallments(newTotal, n);
  for (let i = 0; i < rows.length; i++) {
    await supabase.from('financial_transactions').update({ amount: valores[i] ?? valores[valores.length - 1] } as any).eq('id', (rows[i] as any).id);
  }
}

export interface TripFinanceLink {
  sourceTable: string;
  sourceId: string;
  paymentMethod: string | null;
  cardBank: string | null;
  installments: number;
  costCenterId: string | null;
  date: string | null;
  total: number;
}

// Lê os custos de uma viagem que já estão lançados no Financeiro (para a UI).
export async function getTripFinanceLinks(tripId: string): Promise<TripFinanceLink[]> {
  const { data } = await supabase
    .from('financial_transactions')
    .select('trip_source_table, trip_source_id, payment_method, card_bank, installment_total, cost_center_id, date, amount, parent_transaction_id')
    .eq('trip_id', tripId)
    .not('trip_source_id', 'is', null);
  if (!data) return [];
  const byCost: Record<string, TripFinanceLink> = {};
  for (const r of data as any[]) {
    const key = `${r.trip_source_table}:${r.trip_source_id}`;
    if (!byCost[key]) {
      byCost[key] = { sourceTable: r.trip_source_table, sourceId: r.trip_source_id, total: 0, installments: r.installment_total || 1, paymentMethod: null, cardBank: null, costCenterId: null, date: null };
    }
    byCost[key].total += Number(r.amount) || 0;
    // O "pai" (sem parent) guarda forma/cartão/data/parcelas.
    if (r.parent_transaction_id == null) {
      byCost[key].paymentMethod = r.payment_method;
      byCost[key].cardBank = r.card_bank;
      byCost[key].costCenterId = r.cost_center_id;
      byCost[key].date = r.date;
      byCost[key].installments = r.installment_total || 1;
    }
  }
  return Object.values(byCost);
}
