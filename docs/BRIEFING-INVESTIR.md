# Briefing técnico — Aba "Investir" do Vitalis Essence

> Documento para quem vai **criar/melhorar a aba de Investimentos** e embutir uma
> estratégia de investimento dentro dela. Reúne: onde está cada coisa, o modelo
> de dados, como as peças se conversam, e as **regras que NÃO podem ser quebradas**
> (bugs já corrigidos). Última atualização: 27/11/2026.

---

## 0. O essencial em 30s
- App React + Vite + TS + Tailwind + shadcn/ui + Recharts, backend **Supabase** (Postgres/RLS/Auth/Edge Functions). PWA + APK (Capacitor).
- Rodar: `npm i` e `npm run dev` → `http://localhost:8080` (config `vitalis-dev` no `.claude/launch.json`).
- Supabase project id: **`ktymjadbggzxvjbefquw`** (nome "Vitalis Essence"). Tudo com RLS por `user_id`.
- Git: `github.com/renanbforte/Vitals-Essence`, branch **main**. Push na main → GitHub Actions reconstrói o **APK** (release `android-latest`). Web via `vercel.json`.
- Rota da tela: `/financeiro` → `src/pages/Finance.tsx` (abas **Fluxo / Investir / Desempenho**).
- ⚠️ **Acesso liberado para todos** (monetização desligada): `hasModuleAccess` em `SubscriptionContext` sempre retorna `true`. Não re-gatear.

---

## 1. Mapa dos arquivos da aba Investir

### Orquestração (onde o Investir conversa com o Fluxo)
- **`src/pages/Finance.tsx`** — monta as 3 abas e contém as funções que ligam Investir↔Fluxo:
  - `scheduleAporte(name, amount, startDate, planned, {months, endDate})` → cria a saída recorrente `Aporte - {name}` no Fluxo (centro de custo "Investimentos"). `months` = parcelada; sem months + `endDate` = **contínua** (até o vencimento) ou sem fim.
  - `recordInvestmentEntry(name, amount, date, planned)` → cria a saída inicial `Investimento - {name}`.
  - `handleTogglePaid(id, paid)` → ao marcar/desmarcar um aporte como pago no Fluxo, **soma/estorna no `operating_capital`** do investimento (casa pelo nome `Aporte - {name}` ou `recurring_tx_id`).
  - `deleteAporteSeries`, `convertInvestmentTxToReal` (simulação→real), `invRefresh` (gatilho de recarga do card).

### Componentes (`src/components/finance/`)
- **`InvestTab.tsx`** — a aba Investir em si: patrimônio investido, `InvestmentCapacity`, `MarketRatesCard`, "Aportes do Mês", lista de `InvestmentCard` (reais + simulações), e embute `MetasTab`. `handleCreateInvestment` cria entrada + série de aportes + `addInvestment`. `handleUpdateInvestment` recria a série no Fluxo se o aporte mudou.
- **`InvestmentForm.tsx`** — formulário "Novo Investimento" (real x simulação; moeda estrangeira; renda fixa detalhada: indexador/IR/liquidez/vencimento/FGC; meta; aporte recorrente com prazo e parcelas).
- **`InvestmentCard.tsx`** — card de um investimento. **"Valor atual" = `operating_capital` + `current_value`** (ver invariante §3).
- **`EditInvestmentDialog.tsx`**, **`AddValueDialog.tsx`** — editar e lançar valor/rendimento.
- **`InvestmentCapacity.tsx`**, **`CurrencyHoldingsCard.tsx`** ("Minhas moedas"), **`MarketRatesCard.tsx`**, **`FixedIncomeRates.tsx`** (preview bruto→líquido).
- **`PerformanceTab.tsx`** (aba Desempenho), **`InvestmentProjectionCard.tsx`**, **`ProjectionSimulator.tsx`**, **`MetasTab.tsx`** + `GoalForm/GoalCard`.

### Hooks (`src/hooks/`)
- **`useInvestments.ts`** — CRUD da tabela `investments` (`addInvestment`, `updateInvestment`, `deleteInvestment`, `addValue`, `reorderInvestments`), `totalInvested`, listas fixas `INVESTMENT_TYPES`/`OBJECTIVES`. **Importante:** `addInvestment` só grava a linha; a série de aportes no Fluxo é criada no `InvestTab.handleCreateInvestment`.
- **`useInvestmentContributions.ts`** — aportes **NÃO pagos** por mês, por investimento, para a projeção. Casa aporte↔investimento **pelo NOME** (`Aporte - {name}`), não pela cadeia pai/filho (ver §4).
- **`useFinancialPerformance.ts`** — série mês a mês Real/Planejado (entradas, saídas, investido, acumulados). **Pagina** a leitura (§4).
- **`useFinancialFlow.ts`** — CRUD do Fluxo (`addTransaction` cria séries; `deleteTransaction` com `deleteRelated`; `togglePaid`; etc.).
- **`useMarketRates.ts`** — CDI/IPCA (Banco Central SGS: série **432** Selic meta → CDI≈Selic−0,1; série **13522** IPCA 12m) + ajuste manual, salvos em `user_market_rates`.

