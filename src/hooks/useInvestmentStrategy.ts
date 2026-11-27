// ============================================================================
// useInvestmentStrategy.ts  —  ESTRATÉGIA DE INVESTIMENTO DO USUÁRIO
// ----------------------------------------------------------------------------
// Lê e grava a estratégia (tabela investment_strategy, uma linha por pessoa) e
// calcula o CUSTO DE VIDA a partir do Fluxo: média das saídas reais por mês,
// sem contar aportes de investimento nem transferências para a reserva. É esse
// número que dimensiona a reserva de emergência.
// ============================================================================
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { addMonths, endOfMonth, format, startOfMonth } from 'date-fns';
import { DEFAULT_STRATEGY, type AlertLogEntry, type StrategyConfig } from '@/lib/strategy';

// A tabela nova ainda não está nos tipos gerados do Supabase: cast pontual.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

function fromRow(row: Record<string, unknown>): StrategyConfig {
  return {
    model: (row.model as StrategyConfig['model']) || 'A',
    monthly_budget: Number(row.monthly_budget) || 0,
    reserve_months: Number(row.reserve_months) || 0,
    monthly_cost: row.monthly_cost == null ? null : Number(row.monthly_cost),
    custom_targets: (row.custom_targets as StrategyConfig['custom_targets']) || {},
    band_min_mult: Number(row.band_min_mult) || DEFAULT_STRATEGY.band_min_mult,
    band_max_mult: Number(row.band_max_mult) || DEFAULT_STRATEGY.band_max_mult,
    crypto_cap: Number(row.crypto_cap) || DEFAULT_STRATEGY.crypto_cap,
    desired_income: Number(row.desired_income) || 0,
    salary_multiplier: Number(row.salary_multiplier) || DEFAULT_STRATEGY.salary_multiplier,
    alert_log: Array.isArray(row.alert_log) ? (row.alert_log as AlertLogEntry[]) : [],
  };
}

export function useInvestmentStrategy() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [strategy, setStrategy] = useState<StrategyConfig | null>(null); // null = ainda não configurada
  const [loading, setLoading] = useState(true);

  const fetchStrategy = useCallback(async () => {
    if (!user) return;
    const { data, error } = await db
      .from('investment_strategy')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) console.error('Erro ao buscar estratégia:', error);
    setStrategy(data ? fromRow(data) : null);
    setLoading(false);
  }, [user]);

  useEffect(() => { fetchStrategy(); }, [fetchStrategy]);

  // Cria ou atualiza a estratégia (uma por usuário).
  const saveStrategy = useCallback(async (next: StrategyConfig, silent = false) => {
    if (!user) return false;
    const { error } = await db
      .from('investment_strategy')
      .upsert({ user_id: user.id, ...next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) {
      toast({ title: 'Erro ao salvar a estratégia', description: error.message, variant: 'destructive' });
      return false;
    }
    setStrategy(next);
    if (!silent) toast({ title: 'Estratégia salva' });
    return true;
  }, [user, toast]);

  // Registra um alerta de planejamento no histórico (guarda os 50 mais recentes).
  const addAlertLog = useCallback(async (entry: AlertLogEntry) => {
    if (!strategy) return false;
    const next = { ...strategy, alert_log: [entry, ...strategy.alert_log].slice(0, 50) };
    const ok = await saveStrategy(next, true);
    if (ok) toast({ title: 'Alerta registrado no histórico' });
    return ok;
  }, [strategy, saveStrategy, toast]);

  return { strategy, loading, saveStrategy, addAlertLog, refetch: fetchStrategy };
}

// ----------------------------------------------------------------------------
// Custo de vida pelo Fluxo
// ----------------------------------------------------------------------------
// Janela: dos 3 meses anteriores até 2 meses à frente (os lançamentos
// recorrentes já ficam agendados, então os próximos meses ajudam quem começou a
// usar o app agora). Só entram meses que têm lançamento.
export interface CostOfLiving { average: number; months: number; loading: boolean }

export function useCostOfLiving(): CostOfLiving {
  const { user } = useAuth();
  const [state, setState] = useState<CostOfLiving>({ average: 0, months: 0, loading: true });

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const now = new Date();
      const from = format(startOfMonth(addMonths(now, -3)), 'yyyy-MM-dd');
      const to = format(endOfMonth(addMonths(now, 2)), 'yyyy-MM-dd');

      // Centros de custo que NÃO são custo de vida.
      const { data: ccs } = await supabase.from('cost_centers').select('id, name').eq('user_id', user.id);
      const skip = new Set((ccs || [])
        .filter(c => ['investimentos', 'reserva'].includes((c.name || '').toLowerCase()))
        .map(c => c.id));

      // Paginado: o Supabase devolve no máximo 1000 linhas por consulta.
      const byMonth = new Map<string, number>();
      const PAGE = 1000;
      for (let page = 0; page < 20; page++) {
        const { data, error } = await supabase
          .from('financial_transactions')
          .select('amount, date, description, cost_center_id')
          .eq('user_id', user.id)
          .eq('type', 'expense')
          .eq('is_planned', false)
          .gte('date', from)
          .lte('date', to)
          .order('date', { ascending: true })
          .order('id', { ascending: true })
          .range(page * PAGE, page * PAGE + PAGE - 1);
        if (error || !data) break;
        for (const t of data) {
          if (t.cost_center_id && skip.has(t.cost_center_id)) continue;
          const desc = t.description || '';
          if (desc === 'Transferência para Reserva' || desc.startsWith('Aporte - ') || desc.startsWith('Investimento - ')) continue;
          const key = String(t.date).slice(0, 7);
          byMonth.set(key, (byMonth.get(key) || 0) + (Number(t.amount) || 0));
        }
        if (data.length < PAGE) break;
      }
      if (cancelled) return;
      const values = [...byMonth.values()];
      const average = values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
      setState({ average, months: values.length, loading: false });
    })();
    return () => { cancelled = true; };
  }, [user]);

  return state;
}
