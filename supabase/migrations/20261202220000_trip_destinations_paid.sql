-- Permite marcar um trajeto (custo de carro) como pago, igual aos outros itens
-- de custo da viagem.
alter table public.trip_destinations
  add column if not exists paid boolean not null default false;
