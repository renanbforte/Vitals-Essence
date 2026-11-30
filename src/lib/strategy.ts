// ============================================================================
// strategy.ts  —  REGRAS DA ESTRATÉGIA DE INVESTIMENTO (funções puras)
// ----------------------------------------------------------------------------
// Tudo aqui é cálculo, sem banco e sem tela: classes da carteira, modelos de
// alocação, banda de rebalanceamento, para onde vai o aporte do mês, alerta de
// planejamento (queda → decisão) e meta final de patrimônio.
//
// Regras de origem:
//  - Reserva antes de investir; depois o aporte vai para a classe mais abaixo do
//    alvo (rebalanceamento pelos aportes, quase nunca vendendo).
//  - Modelo A = ARCA (25% por classe; cripto tirada do internacional).
//  - Modelo B = Carteira de Valorização em 7 classes.
//  - Modelo C = Global 45/45/10: 45% Brasil (renda fixa, ações, FIIs), 45%
//    exterior (S&P 500, ações, REITs) e 10% entre cripto e uma parcela livre.
//  - Banda: de 0,4x a 1,6x o peso-alvo (no ARCA, 10% a 40%); cripto com teto.
// ============================================================================
import { addMonths, format, parseISO } from 'date-fns';
import type { Investment, InvestmentInput } from '@/hooks/useInvestments';

// ---------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------
export type StrategyClassKey =
  | 'acoes_br' | 'fiis' | 'caixa' | 'rf_dinamica' | 'multimercado'
  | 'internacional' | 'sp500' | 'acoes_ext' | 'reits' | 'cripto' | 'livre';

// Onde a classe fica: Brasil, exterior ou fora dos dois blocos.
export type StrategyRegion = 'br' | 'ext' | 'outros';
export const REGION_LABELS: Record<StrategyRegion, string> = { br: 'Brasil', ext: 'Exterior', outros: 'Outros' };

// A reserva de emergência fica FORA da carteira (não entra nos pesos).
export const RESERVE_KEY = 'reserva';

export interface StrategyClassDef {
  key: StrategyClassKey;
  label: string;      // nome completo
  short: string;      // nome curto (chips)
  role: string;       // função da classe na carteira
  reference: string;  // índice usado para medir a queda no alerta
  bar: string;        // cor da barra (classe Tailwind)
  region: StrategyRegion;
}

export const STRATEGY_CLASSES: StrategyClassDef[] = [
  { key: 'caixa',         label: 'Renda fixa Brasil (caixa)', short: 'Renda fixa', role: 'Estabilidade e munição para comprar na queda', reference: 'Não deveria cair',                   bar: 'bg-emerald-500', region: 'br' },
  { key: 'acoes_br',      label: 'Ações Brasil',              short: 'Ações BR',   role: 'Crescimento; a classe que mais oscila',        reference: 'Ibovespa',                           bar: 'bg-sky-500',     region: 'br' },
  { key: 'fiis',          label: 'Fundos imobiliários',       short: 'FIIs',       role: 'Renda; costuma cair menos na crise',           reference: 'IFIX',                               bar: 'bg-amber-500',   region: 'br' },
  { key: 'rf_dinamica',   label: 'Renda fixa dinâmica',       short: 'RF din.',    role: 'IPCA+ e prefixados; oscila com os juros',      reference: 'IMA-B ou preço do título',           bar: 'bg-teal-500',    region: 'br' },
  { key: 'multimercado',  label: 'Multimercados',             short: 'Multi',      role: 'Gestão ativa em vários mercados',              reference: 'Cota do fundo ou IHFA',              bar: 'bg-fuchsia-500', region: 'br' },
  { key: 'internacional', label: 'Internacional',             short: 'Exterior',   role: 'Proteção cambial e crescimento de fora',       reference: 'S&P 500 ou índice global, em reais', bar: 'bg-indigo-500',  region: 'ext' },
  { key: 'sp500',         label: 'S&P 500',                   short: 'S&P 500',    role: 'As 500 maiores empresas dos EUA, em dólar',    reference: 'S&P 500, em reais',                  bar: 'bg-indigo-500',  region: 'ext' },
  { key: 'acoes_ext',     label: 'Ações exterior',            short: 'Ações ext.', role: 'Empresas escolhidas uma a uma lá fora',        reference: 'Índice global de ações, em reais',   bar: 'bg-violet-500',  region: 'ext' },
  { key: 'reits',         label: 'REITs',                     short: 'REITs',      role: 'Imóveis no exterior; renda em dólar',          reference: 'Índice de REITs dos EUA, em reais',  bar: 'bg-rose-500',    region: 'ext' },
  { key: 'cripto',        label: 'Cripto',                    short: 'Cripto',     role: 'Opcionalidade: fatia pequena, risco alto',     reference: 'Bitcoin ou índice de cripto',        bar: 'bg-orange-500',  region: 'outros' },
  { key: 'livre',         label: 'Parcela livre',             short: 'Livre',      role: 'A definir; fica em renda fixa até a decisão',  reference: 'Não deveria cair',                   bar: 'bg-slate-500',   region: 'outros' },
];