### Libs (`src/lib/`)
- **`fixedIncome.ts`** — `INDEXERS`, indexador→taxa bruta, líquida por IR regressivo (22,5%→15% em 6m/1a/2a/+2a).
- **`portfolioProjection.ts`** — projeção de juros compostos da carteira (mês a mês; moedas à parte).
- **`projection.ts`** — tipos/base da projeção (`TaxType`, etc.).
- **`recurrence.ts`** — materialização das recorrências contínuas (§4, tem armadilha séria).
- **`exchange.ts`** — cotações de moeda; **`finance.ts`** — `formatCurrency` etc.

---

## 2. Modelo de dados (Supabase)

### Tabela `investments` (a ficha do investimento)
Campos principais (ver `Investment` em `useInvestments.ts`):
- Identidade: `name`, `investment_type`, `objective`, `priority`, `is_simulated` (true = simulação, fora do patrimônio), `category_id`.
- **Valores**: `operating_capital` (principal/custo = soma dos aportes PAGOS), `current_value` (rendimento/lucro), `target_value` + `target_mode` (`total | fixed_monthly | fixed_yearly | pct_monthly | pct_yearly`), `tracking_mode` (`cumulative | real`).
- **Aporte recorrente**: `is_recurring_contribution`, `recurring_amount`, `recurrence_type`, `recurring_months` (null = sem prazo), `start_date`.
- **Vínculo com o Fluxo**: `recurring_tx_id` (pai da série de aportes), `entry_tx_id` (saída inicial).
- **Moeda estrangeira**: `currency` (BRL/EUR/USD…), `foreign_amount`, `exchange_rate` (o valor em R$ é a fonte de verdade; `foreign_amount` é só exibição).
- **Renda fixa**: `institution`, `asset_class`, `indexer` (`cdi_percent | cdi_plus | ipca_plus | prefixado | selic | poupanca | none`), `indexer_value`, `liquidity`, `maturity_date`, `fgc`, `ir_type` (`renda_fixa | isento | acoes_fii`).

### Tabela `financial_transactions` (Fluxo — e os aportes vivem aqui)
Campos que importam ao Investir: `type` (income/expense), `description`, `amount`, `date`, `cost_center_id` (o centro **"Investimentos"**), `paid`, `is_planned` (planejado x real), `is_recurring`, `recurrence_type`, `recurrence_interval`, `recurrence_mode` (**`continuous`** = sem fim, materializada sob demanda; **`installments`** = parcelada), `recurrence_end_date`, `parent_transaction_id` (pai da série), `installment_index/total`.
- **Convenções de descrição**: aporte recorrente = `Aporte - {nome do investimento}`; saída inicial = `Investimento - {nome}`.

### Outras tabelas relacionadas
`investment_history` (lançamentos de valor), `investment_categories`, `user_market_rates`, `cost_centers` (um chamado "Investimentos").

---

## 3. Invariantes que o código assume (não quebrar)
1. **"Valor atual" do card = `operating_capital` + `current_value`** (principal + rendimento). `totalInvested`/patrimônio = Σ desses dois, só dos investimentos **reais** (`is_simulated = false`).
2. **Aporte pago vira principal**: marcar um `Aporte - {name}` como pago no Fluxo soma `amount` ao `operating_capital`; desmarcar estorna. Por isso a projeção (`useInvestmentContributions`) só conta aportes **NÃO pagos** (o pago já virou principal — senão conta duas vezes).
3. **Moeda**: o valor em R$ (`operating_capital`/`current_value`) é a verdade; nunca recalcular por `foreign_amount × cotação`.
4. **Simulação** (`is_simulated`) não entra no patrimônio; pode virar real (`convertInvestmentTxToReal`). Projetada (`is_planned` no Fluxo) só entra nas contas conforme a visão Real/Planejado.

---

