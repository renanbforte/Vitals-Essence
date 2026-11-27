// ============================================================================
// StrategyAlertDialog (Janela "Alerta de planejamento")
// Para usar numa queda forte ou na revisão trimestral. Você informa quanto o
// índice de cada classe caiu desde o topo e responde seis perguntas; a janela
// mede o tamanho do problema (alta necessária para recuperar, perda em R$ e
// quantos meses de aporte isso representa) e devolve a decisão do protocolo:
// corrigir, esperar, rebalancear, manter ou investigar. Nenhum nível de queda
// é ordem de venda. Cada análise pode ser registrada no histórico.
// ============================================================================
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { format, parseISO } from 'date-fns';
import { formatCurrency } from '@/lib/finance';
import {
  decideAlert, estimatedLoss, levelFor, recoveryNeeded, worstLevel,
  type AlertAnswers, type AlertLevel, type AlertLogEntry, type StrategyClassKey,
  type StrategyConfig, type StrategyState,
} from '@/lib/strategy';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: StrategyState;
  config: StrategyConfig;
  onRegister: (entry: AlertLogEntry) => Promise<boolean>;
}

const LEVEL_UI: Record<AlertLevel, { label: string; cls: string }> = {
  none:   { label: 'Sem posição', cls: 'bg-muted text-muted-foreground' },
  green:  { label: 'Verde',       cls: 'bg-emerald-500/15 text-emerald-700' },
  yellow: { label: 'Amarelo',     cls: 'bg-yellow-400/25 text-yellow-800' },
  orange: { label: 'Laranja',     cls: 'bg-orange-500/20 text-orange-700' },
  red:    { label: 'Vermelho',    cls: 'bg-red-500/15 text-red-600' },
};

const DECISION_CLS: Record<string, string> = {
  corrigir: 'border-red-500/40 bg-red-500/10',
  esperar: 'border-amber-500/40 bg-amber-500/10',
  rebalancear: 'border-orange-500/40 bg-orange-500/10',
  manter: 'border-emerald-500/40 bg-emerald-500/10',
  investigar: 'border-sky-500/40 bg-sky-500/10',
};

// Perguntas respondidas à mão. "good" é a resposta saudável.
const QUESTIONS: { key: keyof AlertAnswers; text: string; good: boolean }[] = [
  { key: 'reserveOk',   text: 'A reserva de emergência está completa e intacta?', good: true },
  { key: 'incomeSafe',  text: 'A renda que sustenta o aporte está segura pelos próximos 6 meses?', good: true },
  { key: 'needSoon',    text: 'Vou precisar deste dinheiro em menos de 5 anos?', good: false },
  { key: 'emotional',   text: 'Estou com medo, ganância ou impaciência agora?', good: false },
  { key: 'thesisValid', text: 'O motivo pelo qual comprei cada ativo continua válido?', good: true },
  { key: 'marketWide',  text: 'A queda foi geral, com o índice inteiro da classe caindo junto?', good: true },
];

const pct = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')}%`;

