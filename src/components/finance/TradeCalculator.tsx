// ============================================================================
// TradeCalculator (Aba "Trade" do Financeiro)
// ----------------------------------------------------------------------------
// Calculadora de day trade no mini-índice: você informa quanto quer receber no
// mês e com quantos contratos opera, e ela devolve quantos pontos por dia são
// necessários, já contando taxas, margem de segurança e DARF. Mostra também o
// risco (perda máxima do dia, caixa mínimo) e a comparação entre quantidades de
// contratos. As contas ficam em src/lib/tradeCalc.ts. Os valores digitados são
// lembrados neste aparelho.
// ============================================================================
import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { CandlestickChart, ChevronDown, ChevronUp, RotateCcw, ShieldAlert, Target } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/finance';
import { CONTRACT_OPTIONS, DEFAULT_TRADE_PARAMS, computeTrade, type TradeParams } from '@/lib/tradeCalc';

const STORAGE_KEY = 'vitalis:trade-calc:v1';

const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 260, damping: 20 } },
};
const stagger = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.08 } } };

const num = (v: string) => parseFloat(v.replace(',', '.')) || 0;
const int = (v: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(v);
const dec = (v: number, d = 1) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);

// Campos da seção "Parâmetros": rótulo, chave, se é percentual e uma dica.
const PARAM_FIELDS: { key: keyof TradeParams; label: string; pct?: boolean; step: string; hint?: string }[] = [
  { key: 'daysPerMonth', label: 'Dias operados no mês', step: '1' },
  { key: 'costPerContract', label: 'Custo por contrato, por ponta (R$)', step: '0.01', hint: 'Taxas da bolsa. Conta entrada e saída: 2 pontas por dia.' },
  { key: 'safetyMargin', label: 'Margem de segurança (%)', pct: true, step: '1', hint: 'Reserva para stops e dias ruins.' },
  { key: 'darf', label: 'DARF (%)', pct: true, step: '1', hint: 'IR sobre o lucro. Em day trade a alíquota é 20%.' },
  { key: 'maxLossPoints', label: 'Limite de perda por dia (pontos)', step: '5' },
  { key: 'cashPerContract', label: 'Caixa mínimo por contrato (R$)', step: '10' },
  { key: 'pointValue', label: 'Valor do ponto por contrato (R$)', step: '0.01', hint: 'Mini-índice: R$ 0,20.' },
  { key: 'tick', label: 'Variação mínima (pontos)', step: '1', hint: 'Mini-índice: 5 pontos.' },
];

interface Saved { params: TradeParams; contracts: number }

function load(): Saved {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Saved>;
      return { params: { ...DEFAULT_TRADE_PARAMS, ...(s.params || {}) }, contracts: Number(s.contracts) > 0 ? Number(s.contracts) : 1 };
    }
  } catch { /* valores padrão */ }
  return { params: DEFAULT_TRADE_PARAMS, contracts: 1 };
}