## 4. ⚠️ Armadilhas / bugs já corrigidos (NÃO regredir)
1. **Duplicação de recorrências (grave).** O FK `financial_transactions.parent_transaction_id` é **ON DELETE SET NULL**: apagar o "pai" de uma série deixa os filhos **órfãos** (parent nulo). A materialização **não pode** tratar cada órfão como série nova.
   - `src/lib/recurrence.ts` agrupa por **SÉRIE LÓGICA** (`type+description+cost_center_id+recurrence_type+recurrence_interval`), nunca reinsere uma data já existente, **pagina** a leitura e **serializa** as chamadas.
   - Há uma **trava no banco**: índice único parcial **`ux_ft_parent_date (user_id, parent_transaction_id, date) where parent_transaction_id is not null`** (migração `supabase/migrations/20261114090000_prevent_duplicate_recurrence.sql`). Mantenha. Qualquer insert de ocorrência deve respeitar isso (de-dup em JS antes de inserir).
2. **Limite de 1000 linhas do Supabase.** Toda consulta que busca "todos" os lançamentos tem que **paginar** com `.range()` (senão perde dados e, no caso da materialização, chega a duplicar). Já aplicado em `useFinancialPerformance.ts` e `recurrence.ts`.
3. **"Excluir todas" apaga a série lógica inteira.** `deleteTransaction(id, true)` em `useFinancialFlow.ts` apaga por `parent_transaction_id` **e** por conteúdo (para pegar órfãos de recorrência contínua nos meses futuros).
4. **Vínculo aporte↔investimento pelo NOME** (`Aporte - {name}`), não pela cadeia pai/filho — resistente a apagar parcelas no Fluxo. Usado em `useInvestmentContributions.ts` e `handleTogglePaid`.

---

## 5. Carteira atual cadastrada (Modelo C, desde 29/11/2026)
Histórico: em 27/11/2026 os 6 investimentos antigos e seus 97 lançamentos foram apagados e a carteira foi recriada no Modelo A (cópia em `backup.*_20261127`). Em 29/11/2026 o usuário mudou para o **Modelo C (45% Brasil, 45% exterior, 10% cripto e parcela livre)**; os valores dos aportes foram ajustados e três investimentos foram criados (cópia do estado anterior em `backup.*_20261129`).

| Investimento | Classe (`strategy_class`) | Aporte/mês | Início | Prazo |
|---|---|---|---|---|
| Reserva de emergência - C6 Limite Garantido (CDB 103% CDI) | `reserva` | R$ 4.500 | 25/12/2026 | 8 parcelas (até 25/07/2027) |
| Renda fixa Brasil - C6 Limite Garantido | `caixa` | R$ 1.125 | 25/08/2027 | sem prazo |
| Ações Brasil (escolhidas uma a uma) | `acoes_br` | R$ 450 | 25/08/2027 | sem prazo |
| Fundos imobiliários | `fiis` | R$ 450 | 25/08/2027 | sem prazo |
| S&P 500 - IBKR | `sp500` | R$ 1.125 | 25/08/2027 | sem prazo |
| Ações exterior (escolhidas uma a uma) - IBKR | `acoes_ext` | R$ 450 | 25/08/2027 | sem prazo |
| REITs - IBKR | `reits` | R$ 450 | 25/08/2027 | sem prazo |
| Cripto | `cripto` | R$ 225 | 25/08/2027 | sem prazo |
| Parcela livre - C6 Limite Garantido | `livre` | R$ 225 | 25/08/2027 | sem prazo |

Os três últimos criados (ações exterior, REITs, parcela livre) foram inseridos por SQL clonando a série "Aporte - Cripto", que o app tinha criado; os demais tiveram nome e valor atualizados nos lançamentos não pagos.

Estratégia gravada (`investment_strategy`): modelo C, aporte R$ 4.500/mês, reserva de 12 meses x R$ 3.100 fixados = R$ 37.200, renda desejada ainda não informada. O exterior é feito pela Interactive Brokers; os valores entram em reais.

---

## 6. Onde embutir a estratégia (sugestão de pontos de entrada)
- **Simulador/projeção**: `ProjectionSimulator.tsx`, `InvestmentProjectionCard.tsx`, `portfolioProjection.ts`, `MetasTab.tsx`.
- **Alocação-alvo / rebalanceamento** (novo): provável novo componente na `InvestTab` + talvez colunas em `investments` (alocação-alvo %). Lembrar da migração + RLS.
- **Regras da estratégia** (ex.: ARCA, reserva, % por classe, aportes escalonados): podem virar config do usuário (nova tabela ou campos em `config`/`profiles`) + UI na aba.
- Ao criar/alterar série de aportes, use **sempre** `scheduleAporte`/`handleCreateInvestment` (não inserir em `financial_transactions` direto) para manter o vínculo e as travas.

