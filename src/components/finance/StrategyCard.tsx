// ============================================================================
// StrategyCard (Cartão "Estratégia" da aba Investir)
// ----------------------------------------------------------------------------
// Junta a carteira com as regras da estratégia e com o Fluxo:
//  - Fase atual: reserva de emergência (meses x custo de vida do Fluxo) ou
//    construção da carteira.
//  - Alocação: peso de cada classe contra o alvo e a banda de rebalanceamento.
//  - Aporte do mês: para onde a regra manda o dinheiro x o que está agendado
//    como saída no Fluxo, mais a folga do caixa (entradas - gastos - aportes).
//  - Meta final (regra dos 300 salários) e alerta de planejamento.
//  - Montagem: cria os investimentos que faltam e lança os aportes no Fluxo.
// As regras e contas ficam em src/lib/strategy.ts.
// ============================================================================
import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Compass, Settings2, ShieldAlert, ShieldCheck, Sparkles, Target } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatCurrency } from '@/lib/finance';
import { useInvestmentStrategy, useCostOfLiving } from '@/hooks/useInvestmentStrategy';
import { StrategySettingsDialog } from './StrategySettingsDialog';
import { StrategyAlertDialog } from './StrategyAlertDialog';
import {
  CLASS_OPTIONS, DEFAULT_STRATEGY, MODEL_LABELS, REAL_RATE_SCENARIOS, RESERVE_KEY,
  buildSetupPlan, classLabel, computeStrategy, distributeAporte, investmentValue,
  regionTotals, suggestClass, targetWealth, yearsToTarget, type BandStatus,
} from '@/lib/strategy';
import type { Investment, InvestmentInput } from '@/hooks/useInvestments';
import type { FinancialTransaction } from '@/hooks/useFinancialFlow';

interface StrategyCardProps {
  investments: Investment[];                    // todos (reais e simulações)
  investTransactions: FinancialTransaction[];   // saídas de investimento do mês (Fluxo)
  monthlyIncome: number;                        // entradas reais do mês
  monthlyExpenses: number;                      // saídas reais do mês (inclui aportes)
  extraReserve: number;                         // reserva do cartão "Reserva"
  selectedMonth: Date;
  // Cria o investimento E lança a série de aportes no Fluxo (handleCreateInvestment).
  onCreateInvestment: (input: InvestmentInput) => Promise<void>;
  onSetClass: (id: string, strategyClass: string | null) => Promise<void>;
}

const STATUS_UI: Record<BandStatus, { label: string; cls: string }> = {
  empty:        { label: 'Sem posição',      cls: 'bg-muted text-muted-foreground' },
  inside:       { label: 'Dentro da banda',  cls: 'bg-emerald-500/15 text-emerald-700' },
  below:        { label: 'Abaixo da banda',  cls: 'bg-red-500/15 text-red-600' },
  above:        { label: 'Acima da banda',   cls: 'bg-red-500/15 text-red-600' },
  out_of_model: { label: 'Fora do modelo',   cls: 'bg-red-500/15 text-red-600' },
  unused:       { label: '',                 cls: '' },
};

