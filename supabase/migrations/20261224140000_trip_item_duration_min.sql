-- Tempo de viagem quando nao se sabe o horario: duracao em minutos.
alter table public.trip_flights   add column if not exists duration_min integer;
alter table public.trip_transport add column if not exists duration_min integer;
