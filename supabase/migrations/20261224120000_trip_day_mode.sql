-- Viagem "sem data": planejada por DIAS (Dia 1, Dia 2...) em vez de datas reais.
-- date_mode = 'dates' (padrao) ou 'days'. duration_days = quantos dias dura.
alter table public.trips
  add column if not exists date_mode text not null default 'dates',
  add column if not exists duration_days integer;