export const CLASS_BY_KEY = Object.fromEntries(STRATEGY_CLASSES.map(c => [c.key, c])) as Record<StrategyClassKey, StrategyClassDef>;

// Rótulo de qualquer chave (inclui a reserva), para chips e selects.
export function classLabel(key: string | null | undefined): string {
  if (!key) return '';
  if (key === RESERVE_KEY) return 'Reserva de emergência';
  return CLASS_BY_KEY[key as StrategyClassKey]?.label ?? key;
}

// Opções do select "Classe na estratégia" (reserva + classes da carteira).
export const CLASS_OPTIONS: { value: string; label: string }[] = [
  { value: RESERVE_KEY, label: 'Reserva de emergência' },
  ...STRATEGY_CLASSES.map(c => ({ value: c.key, label: c.label })),
];

// ---------------------------------------------------------------------------
// Modelos de alocação
// ---------------------------------------------------------------------------
export type StrategyModel = 'A' | 'B' | 'C' | 'P';
export type PresetModel = Exclude<StrategyModel, 'P'>;
export type Targets = Record<StrategyClassKey, number>;

const ZERO: Targets = {
  caixa: 0, acoes_br: 0, fiis: 0, rf_dinamica: 0, multimercado: 0,
  internacional: 0, sp500: 0, acoes_ext: 0, reits: 0, cripto: 0, livre: 0,
};

export const MODEL_TARGETS: Record<PresetModel, Targets> = {
  A: { ...ZERO, acoes_br: 0.25, fiis: 0.25, caixa: 0.25, internacional: 0.22, cripto: 0.03 },
  B: { ...ZERO, acoes_br: 0.15, fiis: 0.15, caixa: 0.15, rf_dinamica: 0.20, multimercado: 0.12, internacional: 0.20, cripto: 0.03 },
  // 45% Brasil + 45% exterior + 10% (cripto e parcela livre).
  C: { ...ZERO, caixa: 0.25, acoes_br: 0.10, fiis: 0.10, sp500: 0.25, acoes_ext: 0.10, reits: 0.10, cripto: 0.05, livre: 0.05 },
};

export const MODEL_LABELS: Record<StrategyModel, string> = {
  A: 'Modelo A · ARCA',
  B: 'Modelo B · Valorização',
  C: 'Modelo C · Global 45/45/10',
  P: 'Personalizado',
};

// ---------------------------------------------------------------------------
// Configuração (uma por usuário; espelha a tabela investment_strategy)
// ---------------------------------------------------------------------------
export type AlertLevel = 'none' | 'green' | 'yellow' | 'orange' | 'red';
export type AlertDecisionKind = 'corrigir' | 'esperar' | 'rebalancear' | 'manter' | 'investigar';

export interface AlertLogEntry {
  date: string;                       // ISO
  worst: AlertLevel;
  decision: AlertDecisionKind;
  text: string;
  drops: Partial<Record<StrategyClassKey, number>>; // queda informada por classe (0..1)
  note?: string;
}

