-- Élan (coach-pro) : liaison entre les téléphones d'un coach et de ses élèves.
--
-- Ce que ce schéma garde : des enregistrements CHIFFRÉS par les téléphones (illisibles ici), des empreintes de jetons,
-- des clés enveloppées par un secret que le serveur n'a pas, et des compteurs. Ni prénom, ni e-mail, ni santé en clair.
--
-- Objets isolés : schéma privé `coachpro_sync` (non exposé par l'API) et UNE fonction `public.coachpro_sync(op, a)`,
-- réservée au rôle service_role (clé secrète du projet, côté fonction Edge). Rien d'autre n'est touché.
-- Rejouable : tout est « if not exists » ou « or replace ».

create schema if not exists coachpro_sync;
revoke all on schema coachpro_sync from public, anon, authenticated;

-- Secret de la base (empreintes des identifiants, faux sels) : né ici, il n'en sort jamais.
create table if not exists coachpro_sync.secret (
  one boolean primary key default true check (one),
  key bytea not null
);
insert into coachpro_sync.secret (key) values (extensions.gen_random_bytes(32)) on conflict do nothing;

-- Espaces : « prive » (une personne, tous ses appareils) ou « suivi » (un coach et un élève).
create table if not exists coachpro_sync.spaces (
  id uuid primary key,
  kind text not null check (kind in ('prive', 'suivi')),
  seq bigint not null default 0,          -- numéro du dernier changement
  bytes bigint not null default 0,        -- taille des enregistrements
  fbytes bigint not null default 0,       -- taille des fichiers (notes vocales, photos)
  made_by uuid,
  created_at timestamptz not null default now(),
  at timestamptz not null default now()
);

create table if not exists coachpro_sync.accounts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('coach', 'eleve')),
  space uuid not null references coachpro_sync.spaces (id),
  login text unique,                      -- empreinte de l'identifiant (jamais l'e-mail) ; null : compte sans mot de passe
  kdf jsonb,                              -- réglages de dérivation du mot de passe (sel, tours)
  auth text,                              -- empreinte de la clé de connexion dérivée du mot de passe
  wrap text,                              -- clé de la personne, enveloppée par son mot de passe
  rec_auth text unique,                   -- idem avec son code de secours
  rec_wrap text,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);

-- Ce compte était entré avec le lien d'un élève, qui ne l'a pas reconnu : le suivi dont il est dehors. Son appareil l'apprend, et l'efface.
alter table coachpro_sync.accounts add column if not exists cut uuid;

