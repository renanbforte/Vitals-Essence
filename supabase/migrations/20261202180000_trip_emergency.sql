-- Locais de emergência da viagem (hospitais, farmácias, pronto-socorro,
-- contatos) com telefone e endereço, para acesso rápido.
create table if not exists public.trip_emergency (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null,
  name text,
  kind text,
  phone text,
  address text,
  notes text,
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.trip_emergency enable row level security;

-- Mesmo controle de acesso das outras tabelas de viagem (dono + convidados).
create policy "Trip access for emergency" on public.trip_emergency
  for all using (has_trip_access(trip_id)) with check (has_trip_access(trip_id));