export interface StrategyConfig {
  model: StrategyModel;
  monthly_budget: number;
  reserve_months: number;
  monthly_cost: number | null;        // null = usar a média do Fluxo
  custom_targets: Partial<Targets>;
  band_min_mult: number;
  band_max_mult: number;
  crypto_cap: number;
  desired_income: number;
  salary_multiplier: number;
  alert_log: AlertLogEntry[];
}

export const DEFAULT_STRATEGY: StrategyConfig = {
  model: 'A',
  monthly_budget: 0,
  reserve_months: 6,
  monthly_cost: null,
  custom_targets: {},
  band_min_mult: 0.4,
  band_max_mult: 1.6,
  crypto_cap: 0.05,
  desired_income: 0,
  salary_multiplier: 300,
  alert_log: [],
};

// Pesos-alvo em uso, conforme o modelo escolhido.
export function targetsFor(config: StrategyConfig): Targets {
  if (config.model === 'P') {
    const t = {} as Targets;
    for (const c of STRATEGY_CLASSES) t[c.key] = Number(config.custom_targets?.[c.key]) || 0;
    return t;
  }
  return MODEL_TARGETS[config.model as PresetModel] ?? MODEL_TARGETS.A;
}

// Banda de rebalanceamento da classe: [mínimo, máximo] como fração da carteira.
export function bandFor(key: StrategyClassKey, target: number, config: StrategyConfig): [number, number] {
  if (target <= 0) return [0, 0];
  // Cripto não tem piso; o teto é o maior entre o teto fixo e 1,6x o alvo
  // (com alvo de 5%, um teto de 5% dispararia o alerta a qualquer alta).
  if (key === 'cripto') return [0, Math.max(config.crypto_cap, target * config.band_max_mult)];
  return [target * config.band_min_mult, target * config.band_max_mult];
}

// ---------------------------------------------------------------------------
// Estado da carteira frente à estratégia
// ---------------------------------------------------------------------------
// "Valor atual" de um investimento = principal + rendimento (mesma regra do card).
export function investmentValue(inv: Pick<Investment, 'operating_capital' | 'current_value'>): number {
  return (Number(inv.operating_capital) || 0) + (Number(inv.current_value) || 0);
}

export type BandStatus = 'empty' | 'inside' | 'below' | 'above' | 'out_of_model' | 'unused';

export interface ClassState {
  key: StrategyClassKey;
  def: StrategyClassDef;
  target: number;      // peso-alvo (0..1)
  current: number;     // R$ hoje
  weight: number;      // peso hoje (0..1)
  min: number;
  max: number;
  status: BandStatus;
  investments: Investment[];
}

export interface StrategyState {
  monthlyCost: number;
  reserveTarget: number;
  reserveInvested: number;   // investimentos marcados como reserva
  reserveExtra: number;      // reserva do cartão "Reserva" (fora da aba Investir)
  reserveCurrent: number;
  reserveMissing: number;
  reserveProgress: number;   // 0..1
  phase: 'reserva' | 'carteira';
  classes: ClassState[];
  portfolioTotal: number;
  unclassified: Investment[];
  bandBroken: boolean;
}