create table if not exists coachpro_sync.devices (
  id uuid primary key default gen_random_uuid(),
  account uuid not null references coachpro_sync.accounts (id) on delete cascade,
  token text not null unique,             -- empreinte SHA-256 du jeton de l'appareil
  label text not null default '',         -- « iPhone », « Ordinateur » (jamais un nom)
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index if not exists coachpro_sync_devices_account on coachpro_sync.devices (account);

create table if not exists coachpro_sync.members (
  space uuid not null references coachpro_sync.spaces (id) on delete cascade,
  account uuid not null references coachpro_sync.accounts (id) on delete cascade,
  role text not null check (role in ('coach', 'eleve')),
  joined_at timestamptz not null default now(),
  primary key (space, account)
);
create index if not exists coachpro_sync_members_account on coachpro_sync.members (account);

create table if not exists coachpro_sync.records (
  space uuid not null references coachpro_sync.spaces (id) on delete cascade,
  id text not null,                       -- identifiant opaque (empreinte à clé, faite par le téléphone)
  ver integer not null,
  seq bigint not null,
  del boolean not null default false,
  body text not null default '',          -- chiffré par le téléphone
  primary key (space, id)
);
create unique index if not exists coachpro_sync_records_seq on coachpro_sync.records (space, seq);

-- Liens d'invitation : empreinte du jeton de porte, et la clé de l'espace scellée par le secret du lien.
create table if not exists coachpro_sync.links (
  door text primary key,
  space uuid not null references coachpro_sync.spaces (id) on delete cascade,
  sealed text not null,
  made_by uuid,
  created_at timestamptz not null default now(),
  until timestamptz not null,
  opened integer not null default 0,
  opened_at timestamptz
);
create index if not exists coachpro_sync_links_space on coachpro_sync.links (space);
-- Lien refait exprès par le coach pour un élève déjà là (téléphone changé) : il ouvre même un suivi protégé, le temps de s'installer.
alter table coachpro_sync.links add column if not exists again boolean not null default false;

-- Passages d'un navigateur à l'icône de l'écran d'accueil (même personne) : usage unique, vie courte.
create table if not exists coachpro_sync.passes (
  pass text primary key,
  account uuid not null references coachpro_sync.accounts (id) on delete cascade,
  sealed text not null,
  until timestamptz not null,
  used text                               -- empreinte du jeton de l'appareil qui l'a pris (lui seul peut le relire)
);
create index if not exists coachpro_sync_passes_account on coachpro_sync.passes (account);

-- Essais de connexion ratés (par identifiant).
create table if not exists coachpro_sync.tries (
  k text primary key,
  n integer not null default 0,
  until timestamptz not null
);

-- Fichiers chiffrés (le contenu est dans le stockage privé du projet).
create table if not exists coachpro_sync.files (
  space uuid not null references coachpro_sync.spaces (id) on delete cascade,
  id text not null,
  bytes integer not null check (bytes >= 0),
  created_at timestamptz not null default now(),
  primary key (space, id)
);

-- Notifications : l'adresse push d'un appareil. Les textes, chiffrés pour lui, ne sont pas gardés.
create table if not exists coachpro_sync.pushes (
  device uuid primary key references coachpro_sync.devices (id) on delete cascade,
  endpoint text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  status integer,
  fails integer not null default 0
);

do $$
declare t text;
begin
  foreach t in array array['secret', 'spaces', 'accounts', 'devices', 'members', 'records', 'links', 'passes', 'tries', 'files', 'pushes'] loop
    execute format('alter table coachpro_sync.%I enable row level security', t);
    execute format('revoke all on table coachpro_sync.%I from public, anon, authenticated', t);
  end loop;
end $$;

/* ---------- Aides ---------- */

create or replace function coachpro_sync.hash_login(p text) returns text
language sql stable set search_path = '' as $$
  select encode(extensions.hmac(convert_to('login:' || p, 'UTF8'), (select key from coachpro_sync.secret), 'sha256'), 'hex')
$$;

-- L'appareil d'un jeton (empreinte), ou null. Marque sa visite, au plus une fois toutes les 5 minutes.
create or replace function coachpro_sync.device_of(p_token text) returns coachpro_sync.devices
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into d from coachpro_sync.devices where token = p_token;
  if not found then return null; end if;
  if d.seen_at < now() - interval '5 minutes' then
    update coachpro_sync.devices set seen_at = now() where id = d.id;
    update coachpro_sync.accounts set seen_at = now() where id = d.account;
  end if;
  return d;
end $$;

create or replace function coachpro_sync.new_device(p_account uuid, p_token text, p_label text) returns uuid
language plpgsql volatile set search_path = '' as $$
declare v uuid;
begin
  -- Même jeton pour la même personne (réponse perdue en route) : c'est le même appareil.
  insert into coachpro_sync.devices as x (account, token, label) values (p_account, p_token, left(coalesce(p_label, ''), 40))
    on conflict (token) do update set seen_at = now() where x.account = excluded.account returning id into v;
  if v is null then raise exception 'token'; end if;
  -- 12 appareils au plus : au-delà, le plus longtemps absent s'efface.
  delete from coachpro_sync.devices where id in (select id from coachpro_sync.devices where account = p_account order by seen_at desc, created_at desc offset 12);
  return v;
end $$;

-- Plafonds : protègent la facture et les autres apps du projet.
create or replace function coachpro_sync.full_house() returns boolean
language sql stable set search_path = '' as $$
  select (select count(*) from coachpro_sync.accounts) >= 20000
      or (select count(*) from coachpro_sync.accounts where created_at > now() - interval '1 day') >= 600
      or (select coalesce(sum(bytes), 0) from coachpro_sync.spaces) >= 2.5e9
$$;

/* ---------- Comptes ---------- */

create or replace function coachpro_sync.op_new_account(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare v_acc uuid; v_dev uuid; v_space uuid := (a ->> 'space')::uuid; v_login text := null;
begin
  if a ->> 'kind' not in ('coach', 'eleve') or a ->> 'token' !~ '^[0-9a-f]{64}$' then return '{"error":"bad_request"}'; end if;
  -- Même demande reçue deux fois (réponse perdue en route) : le compte existe déjà, on le rend.
  select d.account, d.id into v_acc, v_dev from coachpro_sync.devices d join coachpro_sync.accounts c on c.id = d.account
    where d.token = a ->> 'token' and c.space = v_space;
  if found then return jsonb_build_object('account', v_acc, 'device', v_dev, 'space', v_space); end if;
  if coachpro_sync.full_house() then return '{"error":"full"}'; end if;
  if a ? 'login' then
    if a ->> 'auth' !~ '^[0-9a-f]{64}$' or a -> 'kdf' is null or coalesce(a ->> 'wrap', '') = '' then return '{"error":"bad_request"}'; end if;
    v_login := coachpro_sync.hash_login(a ->> 'login');
    if exists (select 1 from coachpro_sync.accounts where login = v_login) then return '{"error":"login_taken"}'; end if;
  end if;
  if exists (select 1 from coachpro_sync.spaces where id = v_space) then return '{"error":"bad_request"}'; end if;
  insert into coachpro_sync.spaces (id, kind) values (v_space, 'prive');
  begin
    insert into coachpro_sync.accounts (kind, space, login, kdf, auth, wrap, rec_auth, rec_wrap)
      values (a ->> 'kind', v_space, v_login, case when v_login is null then null else a -> 'kdf' end, case when v_login is null then null else a ->> 'auth' end,
              case when v_login is null then null else a ->> 'wrap' end, a ->> 'rec_auth', a ->> 'rec_wrap')
      returning id into v_acc;
  exception when unique_violation then
    return '{"error":"login_taken"}';
  end;
  update coachpro_sync.spaces set made_by = v_acc where id = v_space;
  insert into coachpro_sync.members (space, account, role) values (v_space, v_acc, a ->> 'kind');
  v_dev := coachpro_sync.new_device(v_acc, a ->> 'token', a ->> 'label');
  -- Ménage au passage : liens, passages et essais périmés.
  delete from coachpro_sync.links where until < now() - interval '1 day';
  delete from coachpro_sync.passes where until < now();
  delete from coachpro_sync.tries where until < now() - interval '1 day';
  return jsonb_build_object('account', v_acc, 'device', v_dev, 'space', v_space);
end $$;

-- Réglages de dérivation d'un identifiant. Inconnu : de faux réglages, toujours les mêmes (on ne révèle pas qui a un compte).
create or replace function coachpro_sync.op_login_params(a jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v jsonb;
begin
  select kdf into v from coachpro_sync.accounts where login = coachpro_sync.hash_login(a ->> 'login');
  if v is null then
    v := jsonb_build_object('v', 1, 'iter', 600000, 'salt', rtrim(translate(encode(substring(extensions.hmac(convert_to('sel:' || (a ->> 'login'), 'UTF8'), (select key from coachpro_sync.secret), 'sha256') from 1 for 16), 'base64'), '+/', '-_'), '='));
  end if;
  return jsonb_build_object('kdf', v);
end $$;

create or replace function coachpro_sync.op_login(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare v_login text := coachpro_sync.hash_login(a ->> 'login'); c coachpro_sync.accounts; tr coachpro_sync.tries; v_dev uuid; v_key text := 'login:' || left(v_login, 32);
begin
  if a ->> 'token' !~ '^[0-9a-f]{64}$' or a ->> 'auth' !~ '^[0-9a-f]{64}$' then return '{"error":"bad_request"}'; end if;
  select * into tr from coachpro_sync.tries where k = v_key;
  if found and tr.until > now() and tr.n >= 10 then return jsonb_build_object('error', 'slow', 'wait', ceil(extract(epoch from tr.until - now()))); end if;
  select * into c from coachpro_sync.accounts where login = v_login;
  if not found or c.auth is distinct from (a ->> 'auth') then
    insert into coachpro_sync.tries as t (k, n, until) values (v_key, 1, now() + interval '15 minutes')
      on conflict (k) do update set n = case when t.until < now() then 1 else t.n + 1 end, until = now() + interval '15 minutes';
    return '{"error":"login"}';
  end if;
  delete from coachpro_sync.tries where k = v_key;
  v_dev := coachpro_sync.new_device(c.id, a ->> 'token', a ->> 'label');
  update coachpro_sync.accounts set seen_at = now() where id = c.id;
  return jsonb_build_object('account', c.id, 'kind', c.kind, 'device', v_dev, 'space', c.space, 'wrap', c.wrap);
end $$;

create or replace function coachpro_sync.op_recover(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare c coachpro_sync.accounts; v_dev uuid;
begin
  if a ->> 'token' !~ '^[0-9a-f]{64}$' or a ->> 'rec' !~ '^[0-9a-f]{64}$' then return '{"error":"bad_request"}'; end if;
  select * into c from coachpro_sync.accounts where rec_auth = a ->> 'rec';
  if not found then return '{"error":"login"}'; end if;
  v_dev := coachpro_sync.new_device(c.id, a ->> 'token', a ->> 'label');
  return jsonb_build_object('account', c.id, 'kind', c.kind, 'device', v_dev, 'space', c.space, 'wrap', c.rec_wrap);
end $$;

-- E-mail et mot de passe posés ou changés depuis un appareil connecté (il a la clé : il l'enveloppe de nouveau).
create or replace function coachpro_sync.op_set_password(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v_login text;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if coalesce(a ->> 'login', '') = '' or a ->> 'auth' !~ '^[0-9a-f]{64}$' or a -> 'kdf' is null or coalesce(a ->> 'wrap', '') = '' then return '{"error":"bad_request"}'; end if;
  v_login := coachpro_sync.hash_login(a ->> 'login');
  begin
    update coachpro_sync.accounts set login = v_login, kdf = a -> 'kdf', auth = a ->> 'auth', wrap = a ->> 'wrap' where id = d.account;
  exception when unique_violation then
    return '{"error":"login_taken"}';
  end;
  return '{"ok":true}';
end $$;

create or replace function coachpro_sync.op_set_recovery(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't');
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if a ->> 'rec_auth' !~ '^[0-9a-f]{64}$' or coalesce(a ->> 'rec_wrap', '') = '' then return '{"error":"bad_request"}'; end if;
  update coachpro_sync.accounts set rec_auth = a ->> 'rec_auth', rec_wrap = a ->> 'rec_wrap' where id = d.account;
  return '{"ok":true}';
end $$;

-- Qui d'autre est entré par un lien dans ce suivi APRÈS cette personne : son appareil et l'heure, le dernier d'abord. Quelqu'un
-- entré après l'élève ne la voit donc pas, et ne peut pas la couper.
create or replace function coachpro_sync.guests(v_space uuid, v_account uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', floor(extract(epoch from o.joined_at) * 1000)::bigint,
      'on', coalesce((select x.label from coachpro_sync.devices x where x.account = o.account order by x.created_at limit 1), '')) order by o.joined_at desc), '[]')
    from coachpro_sync.members m join coachpro_sync.members o on o.space = m.space and o.role = 'eleve' and o.account <> m.account and o.joined_at >= m.joined_at
    where m.space = v_space and m.account = v_account and m.role = 'eleve'
$$;

create or replace function coachpro_sync.op_me(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); c coachpro_sync.accounts;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  select * into c from coachpro_sync.accounts where id = d.account;
  return jsonb_build_object('account', c.id, 'kind', c.kind, 'device', d.id, 'space', c.space, 'password', c.login is not null, 'recovery', c.rec_auth is not null, 'since', c.created_at,
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label, 'since', x.created_at, 'seen', x.seen_at, 'push', p.device is not null) order by x.seen_at desc), '[]')
                from coachpro_sync.devices x left join coachpro_sync.pushes p on p.device = x.id where x.account = c.id),
    'spaces', (select coalesce(jsonb_agg(jsonb_build_object('id', m.space, 'role', m.role,
                 'others', (select count(*) from coachpro_sync.members o where o.space = m.space and o.role <> m.role),
                 'guests', case when m.role = 'eleve' then coachpro_sync.guests(m.space, c.id) else '[]'::jsonb end)), '[]')
               from coachpro_sync.members m where m.account = c.id and m.space <> c.space));
end $$;

create or replace function coachpro_sync.op_drop_device(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't');
begin
  if d.id is null then return '{"error":"device"}'; end if;
  delete from coachpro_sync.devices where account = d.account and id = coalesce((a ->> 'device')::uuid, d.id);
  return '{"ok":true}';
end $$;

-- Compte effacé : son espace privé, ses appareils, ses liens. Un élève emporte aussi l'espace de suivi (ses données) ;
-- un coach en sort, et l'espace disparaît s'il n'y a plus personne. Renvoie les espaces à vider dans le stockage.
create or replace function coachpro_sync.op_delete_account(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); c coachpro_sync.accounts; v_gone uuid[];
begin
  if d.id is null then return '{"error":"device"}'; end if;
  select * into c from coachpro_sync.accounts where id = d.account;
  select coalesce(array_agg(m.space), '{}') into v_gone from coachpro_sync.members m
    where m.account = c.id and (m.space = c.space or m.role = 'eleve'
      or not exists (select 1 from coachpro_sync.members o where o.space = m.space and o.account <> c.id));
  delete from coachpro_sync.accounts where id = c.id;   -- appareils, appartenances, passages : en cascade
  delete from coachpro_sync.spaces where id = any (v_gone);
  return jsonb_build_object('ok', true, 'gone', to_jsonb(v_gone));
end $$;

/* ---------- Espaces de suivi et liens ---------- */

create or replace function coachpro_sync.op_new_space(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v uuid := (a ->> 'id')::uuid; v_by uuid;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  select made_by into v_by from coachpro_sync.spaces where id = v;
  if found then
    if v_by = d.account then return '{"ok":true}'; end if;  -- déjà créé par cette personne (réponse perdue en route)
    return '{"error":"bad_request"}';
  end if;
  if (select count(*) from coachpro_sync.spaces where made_by = d.account) >= 500 then return '{"error":"full"}'; end if;
  insert into coachpro_sync.spaces (id, kind, made_by) values (v, 'suivi', d.account);
  insert into coachpro_sync.members (space, account, role) values (v, d.account, 'coach');
  return '{"ok":true}';
end $$;

create or replace function coachpro_sync.op_leave_space(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v uuid := (a ->> 'id')::uuid; v_gone uuid[] := '{}';
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if exists (select 1 from coachpro_sync.accounts where id = d.account and space = v) then return '{"error":"bad_request"}'; end if;
  delete from coachpro_sync.members where space = v and account = d.account;
  if found and not exists (select 1 from coachpro_sync.members where space = v) then
    delete from coachpro_sync.spaces where id = v;
    v_gone := array[v];
  end if;
  return jsonb_build_object('ok', true, 'gone', to_jsonb(v_gone));
end $$;

-- Un lien par espace : en refaire un ferme l'ancien.
create or replace function coachpro_sync.op_new_link(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v uuid := (a ->> 'id')::uuid;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if a ->> 'door' !~ '^[0-9a-f]{64}$' or coalesce(a ->> 'sealed', '') = '' or length(a ->> 'sealed') > 60000 then return '{"error":"bad_request"}'; end if;
  if not exists (select 1 from coachpro_sync.members where space = v and account = d.account and role = 'coach') then return '{"error":"space"}'; end if;
  delete from coachpro_sync.links where space = v and door <> a ->> 'door';
  insert into coachpro_sync.links as l (door, space, sealed, made_by, until, again)
    values (a ->> 'door', v, a ->> 'sealed', d.account, now() + interval '45 days', coalesce((a ->> 'again')::boolean, false))
    on conflict (door) do update set sealed = excluded.sealed, until = greatest(l.until, now() + interval '7 days') where l.space = excluded.space;
  return '{"ok":true}';
end $$;

create or replace function coachpro_sync.op_drop_link(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v uuid := (a ->> 'id')::uuid;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if not exists (select 1 from coachpro_sync.members where space = v and account = d.account) then return '{"error":"space"}'; end if;
  delete from coachpro_sync.links where space = v;
  return '{"ok":true}';
end $$;

-- « Ce n'est pas mon élève » : le coach coupe l'accès de tous ceux qui sont entrés par un lien, et ferme le lien.
create or replace function coachpro_sync.op_kick(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v uuid := (a ->> 'id')::uuid; v_n int;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if not exists (select 1 from coachpro_sync.members where space = v and account = d.account and role = 'coach') then return '{"error":"space"}'; end if;
  delete from coachpro_sync.links where space = v;
  delete from coachpro_sync.members where space = v and role = 'eleve';
  get diagnostics v_n = row_count;
  update coachpro_sync.spaces set seq = seq + 1 where id = v;   -- les téléphones coupés l'apprennent tout de suite
  return jsonb_build_object('ok', true, 'n', v_n);
end $$;

-- « Ce n'était pas moi » : l'élève coupe ceux qui sont entrés par un lien après elle, et ferme le lien.
create or replace function coachpro_sync.op_cut_others(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v uuid := (a ->> 'id')::uuid; v_at timestamptz; v_n int;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  select joined_at into v_at from coachpro_sync.members where space = v and account = d.account and role = 'eleve';
  if not found then return '{"error":"space"}'; end if;
  delete from coachpro_sync.links where space = v;
  with x as (delete from coachpro_sync.members where space = v and role = 'eleve' and account <> d.account and joined_at >= v_at returning account)
    update coachpro_sync.accounts c set cut = v from x where c.id = x.account;
  get diagnostics v_n = row_count;
  update coachpro_sync.spaces set seq = seq + 1 where id = v;   -- ses autres appareils l'apprennent tout de suite
  return jsonb_build_object('ok', true, 'n', v_n);
end $$;

-- Un suivi protégé (son élève a mis un mot de passe) ne s'ouvre plus avec le lien seul : il faut se connecter. Sauf un lien que le
-- coach vient de refaire exprès (téléphone perdu, mot de passe oublié) : une fois, puis encore une heure et deux fois de plus, le
-- temps de passer du navigateur d'une messagerie au bon.
create or replace function coachpro_sync.shut(l coachpro_sync.links) returns boolean
language sql stable set search_path = '' as $$
  select not (l.again and (l.opened = 0 or (l.opened < 3 and l.opened_at > now() - interval '1 hour')))
    and exists (select 1 from coachpro_sync.members m join coachpro_sync.accounts c on c.id = m.account
      where m.space = l.space and m.role = 'eleve' and c.login is not null)
$$;

-- Regarder un lien sans entrer : ce que le coach a scellé dedans (illisible ici), et qui y est déjà entré (l'appareil, l'heure).
create or replace function coachpro_sync.op_peek_link(a jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare l coachpro_sync.links; v_last jsonb;
begin
  select * into l from coachpro_sync.links where door = a ->> 'door' and until > now();
  if not found then return '{"error":"link"}'; end if;
  if coachpro_sync.shut(l) then return jsonb_build_object('space', l.space, 'guarded', true, 'opened', l.opened); end if;
  if l.opened > 0 then
    select jsonb_build_object('at', floor(extract(epoch from m.joined_at) * 1000)::bigint,
        'on', coalesce((select x.label from coachpro_sync.devices x where x.account = m.account order by x.created_at limit 1), '')) into v_last
      from coachpro_sync.members m where m.space = l.space and m.role = 'eleve' order by m.joined_at desc limit 1;
  end if;
  return jsonb_build_object('space', l.space, 'sealed', l.sealed, 'opened', l.opened) || coalesce(jsonb_build_object('last', v_last), '{}');
end $$;

-- Entrer par un lien : cette personne devient l'élève de l'espace. Le lien reste ouvert 14 jours pour ses autres
-- appareils (l'icône de l'écran d'accueil d'un iPhone est un navigateur à part), puis se ferme.
create or replace function coachpro_sync.op_open_link(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); l coachpro_sync.links; v_role text;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  select * into l from coachpro_sync.links where door = a ->> 'door' and until > now() for update;
  if not found then return '{"error":"link"}'; end if;
  select role into v_role from coachpro_sync.members where space = l.space and account = d.account;
  if not found then
    if coachpro_sync.shut(l) then return '{"error":"guarded"}'; end if;
    if (select count(*) from coachpro_sync.members where space = l.space) >= 12 then return '{"error":"full"}'; end if;
    v_role := 'eleve';
    insert into coachpro_sync.members (space, account, role) values (l.space, d.account, v_role);
    update coachpro_sync.accounts set cut = null where id = d.account and cut is not null;
    update coachpro_sync.links set opened = opened + 1, opened_at = now(), until = least(until, now() + interval '14 days') where door = l.door;
    -- Les appareils déjà là l'apprennent à leur écoute : « Ton suivi vient d'être ouvert ailleurs. C'était toi ? »
    update coachpro_sync.spaces set seq = seq + 1 where id = l.space;
  end if;
  return jsonb_build_object('space', l.space, 'sealed', l.sealed, 'role', v_role, 'opened', l.opened);
end $$;

/* ---------- Passage navigateur → icône (même personne) ---------- */

create or replace function coachpro_sync.op_new_pass(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't');
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if a ->> 'pass' !~ '^[0-9a-f]{64}$' or coalesce(a ->> 'sealed', '') = '' or length(a ->> 'sealed') > 4000 then return '{"error":"bad_request"}'; end if;
  insert into coachpro_sync.passes (pass, account, sealed, until)
    values (a ->> 'pass', d.account, a ->> 'sealed', now() + make_interval(mins => least(greatest(coalesce((a ->> 'mins')::int, 15), 5), 11520)))
    on conflict (pass) do nothing;
  -- Quatre au plus par personne : les plus anciens s'effacent.
  delete from coachpro_sync.passes where pass in (select pass from coachpro_sync.passes where account = d.account order by until desc offset 4);
  return '{"ok":true}';
end $$;

create or replace function coachpro_sync.op_open_pass(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare p coachpro_sync.passes; c coachpro_sync.accounts; v_dev uuid;
begin
  if a ->> 'token' !~ '^[0-9a-f]{64}$' then return '{"error":"bad_request"}'; end if;
  -- Usage unique : pris par un appareil, un passage n'est plus relisible que par lui (réponse perdue en route), 10 minutes.
  select * into p from coachpro_sync.passes where pass = a ->> 'pass' and until > now() for update;
  if not found or (p.used is not null and p.used <> a ->> 'token') then return '{"error":"pass"}'; end if;
  if p.used is null then update coachpro_sync.passes set used = a ->> 'token', until = least(until, now() + interval '10 minutes') where pass = p.pass; end if;
  select * into c from coachpro_sync.accounts where id = p.account;
  v_dev := coachpro_sync.new_device(c.id, a ->> 'token', a ->> 'label');
  return jsonb_build_object('account', c.id, 'kind', c.kind, 'device', v_dev, 'space', c.space, 'sealed', p.sealed);
end $$;

/* ---------- Enregistrements ---------- */

-- Envoi : chaque enregistrement dit la version qu'il remplace (`v`, 0 s'il est neuf). Version dépassée : rien n'est
-- écrit pour lui, et la version du serveur revient tout de suite pour être fusionnée par le téléphone.
create or replace function coachpro_sync.op_push(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v_space uuid := (a ->> 's')::uuid;
  s coachpro_sync.spaces; it jsonb; r coachpro_sync.records; v_out jsonb := '[]'; v_seq bigint; v_bytes bigint; v_body text; v_del boolean; v_had boolean;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if jsonb_typeof(a -> 'r') is distinct from 'array' or jsonb_array_length(a -> 'r') > 300 then return '{"error":"bad_request"}'; end if;
  if not exists (select 1 from coachpro_sync.members where space = v_space and account = d.account) then return '{"error":"space"}'; end if;
  select * into s from coachpro_sync.spaces where id = v_space for update;   -- une écriture à la fois par espace
  if not found then return '{"error":"space"}'; end if;
  v_seq := s.seq; v_bytes := s.bytes;
  for it in select value from jsonb_array_elements(a -> 'r') loop
    v_del := coalesce((it ->> 'd')::boolean, false);
    v_body := case when v_del then '' else coalesce(it ->> 'b', '') end;
    if coalesce(it ->> 'i', '') !~ '^[A-Za-z0-9_-]{16,64}$' or length(v_body) > 700000 or (not v_del and v_body = '') then return '{"error":"bad_request"}'; end if;
    select * into r from coachpro_sync.records where space = v_space and id = it ->> 'i';
    v_had := found;
    if coalesce(case when v_had then r.ver end, 0) <> coalesce((it ->> 'v')::int, 0) then
      v_out := v_out || jsonb_build_array(case when v_had then jsonb_build_object('i', r.id, 'v', r.ver, 'c', true, 'd', r.del, 'b', r.body)
                                                       else jsonb_build_object('i', it ->> 'i', 'v', 0, 'c', true, 'd', true, 'b', '') end);
      continue;
    end if;
    if v_bytes + length(v_body) - (case when v_had then length(r.body) else 0 end) > 60000000 then return '{"error":"full"}'; end if;
    v_seq := v_seq + 1;
    v_bytes := v_bytes + length(v_body) - (case when v_had then length(r.body) else 0 end);
    insert into coachpro_sync.records as x (space, id, ver, seq, del, body) values (v_space, it ->> 'i', 1, v_seq, v_del, v_body)
      on conflict (space, id) do update set ver = x.ver + 1, seq = excluded.seq, del = excluded.del, body = excluded.body;
    v_out := v_out || jsonb_build_array(jsonb_build_object('i', it ->> 'i', 'v', (case when v_had then r.ver else 0 end) + 1));
  end loop;
  if v_bytes > s.bytes and (v_bytes > 5000000 or random() < 0.02) and (select coalesce(sum(bytes), 0) from coachpro_sync.spaces) > 4e9 then
    raise exception 'coachpro_sync: full';
  end if;
  if v_seq <> s.seq then update coachpro_sync.spaces set seq = v_seq, bytes = v_bytes, at = now() where id = v_space; end if;
  return jsonb_build_object('q', v_seq, 'r', v_out);
end $$;

-- Réception : ce qui a changé depuis le numéro connu, dans l'ordre, par lots (1,2 Mo environ).
create or replace function coachpro_sync.op_pull(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); w jsonb; v_id uuid; v_q bigint; v_head bigint; v_list jsonb; v_last bigint; v_more boolean;
  v_out jsonb := '[]'; v_room bigint := 1200000; v_size bigint; v_role text; v_guest jsonb;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if jsonb_typeof(a -> 's') is distinct from 'array' or jsonb_array_length(a -> 's') > 600 then return '{"error":"bad_request"}'; end if;
  for w in select value from jsonb_array_elements(a -> 's') loop
    v_id := (w ->> 'id')::uuid; v_q := coalesce((w ->> 'q')::bigint, 0);
    select s.seq, m.role into v_head, v_role from coachpro_sync.spaces s join coachpro_sync.members m on m.space = s.id and m.account = d.account where s.id = v_id;
    if not found then
      v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 'gone', true)
        || case when exists (select 1 from coachpro_sync.accounts where id = d.account and cut = v_id) then '{"cut": true}'::jsonb else '{}'::jsonb end);
      continue;
    end if;
    if v_head <= v_q then continue; end if;
    if v_room <= 0 then v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 'q', v_q, 'more', true, 'r', '[]'::jsonb)); continue; end if;
    select coalesce(jsonb_agg(jsonb_build_object('i', x.id, 'v', x.ver, 'd', x.del, 'b', x.body) order by x.seq), '[]'), max(x.seq), coalesce(sum(length(x.body)), 0)
      into v_list, v_last, v_size
      from (select y.*, sum(length(y.body) + 80) over (order by y.seq) as run
              from (select * from coachpro_sync.records where space = v_id and seq > v_q order by seq limit 1500) y) x
      where x.run - length(x.body) - 80 < v_room;
    v_room := v_room - v_size;
    v_more := coalesce(v_last, v_head) < v_head and exists (select 1 from coachpro_sync.records where space = v_id and seq > v_last);
    -- L'élève : le dernier entré par un lien après elle, s'il y en a un.
    v_guest := case when v_role = 'eleve' then coachpro_sync.guests(v_id, d.account) -> 0 end;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 'q', case when v_more then v_last else v_head end, 'more', v_more, 'r', v_list)
      || case when v_guest is null then '{}'::jsonb else jsonb_build_object('g', v_guest) end);
  end loop;
  return jsonb_build_object('s', v_out);
end $$;

-- Attente : l'appareil est-il bien membre de ces espaces ? (Puis `op_heads`, sans jeton, que la fonction Edge relit.)
create or replace function coachpro_sync.op_watch(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't');
begin
  if d.id is null then return '{"error":"device"}'; end if;
  return jsonb_build_object('h', (select coalesce(jsonb_object_agg(s.id, s.seq), '{}') from coachpro_sync.spaces s
    join coachpro_sync.members m on m.space = s.id and m.account = d.account
    where s.id in (select (value #>> '{}')::uuid from jsonb_array_elements(a -> 's'))));
end $$;
create or replace function coachpro_sync.op_heads(a jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('h', (select coalesce(jsonb_object_agg(id, seq), '{}') from coachpro_sync.spaces
    where id in (select (value #>> '{}')::uuid from jsonb_array_elements(a -> 's'))))
$$;

/* ---------- Fichiers ---------- */

create or replace function coachpro_sync.op_file(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v uuid := (a ->> 's')::uuid; v_n int := coalesce((a ->> 'n')::int, 0); f coachpro_sync.files;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if coalesce(a ->> 'i', '') !~ '^[A-Za-z0-9_-]{16,64}$' then return '{"error":"bad_request"}'; end if;
  if not exists (select 1 from coachpro_sync.members where space = v and account = d.account) then return '{"error":"space"}'; end if;
  select * into f from coachpro_sync.files where space = v and id = a ->> 'i';
  if a ->> 'do' = 'get' then
    return case when f.id is null then '{"error":"file"}'::jsonb else jsonb_build_object('ok', true, 'n', f.bytes) end;
  elsif a ->> 'do' = 'put' then
    if v_n < 1 or v_n > 9000000 then return '{"error":"too_large"}'; end if;
    if f.id is not null then return '{"ok":true}'; end if;
    if (select fbytes from coachpro_sync.spaces where id = v) + v_n > 400000000
       or (select coalesce(sum(fbytes), 0) from coachpro_sync.spaces) + v_n > 40e9 then return '{"error":"full"}'; end if;
    insert into coachpro_sync.files (space, id, bytes) values (v, a ->> 'i', v_n) on conflict do nothing;
    if found then update coachpro_sync.spaces set fbytes = fbytes + v_n where id = v; end if;
    return '{"ok":true}';
  elsif a ->> 'do' = 'del' then
    if f.id is not null then
      delete from coachpro_sync.files where space = v and id = a ->> 'i';
      update coachpro_sync.spaces set fbytes = greatest(0, fbytes - f.bytes) where id = v;
    end if;
    return '{"ok":true}';
  end if;
  return '{"error":"bad_request"}';
end $$;

/* ---------- Notifications ---------- */

create or replace function coachpro_sync.op_push_set(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't');
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if coalesce(a ->> 'endpoint', '') = '' then delete from coachpro_sync.pushes where device = d.id; return '{"ok":true}'; end if;
  if length(a ->> 'endpoint') > 1024 then return '{"error":"bad_request"}'; end if;
  -- Même navigateur, compte d'avant : il n'y est plus. Un coach et un élève ouverts sur le même appareil (« keep ») gardent chacun le leur.
  delete from coachpro_sync.pushes where endpoint = a ->> 'endpoint' and device <> d.id
    and device::text not in (select jsonb_array_elements_text(coalesce(a -> 'keep', '[]')));
  insert into coachpro_sync.pushes (device, endpoint) values (d.id, a ->> 'endpoint')
    on conflict (device) do update set endpoint = excluded.endpoint, fails = 0, status = null;
  return jsonb_build_object('ok', true, 'device', d.id);
end $$;

-- Adresses des appareils visés, s'ils appartiennent à quelqu'un du même espace que l'envoyeur.
create or replace function coachpro_sync.op_push_to(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare d coachpro_sync.devices := coachpro_sync.device_of(a ->> 't'); v uuid := (a ->> 's')::uuid;
begin
  if d.id is null then return '{"error":"device"}'; end if;
  if not exists (select 1 from coachpro_sync.members where space = v and account = d.account) then return '{"error":"space"}'; end if;
  return jsonb_build_object('to', (select coalesce(jsonb_object_agg(p.device, p.endpoint), '{}') from coachpro_sync.pushes p
    join coachpro_sync.devices x on x.id = p.device join coachpro_sync.members m on m.account = x.account and m.space = v
    where p.device in (select (value #>> '{}')::uuid from jsonb_array_elements(a -> 'to'))));
end $$;

create or replace function coachpro_sync.op_push_done(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare it jsonb; v_st int;
begin
  for it in select value from jsonb_array_elements(a -> 'r') loop
    v_st := (it ->> 'st')::int;
    if v_st in (404, 410) then delete from coachpro_sync.pushes where device = (it ->> 'd')::uuid;   -- app supprimée ou notifications coupées
    else
      update coachpro_sync.pushes set status = v_st, sent_at = case when v_st between 200 and 299 then now() else sent_at end,
        fails = case when v_st between 200 and 299 then 0 else fails + 1 end where device = (it ->> 'd')::uuid;
    end if;
  end loop;
  return '{"ok":true}';
end $$;

-- Clé de signature des notifications (VAPID) : faite par la fonction Edge au premier besoin, gardée dans le coffre du projet.
create or replace function coachpro_sync.op_vapid(a jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare v text;
begin
  select decrypted_secret into v from vault.decrypted_secrets where name = 'coachpro_sync_vapid' limit 1;
  if v is null and a ? 'jwk' then
    begin
      perform vault.create_secret(a ->> 'jwk', 'coachpro_sync_vapid', 'Élan (coach-pro) : signature des notifications');
    exception when unique_violation then null;   -- faite au même moment par un autre appel
    end;
    select decrypted_secret into v from vault.decrypted_secrets where name = 'coachpro_sync_vapid' limit 1;
  end if;
  return jsonb_build_object('jwk', v);
end $$;

/* ---------- La seule porte d'entrée ---------- */

create or replace function public.coachpro_sync(op text, a jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  return case op
    when 'push' then coachpro_sync.op_push(a)
    when 'pull' then coachpro_sync.op_pull(a)
    when 'heads' then coachpro_sync.op_heads(a)
    when 'watch' then coachpro_sync.op_watch(a)
    when 'new_account' then coachpro_sync.op_new_account(a)
    when 'login_params' then coachpro_sync.op_login_params(a)
    when 'login' then coachpro_sync.op_login(a)
    when 'recover' then coachpro_sync.op_recover(a)
    when 'set_password' then coachpro_sync.op_set_password(a)
    when 'set_recovery' then coachpro_sync.op_set_recovery(a)
    when 'me' then coachpro_sync.op_me(a)
    when 'drop_device' then coachpro_sync.op_drop_device(a)
    when 'delete_account' then coachpro_sync.op_delete_account(a)
    when 'new_space' then coachpro_sync.op_new_space(a)
    when 'leave_space' then coachpro_sync.op_leave_space(a)
    when 'new_link' then coachpro_sync.op_new_link(a)
    when 'drop_link' then coachpro_sync.op_drop_link(a)
    when 'kick' then coachpro_sync.op_kick(a)
    when 'cut_others' then coachpro_sync.op_cut_others(a)
    when 'peek_link' then coachpro_sync.op_peek_link(a)
    when 'open_link' then coachpro_sync.op_open_link(a)
    when 'new_pass' then coachpro_sync.op_new_pass(a)
    when 'open_pass' then coachpro_sync.op_open_pass(a)
    when 'file' then coachpro_sync.op_file(a)
    when 'push_set' then coachpro_sync.op_push_set(a)
    when 'push_to' then coachpro_sync.op_push_to(a)
    when 'push_done' then coachpro_sync.op_push_done(a)
    when 'vapid' then coachpro_sync.op_vapid(a)
    else '{"error":"op"}'::jsonb
  end;
end $$;

revoke all on all functions in schema coachpro_sync from public, anon, authenticated;
revoke all on function public.coachpro_sync(text, jsonb) from public, anon, authenticated;
grant execute on function public.coachpro_sync(text, jsonb) to service_role;

comment on schema coachpro_sync is 'Élan (coach-pro) : liaison coach–élève, contenu chiffré par les téléphones';
comment on function public.coachpro_sync(text, jsonb) is 'Élan (coach-pro) : seule porte d''entrée de la liaison ; réservée au service_role';
