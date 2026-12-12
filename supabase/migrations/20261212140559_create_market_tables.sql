-- Tables de données de marché : valeurs, historique quotidien, cache des cours, consommation d'API.
--
-- Accès : uniquement côté serveur avec la clé secrète (rôle service_role, qui contourne la RLS).
-- La RLS est activée sur toutes les tables SANS aucune politique : les rôles anon et authenticated
-- n'y ont donc aucun accès. On retire en plus leurs droits (défense en profondeur), car Supabase
-- accorde par défaut des droits à anon/authenticated sur toute nouvelle table du schéma public.

-- ---------------------------------------------------------------------------
-- securities : référentiel des valeurs suivies
-- ---------------------------------------------------------------------------
create table public.securities (
  ticker    text primary key,
  isin      text not null unique,
  name      text not null,
  exchange  text not null,                       -- code MIC : XPAR (Paris), XAMS (Amsterdam)
  currency  text not null default 'EUR',
  in_cac40  boolean not null default false,
  aliases   text[] not null default '{}',        -- noms alternatifs pour la recherche
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Toujours un suffixe de place (MC.PA, MT.AS) : jamais de ticker nu (homonymes américains).
  constraint securities_ticker_format check (ticker ~ '^[A-Z0-9]+\.[A-Z]{2}$'),
  constraint securities_isin_format   check (isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  constraint securities_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint securities_name_not_blank check (btrim(name) <> '')
);

comment on table public.securities is
  'Valeurs suivies (CAC 40). Ticker au format EODHD avec suffixe de place.';

-- ---------------------------------------------------------------------------
-- daily_prices : bougies quotidiennes (historique EODHD + bougies enregistrées après clôture)
-- ---------------------------------------------------------------------------
create table public.daily_prices (
  ticker          text not null references public.securities (ticker),
  date            date not null,
  open            numeric,
  high            numeric,
  low             numeric,
  close           numeric not null,
  adjusted_close  numeric,                        -- absent pour une bougie issue du cours différé
  volume          bigint,
  source          text not null,                  -- ex. 'eodhd:eod', 'eodhd:real-time'
  fetched_at      timestamptz not null default now(),

  primary key (ticker, date),
  constraint daily_prices_close_positive check (close > 0),
  constraint daily_prices_volume_positive check (volume is null or volume >= 0),
  constraint daily_prices_source_not_blank check (btrim(source) <> '')
);

comment on table public.daily_prices is
  'Historique quotidien (open/high/low/close/volume). Les performances sont calculées sur close.';

-- ---------------------------------------------------------------------------
-- quotes_cache : dernier cours différé connu par valeur
-- ---------------------------------------------------------------------------
create table public.quotes_cache (
  ticker          text primary key references public.securities (ticker),
  price           numeric not null,
  open            numeric,
  high            numeric,
  low             numeric,
  previous_close  numeric,
  change_pct      numeric,
  volume          bigint,                         -- utile pour enregistrer la bougie du jour
  quote_time      timestamptz not null,           -- heure de la cotation (horodatage EODHD)
  fetched_at      timestamptz not null default now(), -- heure de récupération
  source          text not null,

  constraint quotes_cache_price_positive check (price > 0),
  constraint quotes_cache_volume_positive check (volume is null or volume >= 0),
  constraint quotes_cache_source_not_blank check (btrim(source) <> '')
);

comment on table public.quotes_cache is
  'Cache des cours différés. La validité se juge sur quote_time (heure de cotation), pas sur fetched_at.';

-- ---------------------------------------------------------------------------
-- api_usage : appels consommés par fournisseur et par jour UTC (EODHD remet à zéro à minuit GMT)
-- ---------------------------------------------------------------------------
create table public.api_usage (
  day         date not null,                      -- jour UTC
  provider    text not null,                      -- ex. 'eodhd'
  calls       integer not null default 0,
  updated_at  timestamptz not null default now(),

  primary key (day, provider),
  constraint api_usage_calls_positive check (calls >= 0),
  constraint api_usage_provider_not_blank check (btrim(provider) <> '')
);

comment on table public.api_usage is
  'Journal des appels d''API payants par jour UTC. Mis à jour via public.increment_api_usage().';

-- ---------------------------------------------------------------------------
-- updated_at automatique sur securities
-- ---------------------------------------------------------------------------
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger securities_set_updated_at
  before update on public.securities
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Sécurité : RLS sans politique + droits réservés à service_role
-- ---------------------------------------------------------------------------
alter table public.securities   enable row level security;
alter table public.daily_prices enable row level security;
alter table public.quotes_cache enable row level security;
alter table public.api_usage    enable row level security;

revoke all on table
  public.securities, public.daily_prices, public.quotes_cache, public.api_usage
  from anon, authenticated;

grant select, insert, update, delete on table
  public.securities, public.daily_prices, public.quotes_cache, public.api_usage
  to service_role;

revoke execute on function public.set_updated_at() from public, anon, authenticated;
