-- Alternativas: um item pode ser uma "opcao" (ainda nao escolhida). Opcoes nao
-- entram no custo nem na linha do tempo ate serem escolhidas.
alter table public.trip_flights        add column if not exists is_option boolean not null default false;
alter table public.trip_accommodations add column if not exists is_option boolean not null default false;
alter table public.trip_transport      add column if not exists is_option boolean not null default false;