> Antes de mexer no schema: criar **migração** em `supabase/migrations/` e aplicar; regenerar `src/integrations/supabase/types.ts` ou usar cast pontual. Rodar `npx tsc --noEmit` antes de concluir.

---

## 7. Área de Estratégia (implementada em 27/11/2026, branch `feat/estrategia-investimentos`)

### Arquivos
- **`src/lib/strategy.ts`** — regras puras, sem banco: classes, modelos A (ARCA) e B (Carteira de Valorização), banda (0,4x a 1,6x o peso-alvo; teto de cripto), `computeStrategy` (estado da carteira), `distributeAporte` (reserva primeiro, depois a classe mais abaixo do alvo), alerta (`levelFor`, `decideAlert`), meta (`targetWealth`, `yearsToTarget`) e `buildSetupPlan` (o que criar).
- **`src/hooks/useInvestmentStrategy.ts`** — lê/grava `investment_strategy` (cast pontual: a tabela não está em `types.ts`) e `useCostOfLiving` (média das saídas reais do Fluxo, paginada, sem aportes nem centros "Investimentos"/"Reserva").
- **`src/components/finance/StrategyCard.tsx`** — cartão na `InvestTab`: fase, reserva, alocação x banda, "aportes do mês" (regra x agendado no Fluxo), folga do caixa, meta final, investimentos sem classe e o botão de montagem.
- **`StrategySettingsDialog.tsx`** (ajustes) e **`StrategyAlertDialog.tsx`** (alerta de planejamento, com histórico em `alert_log`).
- Seletor "Classe na estratégia" em `InvestmentForm` e `EditInvestmentDialog`; chip no `InvestmentCard`.

### Banco (migração `20261127150000_investment_strategy.sql`, já aplicada)
- `investments.strategy_class text` — `reserva | acoes_br | fiis | caixa | rf_dinamica | multimercado | internacional | cripto`.
- Tabela `investment_strategy` (uma linha por usuário, RLS por `user_id`): `model`, `monthly_budget`, `reserve_months`, `monthly_cost` (null = média do Fluxo), `custom_targets`, `band_min_mult`, `band_max_mult`, `crypto_cap`, `desired_income`, `salary_multiplier`, `alert_log`.

### Como se liga ao Fluxo
- **Criar**: o botão de montagem chama `handleCreateInvestment` item a item, então cada investimento nasce com a série `Aporte - {nome}` no Fluxo (parcelada para a reserva, contínua para as classes).
- **Ler**: o cartão casa os lançamentos do mês com os investimentos pelo NOME (`Aporte - {nome}` / `Investimento - {nome}`) e soma por classe; compara com o que a regra sugere.
- **Custo de vida**: vem do Fluxo (janela de 3 meses atrás a 2 à frente) e dimensiona a reserva, salvo se o usuário fixar um valor.
- **Reserva**: soma os investimentos de classe `reserva` + o total do cartão "Reserva" (`useFinancialReserve`).
- A regra do mês usa o saldo de HOJE (`operating_capital + current_value`); aporte pago no Fluxo vira principal pelo `handleTogglePaid`, que não foi alterado.

### Invariantes novos
1. A reserva (`strategy_class = 'reserva'`) fica FORA dos pesos da carteira.
2. Investimento real sem classe aparece no cartão pedindo classificação; não entra nos pesos.
3. Classe com peso-alvo zero e dinheiro dentro = "Fora do modelo" (conta como banda quebrada no alerta).
4. O cartão nunca altera lançamentos do Fluxo sozinho: só cria na montagem; ajustes mensais são manuais.

### Modelo C e blocos (29/11/2026, branch `feat/modelo-global`)
- Classes novas em `STRATEGY_CLASSES`: `sp500`, `acoes_ext`, `reits`, `livre`. Cada classe tem `region` (`br | ext | outros`); `regionTotals` soma por bloco e o cartão mostra "Brasil / Exterior / Outros" contra o alvo.
- `MODEL_TARGETS.C` = renda fixa 25, ações BR 10, FIIs 10, S&P 500 25, ações exterior 10, REITs 10, cripto 5, livre 5.
- Banda de cripto: teto = maior entre `crypto_cap` e 1,6x o alvo (com alvo de 5%, teto de 8%).
- A classe `internacional` continua existindo para os modelos A e B; no modelo C ela tem alvo zero ("Fora do modelo" se tiver dinheiro).

### Ainda não feito
- Limiares do alerta editáveis na tela (hoje fixos em `DEFAULT_THRESHOLDS`).
- Ajustar automaticamente o valor dos aportes do mês pela regra.
- Regenerar `src/integrations/supabase/types.ts` (a coluna `strategy_class` foi acrescentada à mão).
