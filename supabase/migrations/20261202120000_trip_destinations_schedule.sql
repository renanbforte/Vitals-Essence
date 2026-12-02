-- Horário do trajeto: a pessoa decide "sair às X" ou "chegar às X" e o app
-- calcula o outro usando o tempo estimado. Guardados como texto local
-- 'yyyy-MM-ddTHH:mm' (igual ao event_date dos eventos).
alter table public.trip_destinations
  add column if not exists depart_at text,
  add column if not exists arrive_at text;
