-- ============================================================================
-- Estratégia de investimento (aba Investir)
-- ----------------------------------------------------------------------------
-- 1) Cada investimento ganha uma "classe da estratégia" (reserva, ações Brasil,
--    FIIs, caixa, internacional, cripto...), usada para comparar a carteira com
--    a alocação-alvo.
-- 2) Uma tabela guarda a estratégia de cada pessoa: modelo de carteira, aporte
--    mensal, meses de reserva, banda de rebalanceamento, meta de renda e o
--    histórico dos alertas de planejamento.
-- Tudo é aditivo: não altera nenhum dado nem coluna existente.
-- ============================================================================

alter table public.investments
  add column if not exists strategy_class text; -- reserva | acoes_br | fiis | caixa | rf_dinamica | multimercado | internacional | cripto

create table if not exists public.investment_strategy (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  model             text    not null default 'A',     -- A = ARCA | B = Carteira de Valorização | P = personalizado
  monthly_budget    numeric not null default 0,       -- quanto sai por mês para investimentos
  reserve_months    integer not null default 6,       -- meses de custo de vida na reserva
  monthly_cost      numeric,                          -- custo de vida fixado; null = média calculada do Fluxo
  custom_targets    jsonb   not null default '{}'::jsonb, -- pesos do modelo P: { "acoes_br": 0.25, ... }
  band_min_mult     numeric not null default 0.4,     -- banda mínima = peso-alvo x este fator
  band_max_mult     numeric not null default 1.6,     -- banda máxima = peso-alvo x este fator
  crypto_cap        numeric not null default 0.05,    -- teto de cripto na carteira
  desired_income    numeric not null default 0,       -- renda mensal desejada (define a meta final)
  salary_multiplier integer not null default 300,     -- regra dos "300 salários"
  alert_log         jsonb   not null default '[]'::jsonb, -- histórico dos alertas de planejamento
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.investment_strategy enable row level security;

-- Cada pessoa só enxerga e mexe na própria estratégia.
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'investment_strategy' and policyname = 'own_strategy_select') then
    create policy own_strategy_select on public.investment_strategy for select using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'investment_strategy' and policyname = 'own_strategy_insert') then
    create policy own_strategy_insert on public.investment_strategy for insert with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'investment_strategy' and policyname = 'own_strategy_update') then
    create policy own_strategy_update on public.investment_strategy for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'investment_strategy' and policyname = 'own_strategy_delete') then
    create policy own_strategy_delete on public.investment_strategy for delete using (auth.uid() = user_id);
  end if;
end $$;