export function computeStrategy(params: {
  investments: Investment[];   // só os reais devem ser passados
  config: StrategyConfig;
  monthlyCost: number;         // custo de vida já resolvido (fixo ou média do Fluxo)
  extraReserve?: number;
}): StrategyState {
  const { investments, config, monthlyCost } = params;
  const extraReserve = Math.max(0, params.extraReserve || 0);
  const targets = targetsFor(config);

  const reserveInvs = investments.filter(i => i.strategy_class === RESERVE_KEY);
  const reserveInvested = reserveInvs.reduce((s, i) => s + investmentValue(i), 0);
  const reserveTarget = Math.max(0, monthlyCost * config.reserve_months);
  const reserveCurrent = reserveInvested + extraReserve;
  const reserveMissing = Math.max(0, reserveTarget - reserveCurrent);
  const reserveProgress = reserveTarget > 0 ? Math.min(1, reserveCurrent / reserveTarget) : 1;

  const byClass = new Map<StrategyClassKey, Investment[]>();
  const unclassified: Investment[] = [];
  for (const inv of investments) {
    if (inv.strategy_class === RESERVE_KEY) continue;
    const key = inv.strategy_class as StrategyClassKey | null;
    if (key && CLASS_BY_KEY[key]) {
      byClass.set(key, [...(byClass.get(key) || []), inv]);
    } else {
      unclassified.push(inv);
    }
  }

  const portfolioTotal = STRATEGY_CLASSES.reduce(
    (s, c) => s + (byClass.get(c.key) || []).reduce((x, i) => x + investmentValue(i), 0), 0);

  const classes: ClassState[] = STRATEGY_CLASSES.map(def => {
    const invs = byClass.get(def.key) || [];
    const current = invs.reduce((s, i) => s + investmentValue(i), 0);
    const target = targets[def.key] || 0;
    const weight = portfolioTotal > 0 ? current / portfolioTotal : 0;
    const [min, max] = bandFor(def.key, target, config);
    let status: BandStatus;
    if (target <= 0) status = current > 0 ? 'out_of_model' : 'unused';
    else if (portfolioTotal <= 0) status = 'empty';
    else if (weight < min - 1e-9) status = 'below';
    else if (weight > max + 1e-9) status = 'above';
    else status = 'inside';
    return { key: def.key, def, target, current, weight, min, max, status, investments: invs };
  });

  const bandBroken = classes.some(c => c.status === 'below' || c.status === 'above' || c.status === 'out_of_model');

  return {
    monthlyCost,
    reserveTarget, reserveInvested, reserveExtra: extraReserve, reserveCurrent, reserveMissing, reserveProgress,
    phase: reserveMissing > 0.005 ? 'reserva' : 'carteira',
    classes, portfolioTotal, unclassified, bandBroken,
  };
}

// Soma por bloco (Brasil / exterior / outros): peso atual e peso-alvo.
export interface RegionTotal { region: StrategyRegion; label: string; target: number; current: number; weight: number }

export function regionTotals(state: StrategyState): RegionTotal[] {
  return (['br', 'ext', 'outros'] as StrategyRegion[]).map(region => {
    const cls = state.classes.filter(c => c.def.region === region);
    const current = cls.reduce((s, c) => s + c.current, 0);
    return {
      region,
      label: REGION_LABELS[region],
      target: cls.reduce((s, c) => s + c.target, 0),
      current,
      weight: state.portfolioTotal > 0 ? current / state.portfolioTotal : 0,
    };
  }).filter(r => r.target > 0 || r.current > 0);
}

// ---------------------------------------------------------------------------
// Aporte do mês: reserva primeiro; depois, as classes abaixo do alvo
// ---------------------------------------------------------------------------
export interface AporteSuggestion {
  toReserve: number;
  toPortfolio: number;
  perClass: Record<StrategyClassKey, number>;
}

export function distributeAporte(state: StrategyState, amount: number): AporteSuggestion {
  const total = Math.max(0, amount);
  const toReserve = Math.min(state.reserveMissing, total);
  const toPortfolio = total - toReserve;
  const after = state.portfolioTotal + toPortfolio;
  const gaps = state.classes.map(c => Math.max(0, c.target * after - c.current));
  const sumGaps = gaps.reduce((s, g) => s + g, 0);
  const perClass = {} as Record<StrategyClassKey, number>;
  state.classes.forEach((c, i) => {
    perClass[c.key] = sumGaps > 0 ? toPortfolio * gaps[i] / sumGaps : 0;
  });
  return { toReserve, toPortfolio, perClass };
}

// ---------------------------------------------------------------------------
// Alerta de planejamento
// ---------------------------------------------------------------------------
export interface AlertThreshold { yellow: number; orange: number; red: number }

