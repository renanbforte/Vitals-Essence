// ============================================================================
// StrategySettingsDialog (Janela "Ajustar estratégia")
// Define as regras da estratégia: modelo de carteira, aporte mensal, tamanho da
// reserva (meses x custo de vida, que pode vir da média do Fluxo), renda mensal
// desejada (meta final) e, no modelo personalizado, o peso de cada classe.
// ============================================================================
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatCurrency } from '@/lib/finance';
import {
  DEFAULT_STRATEGY, MODEL_LABELS, MODEL_TARGETS, STRATEGY_CLASSES,
  type StrategyClassKey, type StrategyConfig, type StrategyModel,
} from '@/lib/strategy';
import type { CostOfLiving } from '@/hooks/useInvestmentStrategy';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: StrategyConfig | null;      // null = primeira configuração
  flowCost: CostOfLiving;              // custo de vida calculado pelo Fluxo
  onSave: (config: StrategyConfig) => Promise<boolean>;
}

const num = (v: string) => parseFloat(v.replace(',', '.')) || 0;

export function StrategySettingsDialog({ open, onOpenChange, initial, flowCost, onSave }: Props) {
  const [model, setModel] = useState<StrategyModel>('A');
  const [budget, setBudget] = useState('');
  const [reserveMonths, setReserveMonths] = useState('6');
  const [useFlowCost, setUseFlowCost] = useState(true);
  const [manualCost, setManualCost] = useState('');
  const [desiredIncome, setDesiredIncome] = useState('');
  const [cryptoCap, setCryptoCap] = useState('5');
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Ao abrir, carrega os valores atuais (ou os padrões na primeira vez).
  useEffect(() => {
    if (!open) return;
    const c = initial ?? DEFAULT_STRATEGY;
    setModel(c.model);
    setBudget(c.monthly_budget ? String(c.monthly_budget) : '');
    setReserveMonths(String(c.reserve_months || 6));
    setUseFlowCost(c.monthly_cost == null);
    setManualCost(c.monthly_cost != null ? String(c.monthly_cost) : '');
    setDesiredIncome(c.desired_income ? String(c.desired_income) : '');
    setCryptoCap(String(Math.round((c.crypto_cap || 0.05) * 1000) / 10));
    // Pesos personalizados começam pelos do modelo atual, em %.
    const base = c.model === 'P' ? c.custom_targets : MODEL_TARGETS[c.model === 'B' ? 'B' : 'A'];
    setCustom(Object.fromEntries(STRATEGY_CLASSES.map(k => [k.key, String(Math.round((Number(base?.[k.key]) || 0) * 1000) / 10)])));
  }, [open, initial]);

  const customSum = useMemo(
    () => STRATEGY_CLASSES.reduce((s, c) => s + num(custom[c.key] || '0'), 0),
    [custom],
  );
  const customOk = model !== 'P' || Math.abs(customSum - 100) < 0.05;
  const cost = useFlowCost ? flowCost.average : num(manualCost);
  const valid = num(budget) > 0 && parseInt(reserveMonths) >= 0 && customOk && (useFlowCost || num(manualCost) > 0);

  const handleSave = async () => {
    setSaving(true);
    const custom_targets = Object.fromEntries(
      STRATEGY_CLASSES.map(c => [c.key, num(custom[c.key] || '0') / 100]),
    ) as Record<StrategyClassKey, number>;
    const ok = await onSave({
      ...(initial ?? DEFAULT_STRATEGY),
      model,
      monthly_budget: num(budget),
      reserve_months: parseInt(reserveMonths) || 0,
      monthly_cost: useFlowCost ? null : num(manualCost),
      desired_income: num(desiredIncome),
      crypto_cap: num(cryptoCap) / 100,
      custom_targets: model === 'P' ? custom_targets : (initial?.custom_targets ?? {}),
    });
    setSaving(false);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ajustar estratégia</DialogTitle>
        </DialogHeader>
        <div className="space-y-5">
          {/* Modelo de carteira */}
          <div className="space-y-1.5">
            <Label>Modelo de carteira</Label>
            <Select value={model} onValueChange={v => setModel(v as StrategyModel)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(MODEL_LABELS) as StrategyModel[]).map(m => (
                  <SelectItem key={m} value={m}>{MODEL_LABELS[m]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {model !== 'P' && (
              <p className="text-[11px] text-muted-foreground">
                {STRATEGY_CLASSES.filter(c => MODEL_TARGETS[model][c.key] > 0)
                  .map(c => `${c.short} ${Math.round(MODEL_TARGETS[model][c.key] * 100)}%`).join(' · ')}
              </p>
            )}
          </div>

          {/* Pesos do modelo personalizado */}
          {model === 'P' && (
            <div className="space-y-2 rounded-xl border border-border p-3">
              <div className="grid grid-cols-2 gap-2">
                {STRATEGY_CLASSES.map(c => (
                  <label key={c.key} className="block">
                    <span className="text-[10px] text-muted-foreground">{c.label} (%)</span>
                    <Input
                      type="number" step="0.5" min="0" value={custom[c.key] ?? '0'}
                      onChange={e => setCustom(prev => ({ ...prev, [c.key]: e.target.value }))}
                      className="h-8 text-sm rounded-lg tabular-nums"
                    />
                  </label>
                ))}
              </div>
              <p className={`text-xs font-semibold ${customOk ? 'text-emerald-600' : 'text-red-500'}`}>
                Soma: {customSum.toFixed(1).replace('.', ',')}% {customOk ? '' : '(precisa dar 100%)'}
              </p>
            </div>
          )}

          {/* Aporte mensal */}
          <div className="space-y-1.5">
            <Label>Aporte mensal (R$)</Label>
            <Input type="number" step="50" min="0" value={budget} onChange={e => setBudget(e.target.value)} placeholder="Ex.: 4500" />
            <p className="text-[11px] text-muted-foreground">Quanto sai do seu caixa para investimentos todo mês.</p>
          </div>

          {/* Reserva de emergência */}
          <div className="space-y-2 rounded-xl border border-border p-3">
            <Label>Reserva de emergência</Label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-muted-foreground">Meses de custo de vida</span>
                <Input type="number" step="1" min="0" value={reserveMonths} onChange={e => setReserveMonths(e.target.value)} className="h-9 tabular-nums" />
              </label>
              <label className="block">
                <span className="text-[10px] text-muted-foreground">Custo de vida mensal (R$)</span>
                <Input
                  type="number" step="50" min="0" disabled={useFlowCost}
                  value={useFlowCost ? String(Math.round(flowCost.average)) : manualCost}
                  onChange={e => setManualCost(e.target.value)} className="h-9 tabular-nums"
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-muted-foreground">
                Usar a média do Fluxo ({formatCurrency(flowCost.average)} em {flowCost.months} {flowCost.months === 1 ? 'mês' : 'meses'}, sem aportes)
              </span>
              <Switch checked={useFlowCost} onCheckedChange={setUseFlowCost} />
            </div>
            <p className="text-xs font-semibold">
              Meta da reserva: {formatCurrency(cost * (parseInt(reserveMonths) || 0))}
            </p>
          </div>

          {/* Meta final e teto de cripto */}
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs font-medium">Renda mensal desejada (R$)</span>
              <Input type="number" step="500" min="0" value={desiredIncome} onChange={e => setDesiredIncome(e.target.value)} placeholder="Opcional" className="h-9 tabular-nums" />
            </label>
            <label className="block">
              <span className="text-xs font-medium">Teto de cripto (%)</span>
              <Input type="number" step="0.5" min="0" value={cryptoCap} onChange={e => setCryptoCap(e.target.value)} className="h-9 tabular-nums" />
            </label>
          </div>
          {num(desiredIncome) > 0 && (
            <p className="text-[11px] text-muted-foreground -mt-3">
              Meta de patrimônio pela regra dos {(initial ?? DEFAULT_STRATEGY).salary_multiplier} salários: {formatCurrency(num(desiredIncome) * (initial ?? DEFAULT_STRATEGY).salary_multiplier)}
            </p>
          )}

          <Button onClick={handleSave} disabled={!valid || saving} className="w-full gradient-finance text-white">
            {saving ? 'Salvando...' : 'Salvar estratégia'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
