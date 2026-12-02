-- Destinos como "trajeto": origem → destino, com meio de transporte e tempo
-- aproximado (calculado a partir das coordenadas e da velocidade média do modo).
alter table public.trip_destinations
  add column if not exists origin text,
  add column if not exists destination text,
  add column if not exists transport_mode text,
  add column if not exists distance_km numeric,
  add column if not exists duration_min integer;