// Queda do índice de referência desde o topo que acende cada nível.
// São pontos de partida; nenhum nível é ordem de venda.
export const DEFAULT_THRESHOLDS: Record<StrategyClassKey, AlertThreshold> = {
  acoes_br:      { yellow: 0.10,  orange: 0.20, red: 0.30 },
  fiis:          { yellow: 0.10,  orange: 0.15, red: 0.25 },
  caixa:         { yellow: 0.005, orange: 0.01, red: 0.02 },
  rf_dinamica:   { yellow: 0.05,  orange: 0.10, red: 0.15 },
  multimercado:  { yellow: 0.05,  orange: 0.10, red: 0.15 },
  internacional: { yellow: 0.10,  orange: 0.20, red: 0.30 },
  sp500:         { yellow: 0.10,  orange: 0.20, red: 0.30 },
  acoes_ext:     { yellow: 0.10,  orange: 0.20, red: 0.30 },
  reits:         { yellow: 0.10,  orange: 0.20, red: 0.30 },
  cripto:        { yellow: 0.30,  orange: 0.50, red: 0.70 },
  livre:         { yellow: 0.005, orange: 0.01, red: 0.02 },
};

const LEVEL_ORDER: AlertLevel[] = ['none', 'green', 'yellow', 'orange', 'red'];

export function levelFor(key: StrategyClassKey, drop: number, hasPosition: boolean): AlertLevel {
  if (!hasPosition) return 'none';
  const t = DEFAULT_THRESHOLDS[key];
  if (drop >= t.red) return 'red';
  if (drop >= t.orange) return 'orange';
  if (drop >= t.yellow) return 'yellow';
  return 'green';
}

export function worstLevel(levels: AlertLevel[]): AlertLevel {
  return levels.reduce<AlertLevel>((w, l) => (LEVEL_ORDER.indexOf(l) > LEVEL_ORDER.indexOf(w) ? l : w), 'green');
}

// Quanto precisa subir para voltar ao topo depois de cair "drop".
export function recoveryNeeded(drop: number): number {
  return drop >= 1 ? 0 : 1 / (1 - drop) - 1;
}

// Perda estimada em R$ (aproximação: supõe a posição toda comprada no topo).
export function estimatedLoss(currentValue: number, drop: number): number {
  return drop >= 1 ? 0 : currentValue * drop / (1 - drop);
}

export interface AlertAnswers {
  reserveOk: boolean;      // 1. Reserva completa e intacta?
  incomeSafe: boolean;     // 2. Renda segura pelos próximos 6 meses?
  needSoon: boolean;       // 3. Vou precisar do dinheiro em menos de 5 anos?
  emotional: boolean;      // 4. Estou com medo, ganância ou impaciência?
  thesisValid: boolean;    // 5. O motivo da compra continua válido?
  marketWide: boolean;     // 7. A queda foi geral (o índice todo caiu)?
}

export interface AlertDecision { kind: AlertDecisionKind; title: string; text: string }

// Lê as respostas na ordem: a sua vida (1-3), a emoção (4), o ativo (5),
// a banda (6, calculada) e por fim o mercado (7).
export function decideAlert(answers: AlertAnswers, worst: AlertLevel, bandBroken: boolean): AlertDecision {
  if (!answers.reserveOk || !answers.incomeSafe) {
    return { kind: 'corrigir', title: 'Corrigir', text: 'Direcionar os aportes para a reserva até recompor. Não vender em queda sem necessidade.' };
  }
  if (answers.needSoon) {
    return { kind: 'corrigir', title: 'Corrigir', text: 'O horizonte mudou. Levar aos poucos para o Caixa a parte que será usada.' };
  }
  if (answers.emotional) {
    return { kind: 'esperar', title: 'Esperar', text: 'Não decidir hoje. Reavaliar em 7 dias.' };
  }
  if (!answers.thesisValid) {
    return { kind: 'corrigir', title: 'Corrigir', text: 'Trocar o ativo dentro da mesma classe, mantendo o peso da classe.' };
  }
  if (bandBroken) {
    return { kind: 'rebalancear', title: 'Rebalancear', text: 'Obrigatório pela banda. Usar os aportes e, se não bastar, vender parte da classe acima do teto.' };
  }
  if (worst === 'green' || worst === 'none') {
    return { kind: 'manter', title: 'Manter', text: 'Nenhum gatilho de queda. Seguir a regra do aporte.' };
  }
  if (answers.marketWide) {
    return { kind: 'manter', title: 'Manter', text: 'Queda geral do mercado. Seguir aportando na classe mais abaixo do alvo e usar o Caixa em parcelas.' };
  }
  return { kind: 'investigar', title: 'Investigar', text: 'Queda concentrada. Revisar o ativo antes do próximo aporte.' };
}