export function TradeCalculator() {
  const initial = useMemo(load, []);
  const [params, setParams] = useState<TradeParams>(initial.params);
  const [contracts, setContracts] = useState<number>(initial.contracts);
  const [showParams, setShowParams] = useState(false);
  // Texto dos campos, separado do número, para permitir digitar "0," sem o campo "pular".
  const [text, setText] = useState<Record<string, string>>({});

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ params, contracts })); } catch { /* sem armazenamento */ }
  }, [params, contracts]);

  const result = useMemo(() => computeTrade(params, contracts), [params, contracts]);
  const table = useMemo(() => {
    const list = CONTRACT_OPTIONS.includes(contracts) ? CONTRACT_OPTIONS : [...CONTRACT_OPTIONS, contracts].sort((a, b) => a - b);
    return list.map(n => computeTrade(params, n));
  }, [params, contracts]);

  const shown = (key: string, value: number, pct = false) =>
    text[key] ?? String(pct ? Math.round(value * 10000) / 100 : value);
  const setField = (key: keyof TradeParams, raw: string, pct = false) => {
    setText(prev => ({ ...prev, [key]: raw }));
    setParams(prev => ({ ...prev, [key]: pct ? num(raw) / 100 : num(raw) }));
  };
  const reset = () => { setParams(DEFAULT_TRADE_PARAMS); setContracts(1); setText({}); };

  const customContracts = !CONTRACT_OPTIONS.includes(contracts);

  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-4">
      {/* Entradas: meta do mês e contratos */}
      <motion.div variants={fadeUp}>
        <Card>
          <CardContent className="p-5 space-y-4">
            <div>
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <CandlestickChart className="w-3.5 h-3.5" /> Calculadora de trade · mini-índice
              </p>
              <p className="text-sm text-muted-foreground mt-0.5">Quantos pontos por dia para chegar na meta do mês.</p>
            </div>

            <label className="block">
              <span className="text-xs font-semibold flex items-center gap-1.5"><Target className="w-3.5 h-3.5" /> Quanto quero receber no mês, líquido (R$)</span>
              <Input
                type="number" inputMode="decimal" step="100" min="0"
                value={shown('monthlyGoal', params.monthlyGoal)}
                onChange={e => setField('monthlyGoal', e.target.value)}
                className="h-12 text-xl font-bold tabular-nums mt-1"
              />
            </label>

            <div>
              <span className="text-xs font-semibold">Contratos</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {CONTRACT_OPTIONS.map(n => (
                  <button
                    key={n} type="button" onClick={() => { setContracts(n); setText(prev => ({ ...prev, contracts: '' })); }}
                    className={`min-w-11 h-10 px-3 rounded-xl text-sm font-bold border transition-all tabular-nums ${
                      contracts === n ? 'gradient-finance text-white border-transparent shadow' : 'bg-card border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {n}
                  </button>
                ))}
                <Input
                  type="number" inputMode="numeric" min="1" step="1" placeholder="Outro"
                  value={customContracts ? (text.contracts || String(contracts)) : (text.contracts || '')}
                  onChange={e => { setText(prev => ({ ...prev, contracts: e.target.value })); const v = Math.floor(num(e.target.value)); if (v > 0) setContracts(v); }}
                  className={`h-10 w-20 rounded-xl text-sm font-bold tabular-nums ${customContracts ? 'border-[hsl(var(--finance))]' : ''}`}
                />
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Resultado */}
      <motion.div variants={fadeUp}>
        <Card className="bg-[hsl(var(--finance-light))] border-[hsl(var(--finance))]/20">
          <CardContent className="p-5 text-center">
            {result.valid ? (
              <>
                <p className="text-xs text-muted-foreground font-medium">Você precisa fazer por dia</p>
                <p className="text-4xl font-extrabold text-[hsl(var(--finance))] tabular-nums mt-1">{int(result.pointsPerDay)} pontos</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {int(result.ticksPerDay)} {result.ticksPerDay === 1 ? 'variação' : 'variações'} de {int(params.tick)} pontos · exato: {dec(result.pointsExact)} pontos
                </p>
                <p className="text-xs text-muted-foreground mt-2">
                  com {int(contracts)} {contracts === 1 ? 'contrato' : 'contratos'}, em {int(params.daysPerMonth)} dias no mês.
                  Cada ponto vale {formatCurrency(result.valuePerPoint)}; o lucro bruto do dia precisa ser de <b className="text-foreground">{formatCurrency(result.grossDay)}</b>.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Preencha a meta, os contratos e os dias operados para ver o resultado.</p>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {result.valid && (
        <>
          {/* Como a conta fecha */}
          <motion.div variants={fadeUp}>
            <Card>
              <CardContent className="p-5 space-y-2">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Como a conta fecha no mês</p>
                {[
                  ['Meta líquida', formatCurrency(params.monthlyGoal)],
                  ['+ Taxas da bolsa', formatCurrency(result.feesMonth)],
                  ...(params.safetyMargin > 0 ? [['+ Margem de segurança', formatCurrency(result.safetyMonth)]] : []),
                  ...(params.darf > 0 ? [['+ DARF sobre o lucro', formatCurrency(result.grossMonth - params.monthlyGoal - result.feesMonth - result.safetyMonth)]] : []),
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{k}</span><span className="tabular-nums">{v}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between text-sm font-bold border-t border-border pt-2">
                  <span>Lucro bruto necessário</span><span className="tabular-nums">{formatCurrency(result.grossMonth)}</span>
                </div>
                <p className="text-[11px] text-muted-foreground pt-1">
                  Fazendo {int(result.pointsPerDay)} pontos em todos os {int(params.daysPerMonth)} dias, sobram{' '}
                  <b className="text-foreground">{formatCurrency(result.simNetMonth)}</b> no mês
                  {params.darf > 0 ? `, já com ${formatCurrency(result.simDarfMonth)} de DARF` : ''}.
                  {params.darf === 0 && ' O DARF está em 0%; em day trade a alíquota é 20% sobre o lucro.'}
                </p>
              </CardContent>
            </Card>
          </motion.div>

          {/* Risco */}
          <motion.div variants={fadeUp}>
            <Card className="border-amber-500/40 bg-amber-500/5">
              <CardContent className="p-5 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5"><ShieldAlert className="w-3.5 h-3.5" /> Risco com {int(contracts)} {contracts === 1 ? 'contrato' : 'contratos'}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[11px] text-muted-foreground">Perda de um dia no limite ({int(params.maxLossPoints)} pts)</p>
                    <p className="text-lg font-bold text-red-500 tabular-nums">{formatCurrency(result.maxLossDay)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Caixa mínimo</p>
                    <p className="text-lg font-bold tabular-nums">{formatCurrency(result.minCash)}</p>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Um dia de perda no limite consome o equivalente a <b className="text-foreground">{dec(result.lossInGoalDays)}</b> {result.lossInGoalDays === 1 ? 'dia' : 'dias'} de meta.
                  {result.pointsPerDay > 0 && ` O limite de perda é ${dec(params.maxLossPoints / result.pointsPerDay, 2)}x os pontos que você precisa ganhar por dia.`}
                </p>
              </CardContent>
            </Card>
          </motion.div>

          {/* Comparação entre quantidades de contratos */}
          <motion.div variants={fadeUp}>
            <Card>
              <CardContent className="p-0">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-5 pt-5 pb-2">Mesma meta, outras quantidades</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead>
                      <tr className="text-muted-foreground text-[10px] uppercase">
                        <th className="text-left font-semibold pl-5 pr-1 py-2">Contratos</th>
                        <th className="text-right font-semibold px-1 py-2">Pontos/dia</th>
                        <th className="hidden sm:table-cell text-right font-semibold px-2 py-2">Taxas/mês</th>
                        <th className="text-right font-semibold px-1 py-2">Perda máx./dia</th>
                        <th className="text-right font-semibold pl-1 pr-5 py-2">Caixa mín.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {table.map(r => (
                        <tr
                          key={r.contracts} onClick={() => setContracts(r.contracts)}
                          className={`border-t border-border cursor-pointer hover:bg-muted/40 ${r.contracts === contracts ? 'bg-[hsl(var(--finance))]/10 font-bold' : ''}`}
                        >
                          <td className="text-left pl-5 pr-1 py-2.5">{int(r.contracts)}</td>
                          <td className="text-right px-1 py-2.5">{int(r.pointsPerDay)}</td>
                          <td className="hidden sm:table-cell text-right px-2 py-2.5">{formatCurrency(r.feesMonth)}</td>
                          <td className="text-right px-1 py-2.5 text-red-500 whitespace-nowrap">{formatCurrency(r.maxLossDay)}</td>
                          <td className="text-right pl-1 pr-5 py-2.5 whitespace-nowrap">{formatCurrency(r.minCash)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] text-muted-foreground px-5 py-3">
                  Mais contratos pedem menos pontos por dia, mas a perda de um dia ruim cresce na mesma proporção. Toque em uma linha para escolher.
                </p>
              </CardContent>
            </Card>
          </motion.div>
        </>
      )}

      {/* Parâmetros */}
      <motion.div variants={fadeUp}>
        <Card>
          <CardContent className="p-5 space-y-3">
            <button type="button" onClick={() => setShowParams(v => !v)} className="w-full flex items-center justify-between text-xs font-bold text-muted-foreground uppercase tracking-wider">
              <span>Parâmetros</span>
              {showParams ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showParams && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  {PARAM_FIELDS.map(f => (
                    <label key={f.key} className="block">
                      <span className="text-[11px] text-muted-foreground leading-tight block min-h-7">{f.label}</span>
                      <Input
                        type="number" inputMode="decimal" step={f.step} min="0"
                        value={shown(f.key, params[f.key], f.pct)}
                        onChange={e => setField(f.key, e.target.value, f.pct)}
                        className="h-9 text-sm tabular-nums"
                      />
                      {f.hint && <span className="text-[10px] text-muted-foreground leading-tight block mt-0.5">{f.hint}</span>}
                    </label>
                  ))}
                </div>
                <Button variant="ghost" size="sm" onClick={reset} className="gap-1.5 text-xs text-muted-foreground">
                  <RotateCcw className="w-3.5 h-3.5" /> Voltar aos valores da planilha
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </motion.div>

      <p className="text-[10px] text-muted-foreground px-1">
        A calculadora só faz a conta de quanto seria preciso ganhar por dia. Ela não indica que esse resultado é alcançável e não é recomendação de operação.
      </p>
    </motion.div>
  );
}
