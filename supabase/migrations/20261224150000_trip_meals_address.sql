-- Endereco do local (ex.: restaurante) em Alimentacao/Mercado.
alter table public.trip_meals add column if not exists address text;