export function StrategyAlertDialog({ open, onOpenChange, state, config, onRegister }: Props) {
  const [drops, setDrops] = useState<Record<string, string>>({});
  const [answers, setAnswers] = useState<AlertAnswers>({
    reserveOk: true, incomeSafe: true, needSoon: false, emotional: false, thesisValid: true, marketWide: true,
  });
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Ao abrir: zera as quedas e já responde a pergunta 1 pelo estado real da reserva.
  useEffect(() => {
    if (!open) return;
    setDrops({});
    setNote('');
    setAnswers({
      reserveOk: state.reserveMissing <= 0.005, incomeSafe: true, needSoon: false,
      emotional: false, thesisValid: true, marketWide: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Só as classes que fazem parte do modelo ou que têm dinheiro.
  const rows = useMemo(() => state.classes.filter(c => c.target > 0 || c.current > 0).map(c => {
    const drop = Math.min(0.99, Math.max(0, (parseFloat((drops[c.key] || '0').replace(',', '.')) || 0) / 100));
    const level = levelFor(c.key, drop, c.current > 0);
    const loss = estimatedLoss(c.current, drop);
    return { c, drop, level, recovery: recoveryNeeded(drop), loss, months: config.monthly_budget > 0 ? loss / config.monthly_budget : 0 };
  }), [state.classes, drops, config.monthly_budget]);

  const worst = worstLevel(rows.map(r => r.level));
  const decision = decideAlert(answers, worst, state.bandBroken);
  const totalLoss = rows.reduce((s, r) => s + r.loss, 0);

  const handleRegister = async () => {
    setSaving(true);
    const dropMap: Partial<Record<StrategyClassKey, number>> = {};
    rows.forEach(r => { if (r.drop > 0) dropMap[r.c.key] = r.drop; });
    const ok = await onRegister({
      date: new Date().toISOString(),
      worst,
      decision: decision.kind,
      text: decision.text,
      drops: dropMap,
      note: note.trim() || undefined,
    });
    setSaving(false);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Alerta de planejamento</DialogTitle>
        </DialogHeader>
        <div className="space-y-5">
          <p className="text-xs text-muted-foreground">
            Informe quanto o índice de cada classe caiu desde o topo. Nenhum nível é ordem de venda: ele só diz com que profundidade analisar.
          </p>

          {/* 1. Tamanho da queda por classe */}
          <div className="space-y-2">
            {rows.map(r => (
              <div key={r.c.key} className="rounded-xl border border-border p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{r.c.def.label}</p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {formatCurrency(r.c.current)} · referência: {r.c.def.reference}
                    </p>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${LEVEL_UI[r.level].cls}`}>
                    {LEVEL_UI[r.level].label}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] text-muted-foreground">Queda (%)</span>
                    <Input
                      type="number" min="0" max="99" step="1" inputMode="decimal"
                      value={drops[r.c.key] ?? ''} placeholder="0"
                      onChange={e => setDrops(prev => ({ ...prev, [r.c.key]: e.target.value }))}
                      className="h-8 w-20 text-sm rounded-lg tabular-nums"
                    />
                  </label>
                  {r.drop > 0 && (
                    <p className="text-[11px] text-muted-foreground leading-tight">
                      Precisa subir <b className="text-foreground">{pct(r.recovery)}</b> para voltar ao topo.
                      {r.loss > 0 && <> Perda estimada de <b className="text-foreground">{formatCurrency(r.loss)}</b>, cerca de <b className="text-foreground">{r.months.toFixed(1).replace('.', ',')}</b> {r.months === 1 ? 'mês' : 'meses'} de aporte.</>}
                    </p>
                  )}
                </div>
              </div>
            ))}
            {totalLoss > 0 && (
              <p className="text-xs text-muted-foreground px-1">
                Perda estimada total: <b className="text-foreground">{formatCurrency(totalLoss)}</b>
                {config.monthly_budget > 0 && <> ({(totalLoss / config.monthly_budget).toFixed(1).replace('.', ',')} meses de aporte)</>}. É uma aproximação: supõe a posição inteira comprada no topo.
              </p>
            )}
          </div>

          {/* 2. Perguntas */}
          <div className="space-y-1.5">
            {QUESTIONS.map((q, idx) => {
              const value = answers[q.key];
              const healthy = value === q.good;
              const row = (
                <div key={q.key} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-muted/40">
                  <p className="text-xs leading-snug">{idx < 5 ? idx + 1 : 7}. {q.text}</p>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] font-bold w-7 text-right ${healthy ? 'text-emerald-600' : 'text-red-500'}`}>{value ? 'Sim' : 'Não'}</span>
                    <Switch checked={value} onCheckedChange={v => setAnswers(prev => ({ ...prev, [q.key]: v }))} />
                  </div>
                </div>
              );
              // A pergunta 6 é calculada pelo app e entra antes da 7.
              if (idx !== 5) return row;
              return [
                <div key="band" className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5">
                  <p className="text-xs leading-snug">6. Alguma classe saiu da banda? <span className="text-muted-foreground">(calculado)</span></p>
                  <span className={`text-[10px] font-bold ${state.bandBroken ? 'text-red-500' : 'text-emerald-600'}`}>{state.bandBroken ? 'Sim' : 'Não'}</span>
                </div>,
                row,
              ];
            })}
          </div>

          {/* 3. Decisão */}
          <div className={`rounded-xl border p-4 ${DECISION_CLS[decision.kind]}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Decisão do protocolo</p>
            <p className="text-lg font-bold">{decision.title}</p>
            <p className="text-sm">{decision.text}</p>
          </div>

          <Input value={note} onChange={e => setNote(e.target.value)} placeholder="Observação (opcional): o que aconteceu, o que você pensou" />
          <Button onClick={handleRegister} disabled={saving} className="w-full gradient-finance text-white">
            {saving ? 'Registrando...' : 'Registrar no histórico'}
          </Button>

          {/* Histórico */}
          {config.alert_log.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Últimos alertas</p>
              {config.alert_log.slice(0, 5).map((e, i) => (
                <div key={i} className="text-[11px] rounded-lg border border-border px-3 py-2">
                  <p className="font-semibold">
                    {format(parseISO(e.date), 'dd/MM/yyyy')} · {LEVEL_UI[e.worst]?.label ?? e.worst} · {e.decision}
                  </p>
                  <p className="text-muted-foreground">{e.text}{e.note ? ` — ${e.note}` : ''}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
