-- O app lê todos os itens de viagem ordenando por order_index; a tabela de
-- participantes da divisão de gastos não tinha essa coluna (fetch dava 400).
alter table public.trip_split_participants
  add column if not exists order_index integer not null default 0;
