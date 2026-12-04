// ============================================================================
// tradeCalc.ts  —  CALCULADORA DE TRADE (mini-índice): contas puras
// ----------------------------------------------------------------------------
// Responde: "quantos pontos por dia eu preciso fazer para ter X reais líquidos
// no mês, operando N contratos?". As contas vêm da planilha "ÍNDICE" do usuário:
//
//   taxas do mês      = contratos x custo por contrato x dias x 2 (entrada e saída)
//   margem do mês     = (meta + taxas) / (1 - DARF) x margem de segurança
//   bruto do mês      = (meta + taxas + margem) / (1 - DARF)
//   bruto do dia      = bruto do mês / dias operados
//   pontos por dia    = bruto do dia / (contratos x valor do ponto)
//
// No mini-índice cada ponto vale R$ 0,20 por contrato e a cotação anda de 5 em
// 5 pontos (1 "tick" = 5 pontos = R$ 1,00 por contrato). Por isso o resultado é
// arredondado para cima no múltiplo de 5.
// É só aritmética: diz quanto é preciso fazer, não que é possível fazer.
// ============================================================================

export interface TradeParams {
  monthlyGoal: number;        // meta mensal líquida, no bolso (R$)
  daysPerMonth: number;       // dias operados no mês
  costPerContract: number;    // taxas por contrato, por ponta (R$)
  safetyMargin: number;       // margem de segurança (0..1)
  darf: number;               // alíquota de IR sobre o lucro (0..1); day trade = 0,20
  pointValue: number;         // R$ por ponto, por contrato (mini-índice = 0,20)
  tick: number;               // variação mínima da cotação, em pontos (mini-índice = 5)
  maxLossPoints: number;      // limite de perda por dia, em pontos
  cashPerContract: number;    // caixa mínimo por contrato (R$)
}

export const DEFAULT_TRADE_PARAMS: TradeParams = {
  monthlyGoal: 2000,
  daysPerMonth: 18,
  costPerContract: 0.59,
  safetyMargin: 0,
  darf: 0,
  pointValue: 0.2,
  tick: 5,
  maxLossPoints: 250,
  cashPerContract: 200,
};

// Quantidades de contratos oferecidas como atalho (as mesmas colunas da planilha).
export const CONTRACT_OPTIONS = [1, 3, 5, 10, 25, 50, 100];

export interface TradeResult {
  contracts: number;
  valuePerPoint: number;      // R$ por ponto com essa quantidade de contratos
  feesMonth: number;          // taxas no mês
  safetyMonth: number;        // margem de segurança no mês
  grossMonth: number;         // lucro bruto necessário no mês
  grossDay: number;           // lucro bruto necessário por dia
  pointsExact: number;        // pontos por dia, valor exato
  pointsPerDay: number;       // pontos por dia, arredondado para cima no tick
  ticksPerDay: number;        // o mesmo em ticks
  // Simulação: se fizer os pontos arredondados todos os dias
  simGrossDay: number;
  feesDay: number;
  simNetDay: number;          // base do DARF
  simDarfMonth: number;
  simNetMonth: number;        // o que sobra no mês
  // Risco
  minCash: number;            // caixa mínimo para essa quantidade
  maxLossDay: number;         // perda de um dia no limite, com taxas (R$)
  lossInGoalDays: number;     // quantos dias de meta um dia de perda máxima consome
  valid: boolean;
}

const up = (v: number) => Math.ceil(v - 1e-9); // arredonda para cima sem cair em erro de ponto flutuante

export function computeTrade(params: TradeParams, contracts: number): TradeResult {
  const p = params;
  const n = Math.max(0, contracts);
  const days = Math.max(0, p.daysPerMonth);
  const keep = 1 - p.darf; // fração que sobra depois do DARF
  const valuePerPoint = n * p.pointValue;
  const valid = n > 0 && days > 0 && keep > 0 && p.pointValue > 0 && p.tick > 0 && p.monthlyGoal >= 0;

  const feesDay = n * p.costPerContract * 2;
  const feesMonth = feesDay * days;
  const safetyMonth = valid ? ((p.monthlyGoal + feesMonth) / keep) * p.safetyMargin : 0;
  const grossMonth = valid ? (p.monthlyGoal + feesMonth + safetyMonth) / keep : 0;
  const grossDay = valid ? grossMonth / days : 0;
  const pointsExact = valid ? grossDay / valuePerPoint : 0;
  const ticksPerDay = valid ? up(pointsExact / p.tick) : 0;
  const pointsPerDay = ticksPerDay * p.tick;

  const simGrossDay = pointsPerDay * valuePerPoint;
  const simNetDay = simGrossDay - feesDay - simGrossDay * p.safetyMargin;
  const simDarfMonth = Math.max(0, simNetDay * days * p.darf);
  const simNetMonth = simNetDay * days - simDarfMonth;

  const maxLossDay = p.maxLossPoints * valuePerPoint + feesDay;
  const goalDay = days > 0 ? p.monthlyGoal / days : 0;
  const lossInGoalDays = goalDay > 0 ? maxLossDay / goalDay : 0;

  return {
    contracts: n, valuePerPoint, feesMonth, safetyMonth, grossMonth, grossDay,
    pointsExact, pointsPerDay, ticksPerDay,
    simGrossDay, feesDay, simNetDay, simDarfMonth, simNetMonth,
    minCash: p.cashPerContract * n, maxLossDay, lossInGoalDays, valid,
  };
}