// ---------------------------------------------------------------------------
// Meta final ("300 salários") e prazo
// ---------------------------------------------------------------------------
export function targetWealth(config: StrategyConfig): number {
  return Math.max(0, config.desired_income * config.salary_multiplier);
}

// Anos até a meta com aporte mensal constante e taxa REAL anual (valores de hoje).
export function yearsToTarget(current: number, monthly: number, realAnnualRate: number, target: number): number {
  if (target <= 0 || current >= target) return 0;
  const i = Math.pow(1 + realAnnualRate, 1 / 12) - 1;
  if (i <= 0) return monthly > 0 ? (target - current) / monthly / 12 : Infinity;
  const denom = current * i + monthly;
  if (denom <= 0) return Infinity;
  const n = Math.log((target * i + monthly) / denom) / Math.log(1 + i);
  return n / 12;
}

export const REAL_RATE_SCENARIOS = [
  { label: 'Pessimista', rate: 0.04 },
  { label: 'Base', rate: 0.06 },
  { label: 'Otimista', rate: 0.08 },
];

// ---------------------------------------------------------------------------
// Sugestão de classe para investimentos antigos (ainda sem classe)
// ---------------------------------------------------------------------------
export function suggestClass(inv: Pick<Investment, 'name' | 'investment_type' | 'objective' | 'asset_class' | 'indexer' | 'currency'>): string | null {
  const name = (inv.name || '').toLowerCase();
  const type = inv.investment_type || '';
  if (name.includes('reserva')) return RESERVE_KEY;
  if (type === 'Criptomoeda' || /bitcoin|btc|cripto|ether/.test(name)) return 'cripto';
  if (inv.currency && inv.currency !== 'BRL') return 'internacional';
  if (/\breit/.test(name)) return 'reits';
  if (type === 'FII' || /\bfii|imobili/.test(name)) return 'fiis';
  if (/s&p|sp500|ivvb|\bvoo\b|\bcspx\b/.test(name)) return 'sp500';
  if (/wrld|acwi|nasdaq|global|exterior|internacional|bdr/.test(name)) return 'internacional';
  if (inv.indexer === 'ipca_plus' || inv.indexer === 'prefixado') return 'rf_dinamica';
  if (inv.indexer === 'cdi_percent' || inv.indexer === 'cdi_plus' || inv.indexer === 'selic' || type === 'Renda Fixa' || type === 'Poupança') return 'caixa';
  if (type === 'Tesouro Direto') return 'rf_dinamica';
  if (type === 'Ações') return 'acoes_br';
  return null;
}

// ---------------------------------------------------------------------------
// Montagem inicial: quais investimentos criar para a estratégia existir no app
// ---------------------------------------------------------------------------
// Cada item vira um investimento REAL com aporte recorrente. Quem cria é a aba
// Investir (handleCreateInvestment), que também lança a série no Fluxo.
const NOTE = 'Criado pela estratégia. Renomeie para o produto que você escolher: o Fluxo acompanha o nome.';

