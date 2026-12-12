-- Fonctions de comptage des appels d'API, atomiques grâce à INSERT … ON CONFLICT … DO UPDATE :
-- deux requêtes simultanées ne peuvent pas perdre un incrément.
-- Le jour par défaut est le jour UTC (EODHD remet son compteur à zéro à minuit GMT).

-- Ajoute p_calls appels au compteur du jour et renvoie le nouveau total.
create function public.increment_api_usage(
  p_provider text,
  p_calls    integer default 1,
  p_day      date    default (now() at time zone 'utc')::date
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
begin
  if p_calls is null or p_calls < 1 then
    raise exception 'increment_api_usage: p_calls doit être >= 1 (reçu %)', p_calls;
  end if;

  insert into public.api_usage as u (day, provider, calls, updated_at)
  values (p_day, p_provider, p_calls, now())
  on conflict (day, provider) do update
    set calls = u.calls + excluded.calls,
        updated_at = now()
  returning u.calls into v_total;

  return v_total;
end;
$$;

comment on function public.increment_api_usage(text, integer, date) is
  'Incrément atomique du compteur d''appels du jour UTC ; renvoie le nouveau total.';

-- Aligne le compteur sur la valeur réelle observée chez le fournisseur (ex. EODHD /api/user,
-- qui compte aussi les appels faits en local ou par les scripts). Le compteur ne baisse jamais.
create function public.sync_api_usage(
  p_provider       text,
  p_observed_calls integer,
  p_day            date default (now() at time zone 'utc')::date
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_total integer;
begin
  if p_observed_calls is null or p_observed_calls < 0 then
    raise exception 'sync_api_usage: p_observed_calls doit être >= 0 (reçu %)', p_observed_calls;
  end if;

  insert into public.api_usage as u (day, provider, calls, updated_at)
  values (p_day, p_provider, p_observed_calls, now())
  on conflict (day, provider) do update
    set calls = greatest(u.calls, excluded.calls),
        updated_at = now()
  returning u.calls into v_total;

  return v_total;
end;
$$;

comment on function public.sync_api_usage(text, integer, date) is
  'Aligne le compteur du jour UTC sur la valeur observée chez le fournisseur (jamais à la baisse).';

-- Exécution réservée au serveur (service_role).
revoke execute on function public.increment_api_usage(text, integer, date) from public, anon, authenticated;
revoke execute on function public.sync_api_usage(text, integer, date)      from public, anon, authenticated;
grant  execute on function public.increment_api_usage(text, integer, date) to service_role;
grant  execute on function public.sync_api_usage(text, integer, date)      to service_role;
