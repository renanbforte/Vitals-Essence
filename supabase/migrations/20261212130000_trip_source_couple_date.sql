-- Vinculo: uma viagem pode ter sido criada a partir de um encontro (Nos Dois).
alter table public.trips
  add column if not exists source_couple_date_id uuid references public.couple_dates(id) on delete set null;

create index if not exists idx_trips_source_couple_date
  on public.trips (source_couple_date_id);