const TEMPLATES: Record<string, Partial<InvestmentInput> & { name: string }> = {
  [RESERVE_KEY]: { name: 'Reserva de emergência', investment_type: 'Renda Fixa', objective: 'Segurança', asset_class: 'Renda Fixa Pós-Fixada', indexer: 'cdi_percent', indexer_value: 100, liquidity: 'Diária', ir_type: 'renda_fixa' },
  acoes_br:      { name: 'Ações Brasil (fundo de índice)', investment_type: 'Ações', objective: 'Crescimento patrimonial', ir_type: 'acoes_fii' },
  fiis:          { name: 'Fundos imobiliários (fundo de índice)', investment_type: 'FII', objective: 'Renda passiva', ir_type: 'acoes_fii' },
  caixa:         { name: 'Caixa da carteira (pós-fixado)', investment_type: 'Renda Fixa', objective: 'Segurança', asset_class: 'Renda Fixa Pós-Fixada', indexer: 'cdi_percent', indexer_value: 100, liquidity: 'Diária', ir_type: 'renda_fixa' },
  rf_dinamica:   { name: 'Renda fixa dinâmica (IPCA+ / prefixado)', investment_type: 'Tesouro Direto', objective: 'Reserva de longo prazo', ir_type: 'renda_fixa' },
  multimercado:  { name: 'Multimercados', investment_type: 'Outro', objective: 'Crescimento patrimonial', ir_type: 'renda_fixa' },
  internacional: { name: 'Internacional (fundo de índice)', investment_type: 'Ações', objective: 'Crescimento patrimonial', ir_type: 'acoes_fii' },
  sp500:         { name: 'S&P 500', investment_type: 'Ações', objective: 'Crescimento patrimonial', ir_type: 'acoes_fii' },
  acoes_ext:     { name: 'Ações exterior', investment_type: 'Ações', objective: 'Crescimento patrimonial', ir_type: 'acoes_fii' },
  reits:         { name: 'REITs', investment_type: 'FII', objective: 'Renda passiva', ir_type: 'acoes_fii' },
  livre:         { name: 'Parcela livre (a definir)', investment_type: 'Renda Fixa', objective: 'Outro', asset_class: 'Renda Fixa Pós-Fixada', indexer: 'cdi_percent', indexer_value: 100, liquidity: 'Diária', ir_type: 'renda_fixa' },
  cripto:        { name: 'Cripto (fundo de índice)', investment_type: 'Criptomoeda', objective: 'Crescimento patrimonial', ir_type: 'acoes_fii' },
};

export interface SetupItem {
  classKey: string;
  input: InvestmentInput;
  amount: number;          // aporte mensal
  months: number | null;   // null = sem prazo
  startDate: string;       // yyyy-MM-dd
}

export function buildSetupPlan(params: {
  config: StrategyConfig;
  state: StrategyState;
  investments: Investment[];   // reais
  firstDate: string;           // data do 1º aporte (yyyy-MM-dd)
}): SetupItem[] {
  const { config, state, investments, firstDate } = params;
  const budget = config.monthly_budget;
  if (budget <= 0) return [];
  const items: SetupItem[] = [];
  const round2 = (v: number) => Math.round(v * 100) / 100;

  // 1) Reserva: aporte cheio até fechar. O número de parcelas é arredondado
  //    (o rendimento cobre a pequena diferença; o cartão continua mandando o
  //    aporte para a reserva enquanto ela não fechar).
  const hasReserve = investments.some(i => i.strategy_class === RESERVE_KEY);
  let reserveMonths = 0;
  if (state.reserveMissing > 0 && !hasReserve) {
    reserveMonths = Math.max(1, Math.round(state.reserveMissing / budget));
    items.push({
      classKey: RESERVE_KEY,
      amount: budget,
      months: reserveMonths,
      startDate: firstDate,
      input: {
        ...TEMPLATES[RESERVE_KEY],
        strategy_class: RESERVE_KEY,
        is_recurring_contribution: true,
        recurring_amount: budget,
        recurrence_type: 'months',
        recurring_months: reserveMonths,
        start_date: firstDate,
        notes: NOTE,
      },
    });
  }

  // 2) Carteira: uma posição por classe do modelo, começando depois da reserva.
  const portfolioStart = format(addMonths(parseISO(firstDate), reserveMonths), 'yyyy-MM-dd');
  for (const c of state.classes) {
    if (c.target <= 0 || c.investments.length > 0) continue;
    const amount = round2(budget * c.target);
    if (amount <= 0) continue;
    items.push({
      classKey: c.key,
      amount,
      months: null,
      startDate: portfolioStart,
      input: {
        ...TEMPLATES[c.key],
        strategy_class: c.key,
        is_recurring_contribution: true,
        recurring_amount: amount,
        recurrence_type: 'months',
        recurring_months: null,
        start_date: portfolioStart,
        notes: NOTE,
      },
    });
  }
  return items;
}
