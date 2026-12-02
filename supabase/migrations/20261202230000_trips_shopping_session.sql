-- Vincula uma viagem a uma lista de compras (sessão do módulo Compras), para
-- ver/usar a lista do mercado dentro da viagem (Alimentação/Mercado).
alter table public.trips
  add column if not exists shopping_session_id uuid references public.shopping_sessions(id) on delete set null;
