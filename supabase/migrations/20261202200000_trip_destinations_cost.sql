-- Custo do trajeto de carro: valor por km (ex.: R$ 1,25/km), pedágio e o total.
alter table public.trip_destinations
  add column if not exists cost_per_km numeric,
  add column if not exists toll_cost numeric,
  add column if not exists cost numeric;