const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits).replace('.', ',')}%`;
const years = (v: number) => (Number.isFinite(v) ? `${v.toFixed(1).replace('.', ',')} anos` : '—');

export function StrategyCard({
  investments, investTransactions, monthlyIncome, monthlyExpenses, extraReserve, selectedMonth,
  onCreateInvestment, onSetClass,
}: StrategyCardProps) {
  const { strategy, loading, saveStrategy, addAlertLog } = useInvestmentStrategy();
  const flowCost = useCostOfLiving();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [firstDate, setFirstDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [creating, setCreating] = useState(false);

  const config = strategy ?? DEFAULT_STRATEGY;
  const real = useMemo(() => investments.filter(i => !i.is_simulated), [investments]);
  const monthlyCost = config.monthly_cost ?? flowCost.average;

  const state = useMemo(
    () => computeStrategy({ investments: real, config, monthlyCost, extraReserve }),
    [real, config, monthlyCost, extraReserve],
  );
  const suggestion = useMemo(() => distributeAporte(state, config.monthly_budget), [state, config.monthly_budget]);

  // O que está AGENDADO no Fluxo neste mês, por destino (reserva, classe ou "outros").
  // Casa pelo nome do lançamento: "Aporte - {nome}" / "Investimento - {nome}".
  const scheduled = useMemo(() => {
    const byLabel = new Map<string, Investment>();
    for (const i of real) {
      byLabel.set(`Aporte - ${i.name}`, i);
      byLabel.set(`Investimento - ${i.name}`, i);
    }
    const map: Record<string, number> = {};
    let total = 0;
    for (const t of investTransactions) {
      if (t.type !== 'expense') continue;
      const key = byLabel.get(t.description)?.strategy_class || 'outros';
      map[key] = (map[key] || 0) + Number(t.amount);
      total += Number(t.amount);
    }
    return { map, total };
  }, [investTransactions, real]);

  const setupPlan = useMemo(
    () => buildSetupPlan({ config, state, investments: real, firstDate }),
    [config, state, real, firstDate],
  );

  const totalWealth = useMemo(() => real.reduce((s, i) => s + investmentValue(i), 0), [real]);
  const goal = targetWealth(config);

  if (loading || (strategy && strategy.monthly_cost == null && flowCost.loading)) {
    return <Skeleton className="h-56 rounded-2xl" />;
  }

  // ---- Ainda sem estratégia: convite para configurar ----
  if (!strategy) {
    return (
      <>
        <Card className="border-dashed border-[hsl(var(--finance))]/40">
          <CardContent className="p-6 text-center space-y-3">
            <Compass className="w-10 h-10 mx-auto text-[hsl(var(--finance))]/60" />
            <h3 className="font-bold">Defina a sua estratégia</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Reserva de emergência primeiro, depois uma carteira com peso-alvo por classe. O app mostra para onde vai cada aporte e avisa quando algo sai da banda.
            </p>
            <Button onClick={() => setSettingsOpen(true)} className="rounded-xl gradient-finance text-white font-bold">
              Configurar estratégia
            </Button>
          </CardContent>
        </Card>
        <StrategySettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} initial={null} flowCost={flowCost} onSave={saveStrategy} />
      </>
    );
  }

  const monthLabel = format(selectedMonth, "MMMM 'de' yyyy", { locale: ptBR });
  // Mês à frente do atual: a regra continua usando o saldo de HOJE.
  const now = new Date();
  const isFutureMonth = selectedMonth.getFullYear() * 12 + selectedMonth.getMonth() > now.getFullYear() * 12 + now.getMonth();
  const modelClasses = state.classes.filter(c => c.target > 0 || c.current > 0);
  const regions = regionTotals(state);
  const scale = Math.max(0.5, ...modelClasses.map(c => Math.max(c.max, c.weight))) * 1.05;
  // Quantos aportes cheios faltam para fechar a reserva (com uma casa: 8,3 aportes).
  const aportesLeft = config.monthly_budget > 0 ? state.reserveMissing / config.monthly_budget : 0;

  // Caixa do mês: o que sobra das entradas depois dos gastos (sem contar aportes).
  const livingExpenses = Math.max(0, monthlyExpenses - scheduled.total);
  const surplus = monthlyIncome - livingExpenses;
  const slack = surplus - scheduled.total;

  // Linhas do "aporte do mês": sugerido pela regra x agendado no Fluxo.
  const aporteRows = [
    { key: RESERVE_KEY, label: 'Reserva de emergência', suggested: suggestion.toReserve, scheduled: scheduled.map[RESERVE_KEY] || 0 },
    ...state.classes.map(c => ({ key: c.key as string, label: c.def.label, suggested: suggestion.perClass[c.key] || 0, scheduled: scheduled.map[c.key] || 0 })),
    { key: 'outros', label: 'Sem classe definida', suggested: 0, scheduled: scheduled.map.outros || 0 },
  ].filter(r => r.suggested > 0.5 || r.scheduled > 0.5);

  const handleCreate = async () => {
    setCreating(true);
    const base = investments.length > 0 ? Math.max(...investments.map(i => i.priority)) + 1 : 0;
    // Um por vez: cada criação lança a saída no Fluxo antes da próxima.
    for (let i = 0; i < setupPlan.length; i++) {
      await onCreateInvestment({ ...setupPlan[i].input, priority: base + i });
    }
    setCreating(false);
    setSetupOpen(false);
  };

  return (
    <>
      <Card className="border-[hsl(var(--finance))]/25">
        <CardContent className="p-5 space-y-5">
          {/* Cabeçalho */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" /> Estratégia
              </p>
              <p className="font-bold text-base truncate">{MODEL_LABELS[config.model]}</p>
              <p className="text-[11px] text-muted-foreground">
                {state.phase === 'reserva' ? 'Fase 1 · Reserva de emergência' : 'Fase 2 · Construção da carteira'} · aporte de {formatCurrency(config.monthly_budget)}/mês
              </p>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <Button size="sm" variant="outline" className="h-8 rounded-xl gap-1 text-xs" onClick={() => setAlertOpen(true)}>
                <ShieldAlert className="w-3.5 h-3.5" /> Alerta
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8 rounded-xl" onClick={() => setSettingsOpen(true)} title="Ajustar estratégia">
                <Settings2 className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Reserva de emergência */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold flex items-center gap-1.5">
                <ShieldCheck className={`w-3.5 h-3.5 ${state.reserveMissing <= 0.005 ? 'text-emerald-600' : 'text-amber-600'}`} />
                Reserva de emergência
              </span>
              <span className="tabular-nums font-semibold">{formatCurrency(state.reserveCurrent)} de {formatCurrency(state.reserveTarget)}</span>
            </div>
            <div className="h-2.5 rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${state.reserveProgress * 100}%` }} />
            </div>
            <p className="text-[11px] text-muted-foreground">
              {config.reserve_months} meses × {formatCurrency(state.monthlyCost)} de custo de vida
              {config.monthly_cost == null
                ? ` (média do Fluxo em ${flowCost.months} ${flowCost.months === 1 ? 'mês' : 'meses'})`
                : ` (valor fixado; o Fluxo indica ${formatCurrency(flowCost.average)})`}.
              {state.reserveMissing > 0.005
                ? ` Faltam ${formatCurrency(state.reserveMissing)}${aportesLeft > 0 ? `, o equivalente a ${aportesLeft.toFixed(1).replace('.', ',')} aportes de ${formatCurrency(config.monthly_budget)}` : ''}. Até lá, todo o aporte vai para a reserva.`
                : ' Reserva completa: o aporte vai para a carteira.'}
              {state.reserveExtra > 0 && ` Inclui ${formatCurrency(state.reserveExtra)} do cartão Reserva.`}
            </p>
          </div>

          {/* Alocação por classe */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold">Carteira: {formatCurrency(state.portfolioTotal)}</p>
              <p className="text-[10px] text-muted-foreground">barra = peso atual · traço = alvo · faixa = banda</p>
            </div>
            {/* Blocos: quanto está no Brasil, no exterior e fora dos dois */}
            {regions.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {regions.map(r => (
                  <span key={r.region} className="text-[10px] px-2 py-1 rounded-full bg-muted tabular-nums">
                    <b>{r.label}</b> {pct(r.weight, 1)} <span className="text-muted-foreground">/ alvo {pct(r.target)}</span>
                  </span>
                ))}
              </div>
            )}
            {modelClasses.map(c => (
              <div key={c.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium truncate">{c.def.label}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="tabular-nums text-muted-foreground">
                      {formatCurrency(c.current)} · {pct(c.weight, 1)} <span className="text-foreground font-semibold">/ {pct(c.target)}</span>
                    </span>
                    {STATUS_UI[c.status].label && (
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${STATUS_UI[c.status].cls}`}>{STATUS_UI[c.status].label}</span>
                    )}
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-muted">
                  {c.target > 0 && (
                    <div className="absolute inset-y-0 rounded-full bg-foreground/10" style={{ left: `${(c.min / scale) * 100}%`, width: `${((c.max - c.min) / scale) * 100}%` }} />
                  )}
                  <div className={`absolute inset-y-0 left-0 rounded-full ${c.def.bar}`} style={{ width: `${Math.min(100, (c.weight / scale) * 100)}%` }} />
                  {c.target > 0 && (
                    <div className="absolute -inset-y-0.5 w-0.5 bg-foreground/70" style={{ left: `${(c.target / scale) * 100}%` }} />
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Aporte do mês: regra x Fluxo */}
          <div className="rounded-xl border border-border p-3 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold">Aportes de {monthLabel}</p>
              <p className="text-[10px] text-muted-foreground">regra · agendado no Fluxo</p>
            </div>
            {aporteRows.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">Nenhum aporte sugerido nem agendado neste mês.</p>
            ) : aporteRows.map(r => {
              const differs = Math.abs(r.suggested - r.scheduled) > 1;
              return (
                <div key={r.key} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate">{r.label}</span>
                  <span className="tabular-nums shrink-0">
                    <span className="text-muted-foreground">{formatCurrency(r.suggested)}</span>
                    <span className="mx-1.5 text-muted-foreground">·</span>
                    <span className={`font-semibold ${differs ? 'text-amber-600' : 'text-emerald-600'}`}>{formatCurrency(r.scheduled)}</span>
                  </span>
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-2 text-xs border-t border-border pt-2">
              <span className="font-semibold">Total</span>
              <span className="tabular-nums shrink-0 font-semibold">
                {formatCurrency(config.monthly_budget)}
                <span className="mx-1.5 text-muted-foreground">·</span>
                <span className={Math.abs(config.monthly_budget - scheduled.total) > 1 ? 'text-amber-600' : 'text-emerald-600'}>{formatCurrency(scheduled.total)}</span>
              </span>
            </div>
            {monthlyIncome > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Caixa do mês: entradas de {formatCurrency(monthlyIncome)} − gastos de {formatCurrency(livingExpenses)} = {formatCurrency(surplus)} livres.
                Depois dos aportes agendados, {slack >= 0 ? 'sobram' : 'faltam'} <b className={slack >= 0 ? 'text-foreground' : 'text-red-500'}>{formatCurrency(Math.abs(slack))}</b>.
              </p>
            )}
            <p className="text-[10px] text-muted-foreground">
              A regra manda o dinheiro novo para o que está mais abaixo do alvo. Se o agendado estiver diferente, ajuste o lançamento do mês no Fluxo.
              {isFutureMonth && ' Para meses futuros a regra usa o saldo de hoje: ela se atualiza conforme os aportes são marcados como pagos.'}
            </p>
          </div>

          {/* Investimentos sem classe */}
          {state.unclassified.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
              <p className="text-xs font-semibold">Investimentos sem classe na estratégia</p>
              {state.unclassified.map(inv => {
                const hint = suggestClass(inv);
                return (
                  <div key={inv.id} className="flex items-center justify-between gap-2">
                    <span className="text-xs truncate">{inv.name}</span>
                    <Select onValueChange={v => onSetClass(inv.id, v)}>
                      <SelectTrigger className="h-8 w-44 text-xs shrink-0">
                        <SelectValue placeholder={hint ? `Sugestão: ${classLabel(hint)}` : 'Escolher classe'} />
                      </SelectTrigger>
                      <SelectContent>
                        {CLASS_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
          )}

          {/* Montagem: criar o que falta */}
          {setupPlan.length > 0 && (
            <Button variant="outline" className="w-full rounded-xl gap-2 border-[hsl(var(--finance))]/40 text-[hsl(var(--finance))]" onClick={() => setSetupOpen(true)}>
              <Sparkles className="w-4 h-4" />
              Criar {setupPlan.length} {setupPlan.length === 1 ? 'investimento' : 'investimentos'} da estratégia
            </Button>
          )}

          {/* Meta final */}
          {goal > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold flex items-center gap-1.5"><Target className="w-3.5 h-3.5" /> Meta final</span>
                <span className="tabular-nums font-semibold">{formatCurrency(totalWealth)} de {formatCurrency(goal)}</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full rounded-full bg-[hsl(var(--finance))]" style={{ width: `${Math.min(100, (totalWealth / goal) * 100)}%` }} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                {config.salary_multiplier} × {formatCurrency(config.desired_income)} de renda mensal desejada. Mantendo {formatCurrency(config.monthly_budget)}/mês, em valores de hoje:{' '}
                {REAL_RATE_SCENARIOS.map(s => `${years(yearsToTarget(totalWealth, config.monthly_budget, s.rate, goal))} a ${pct(s.rate)} real`).join(' · ')}.
                São cenários, não previsão.
              </p>
            </div>
          )}

          <p className="text-[10px] text-muted-foreground">
            Este cartão aplica as regras que você definiu. Não é recomendação de investimento.
          </p>
        </CardContent>
      </Card>

      {/* Janela: criar os investimentos que faltam */}
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Criar investimentos da estratégia</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 min-w-0">
            <p className="text-xs text-muted-foreground">
              Cada item vira um investimento real com aporte mensal, e os aportes entram como saídas no Fluxo (centro de custo Investimentos). Os nomes são genéricos: renomeie depois para o produto que você escolher.
            </p>
            <label className="block">
              <span className="text-xs font-medium">Data do primeiro aporte</span>
              <Input type="date" value={firstDate} onChange={e => e.target.value && setFirstDate(e.target.value)} className="h-9" />
            </label>
            <div className="space-y-1.5">
              {setupPlan.map(item => (
                <div key={item.classKey} className="rounded-lg border border-border px-3 py-2 min-w-0">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <p className="text-sm font-semibold truncate min-w-0">{item.input.name}</p>
                    <p className="text-sm font-bold tabular-nums shrink-0">{formatCurrency(item.amount)}/mês</p>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {classLabel(item.classKey)} · a partir de {format(new Date(item.startDate + 'T00:00:00'), 'dd/MM/yyyy')} · {item.months ? `${item.months} aportes (${formatCurrency(item.amount * item.months)})` : 'sem prazo'}
                  </p>
                </div>
              ))}
            </div>
            <Button onClick={handleCreate} disabled={creating || setupPlan.length === 0} className="w-full gradient-finance text-white">
              {creating ? 'Criando e lançando no Fluxo...' : 'Criar e lançar no Fluxo'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <StrategySettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} initial={strategy} flowCost={flowCost} onSave={saveStrategy} />
      <StrategyAlertDialog open={alertOpen} onOpenChange={setAlertOpen} state={state} config={config} onRegister={addAlertLog} />
    </>
  );
}
