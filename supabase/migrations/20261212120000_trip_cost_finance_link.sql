-- Vinculo entre um custo de viagem e sua saida no Financeiro.
-- A saida (financial_transactions) guarda de onde veio: tabela + id do custo.
alter table public.financial_transactions
  add column if not exists trip_source_table text,
  add column if not exists trip_source_id uuid,
  add column if not exists trip_id uuid;

create index if not exists idx_ft_trip_source
  on public.financial_transactions (trip_source_table, trip_source_id);

-- Quando um custo e apagado na viagem, apaga tambem a saida (todas as parcelas)
-- no Financeiro. Serve para exclusao manual E para cascata (ao apagar a viagem).
create or replace function public.fn_trip_cost_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.financial_transactions
  where trip_source_table = TG_TABLE_NAME
    and trip_source_id = OLD.id;
  return OLD;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'trip_expenses','trip_flights','trip_accommodations','trip_transport',
    'trip_events','trip_meals','trip_destinations'
  ] loop
    execute format('drop trigger if exists trg_trip_cost_deleted on public.%I', t);
    execute format(
      'create trigger trg_trip_cost_deleted after delete on public.%I
       for each row execute function public.fn_trip_cost_deleted()', t);
  end loop;
end $$;
