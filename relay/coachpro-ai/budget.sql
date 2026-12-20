-- Plafond mensuel de dépense de l'IA des démos (relais coachpro-ai). Objets isolés et préfixés : rien d'autre n'est touché.
-- Le compteur vit dans un schéma privé (non exposé par l'API) ; seule la fonction public.coachpro_ai_spend y accède,
-- et seul le rôle service_role (clé secrète du projet, côté relais) peut l'appeler.

create schema if not exists coachpro_ai;
revoke all on schema coachpro_ai from public, anon, authenticated;

create table if not exists coachpro_ai.spend (
  month text primary key check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  usd numeric(12, 6) not null default 0 check (usd >= 0),
  calls integer not null default 0 check (calls >= 0),
  updated_at timestamptz not null default now()
);
alter table coachpro_ai.spend enable row level security;
revoke all on table coachpro_ai.spend from public, anon, authenticated;

-- p_usd = 0 : lit la dépense du mois (UTC) ; p_usd > 0 : l'ajoute (10 $ au plus par appel). Renvoie le total du mois.
create or replace function public.coachpro_ai_spend(p_usd numeric default 0)
returns numeric
language sql
security definer
set search_path = ''
as $$
  insert into coachpro_ai.spend as s (month, usd, calls, updated_at)
  values (
    to_char(now() at time zone 'utc', 'YYYY-MM'),
    least(greatest(coalesce(p_usd, 0), 0), 10),
    case when coalesce(p_usd, 0) > 0 then 1 else 0 end,
    now()
  )
  on conflict (month) do update
    set usd = s.usd + excluded.usd,
        calls = s.calls + excluded.calls,
        updated_at = case when excluded.usd > 0 then now() else s.updated_at end
  returning usd;
$$;

revoke all on function public.coachpro_ai_spend(numeric) from public, anon, authenticated;
grant execute on function public.coachpro_ai_spend(numeric) to service_role;

comment on schema coachpro_ai is 'Élan (coach-pro) : compteur de dépense mensuel de l''IA des démos';
comment on function public.coachpro_ai_spend(numeric) is 'Élan (coach-pro) : lit (0) ou ajoute une dépense IA du mois ; réservé au service_role';
