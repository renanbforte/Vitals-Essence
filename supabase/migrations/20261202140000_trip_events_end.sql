-- Fim do evento (Programação / Agenda), para saber a duração.
-- Texto local 'yyyy-MM-ddTHH:mm', igual ao event_date.
alter table public.trip_events
  add column if not exists event_end text;
