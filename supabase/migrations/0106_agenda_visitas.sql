-- =============================================================
-- 0106_agenda_visitas.sql — Agenda da Startip (cliente marca o próprio horário)
-- =============================================================
-- Cada mês tem sempre 4 semanas, contadas a partir da 1ª segunda-feira:
--   semana 1   → reunião (relatório com resultados + gestão comercial)
--   semanas 2/3 → gravação (conteúdo e criativo)
--   semana 4   → interna (roteiros de tráfego), fechada para o cliente
-- A semana pertence ao mês da sua segunda-feira. Quando sobra uma 5ª, fica fechada.
--
-- O cliente nunca lê tabela nenhuma: a Edge Function agenda-publica chama as
-- funções visitas_* com service role, a partir do link opaco (visitas_clientes.slug).
-- Tabelas com prefixo visitas_ porque agenda_* é o módulo antigo (arquivado).
-- Aditiva.
-- =============================================================

create table if not exists public.visitas_config (
  id                 boolean primary key default true check (id),
  horarios_reuniao   time[]  not null default '{08:30,10:20,13:30,15:20}',
  duracao_reuniao    integer not null default 100 check (duracao_reuniao between 15 and 480),
  horarios_gravacao  time[]  not null default '{09:00,14:00}',
  duracao_gravacao   integer not null default 180 check (duracao_gravacao between 15 and 600),
  antecedencia_horas integer not null default 3 check (antecedencia_horas between 0 and 72),
  grupo_chat_id      text,          -- grupo da equipe que recebe os avisos
  grupo_nome         text,
  avisar_cliente     boolean not null default false, -- também confirma no grupo do cliente
  whatsapp_contato   text,          -- número do botão "horário personalizado"
  updated_at         timestamptz not null default now()
);
insert into public.visitas_config (id) values (true) on conflict do nothing;

create table if not exists public.visitas_clientes (
  cliente_id    uuid primary key references public.clientes(id) on delete cascade,
  slug          text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  participa     boolean not null default true,
  itens         text[] check (itens <@ '{relatorio,gestao,conteudo,criativo}'::text[]), -- null = segue os serviços do cliente
  gravacoes_mes integer not null default 1 check (gravacoes_mes between 1 and 8),
  email         text,          -- último e-mail informado para o convite do Google Agenda
  created_at    timestamptz not null default now()
);

create table if not exists public.visitas_marcacoes (
  id           uuid primary key default gen_random_uuid(),
  cliente_id   uuid not null references public.clientes(id) on delete cascade,
  tipo         text not null check (tipo in ('reuniao','gravacao')),
  itens        text[] not null default '{}' check (itens <@ '{relatorio,gestao,conteudo,criativo}'::text[]),
  mes          date not null,   -- 1º dia do mês a que a semana pertence
  data         date not null,
  hora         time not null,
  duracao_min  integer not null check (duracao_min between 15 and 600),
  status       text not null default 'marcada' check (status in ('marcada','realizada','faltou','cancelada')),
  modalidade   text check (modalidade in ('online','presencial')),
  local        text,            -- link da chamada ou endereço
  contato      text,            -- quem vai participar pelo cliente
  email        text,            -- recebe o convite do Google Agenda
  google_sync  text not null default 'pendente' check (google_sync in ('pendente','ok','erro')),
  google_erro  text,
  observacao   text,            -- interna: nunca vai para o cliente
  origem       text not null default 'cliente' check (origem in ('cliente','equipe')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- Dois clientes clicando no mesmo horário: o banco aceita só um.
  constraint visitas_sem_conflito exclude using gist (
    tsrange(data + hora, data + hora + duracao_min * interval '1 minute') with &&
  ) where (status in ('marcada','realizada'))
);
create index if not exists idx_visitas_marcacoes_mes on public.visitas_marcacoes (mes, cliente_id);

create table if not exists public.visitas_bloqueios (
  id         uuid primary key default gen_random_uuid(),
  data       date not null,
  hora       time,              -- null = dia inteiro
  motivo     text,
  created_at timestamptz not null default now(),
  unique nulls not distinct (data, hora)
);

create table if not exists public.visitas_checklist (
  cliente_id   uuid not null references public.clientes(id) on delete cascade,
  mes          date not null,
  item         text not null check (item in ('relatorio','gestao','conteudo','criativo')),
  marcacao_id  uuid references public.visitas_marcacoes(id) on delete set null, -- preenchido quando veio de uma visita realizada
  feito_em     timestamptz not null default now(),
  primary key (cliente_id, mes, item)
);

-- Fila de avisos do WhatsApp: se a uazapi cair, a marcação vale e o aviso pode ser reenviado.
create table if not exists public.visitas_avisos (
  id              uuid primary key default gen_random_uuid(),
  marcacao_id     uuid not null references public.visitas_marcacoes(id) on delete cascade,
  evento          text not null check (evento in ('marcou','remarcou','cancelou')),
  quando_anterior timestamp,
  status          text not null default 'pendente' check (status in ('pendente','enviando','enviado','erro','sem_grupo')),
  erro            text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_visitas_avisos_abertos on public.visitas_avisos (created_at) where status <> 'enviado';

-- ---------- Google Agenda ----------
-- Conta Google da Startip. Guarda o refresh_token: SEM policy de propósito,
-- só a service role (Edge Functions) lê. O painel vê o estado pela agenda-google.
create table if not exists public.visitas_google (
  id                  boolean primary key default true check (id),
  refresh_token       text,
  email               text,
  calendario_destino  text,                    -- onde os nossos horários são criados
  calendarios_leitura text[] not null default '{}', -- compromissos que fecham horários aqui
  sincronizado_em     timestamptz,
  erro                text,
  updated_at          timestamptz not null default now()
);
insert into public.visitas_google (id) values (true) on conflict do nothing;
alter table public.visitas_google enable row level security;
revoke all on public.visitas_google from anon, authenticated;
grant all on public.visitas_google to service_role;

create table if not exists public.visitas_google_state (
  state      text primary key,
  voltar     text not null,
  created_at timestamptz not null default now()
);
alter table public.visitas_google_state enable row level security;
revoke all on public.visitas_google_state from anon, authenticated;
grant all on public.visitas_google_state to service_role;

-- Cópia dos compromissos ocupados que vieram do Google (horário de Brasília).
create table if not exists public.visitas_google_eventos (
  calendario  text not null,
  evento_id   text not null,
  titulo      text,
  inicio      timestamp not null,
  fim         timestamp not null,
  dia_inteiro boolean not null default false,
  primary key (calendario, evento_id),
  check (fim > inicio)
);

-- ---------- RLS: só a equipe ----------
do $$
declare t text;
begin
  foreach t in array array['visitas_config','visitas_clientes','visitas_marcacoes','visitas_bloqueios','visitas_checklist','visitas_avisos','visitas_google_eventos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_equipe', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_equipe()) with check (public.is_equipe())', t || '_equipe', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ---------- Calendário ----------
create or replace function public.visitas_mes(p_data date) returns date
language sql immutable set search_path = public as $$
  select date_trunc('month', p_data - (extract(isodow from p_data)::int - 1))::date;
$$;

create or replace function public.visitas_semana(p_data date) returns integer
language sql immutable set search_path = public as $$
  select ((extract(day from p_data - (extract(isodow from p_data)::int - 1))::int - 1) / 7) + 1;
$$;

create or replace function public.visitas_agora() returns timestamp
language sql stable set search_path = public as $$
  select now() at time zone 'America/Sao_Paulo';
$$;

create or replace function public.visitas_itens(p_itens text[], p_servicos text[]) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(p_itens,
    '{relatorio,gestao}'::text[]
    || case when 'social_midia' = any(p_servicos) then '{conteudo}'::text[] else '{}'::text[] end
    || case when 'trafego_pago' = any(p_servicos) then '{criativo}'::text[] else '{}'::text[] end);
$$;

-- ---------- Gatilhos ----------
create or replace function public.visitas_antes() returns trigger
language plpgsql set search_path = public as $$
begin
  new.mes := public.visitas_mes(new.data);
  new.updated_at := now();
  if tg_op = 'UPDATE' and (new.data, new.hora, new.duracao_min, new.status = 'cancelada', new.itens, new.modalidade, new.local, new.email)
     is distinct from (old.data, old.hora, old.duracao_min, old.status = 'cancelada', old.itens, old.modalidade, old.local, old.email) then
    new.google_sync := 'pendente';
    new.google_erro := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_visitas_antes on public.visitas_marcacoes;
create trigger trg_visitas_antes before insert or update on public.visitas_marcacoes
  for each row execute function public.visitas_antes();

create or replace function public.visitas_depois() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'marcada' then
      insert into public.visitas_avisos (marcacao_id, evento) values (new.id, 'marcou');
    end if;
  else
    if new.status = 'cancelada' and old.status <> 'cancelada' then
      insert into public.visitas_avisos (marcacao_id, evento) values (new.id, 'cancelou');
    elsif new.status = 'marcada' and (new.data, new.hora) is distinct from (old.data, old.hora) then
      insert into public.visitas_avisos (marcacao_id, evento, quando_anterior) values (new.id, 'remarcou', old.data + old.hora);
    end if;
    if old.status = 'realizada' and new.status <> 'realizada' then
      delete from public.visitas_checklist where marcacao_id = new.id;
    end if;
  end if;
  if new.status = 'realizada' and (tg_op = 'INSERT' or old.status <> 'realizada') then
    insert into public.visitas_checklist (cliente_id, mes, item, marcacao_id)
    select new.cliente_id, new.mes, i, new.id from unnest(new.itens) i
    on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists trg_visitas_depois on public.visitas_marcacoes;
create trigger trg_visitas_depois after insert or update on public.visitas_marcacoes
  for each row execute function public.visitas_depois();

-- Cliente novo já nasce com link.
create or replace function public.visitas_novo_cliente() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.visitas_clientes (cliente_id) values (new.id) on conflict do nothing;
  return null;
end $$;
drop trigger if exists trg_visitas_novo_cliente on public.clientes;
create trigger trg_visitas_novo_cliente after insert on public.clientes
  for each row execute function public.visitas_novo_cliente();

insert into public.visitas_clientes (cliente_id, participa)
select id, lower(trim(nome)) <> 'startip' from public.clientes
on conflict do nothing;

insert into public.visitas_bloqueios (data, motivo) values
  ('2026-12-25','Natal'), ('2027-01-01','Ano Novo'), ('2027-03-26','Sexta-feira Santa'),
  ('2027-04-21','Tiradentes'), ('2027-09-07','Independência'), ('2027-09-20','Revolução Farroupilha'),
  ('2027-10-12','Nossa Senhora Aparecida'), ('2027-11-02','Finados'), ('2027-11-15','Proclamação da República')
on conflict do nothing;

-- ---------- Link do cliente ----------
create or replace function public.visitas_cliente_do_link(p_slug text) returns uuid
language sql stable security definer set search_path = public as $$
  select v.cliente_id from public.visitas_clientes v join public.clientes c on c.id = v.cliente_id
  where v.slug = lower(p_slug) and v.participa and c.status <> 'inativo';
$$;

-- Tudo que a página do cliente precisa. Horários dos outros saem sem nome.
create or replace function public.visitas_publico(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid := public.visitas_cliente_do_link(p_slug); v_ini date := public.visitas_mes(public.visitas_agora()::date);
begin
  if v_id is null then return null; end if;
  return (
    select jsonb_build_object(
      'agora', to_char(public.visitas_agora(), 'YYYY-MM-DD"T"HH24:MI'),
      'cliente', jsonb_build_object('nome', trim(c.nome), 'logo_url', c.logo_url),
      'itens', to_jsonb(public.visitas_itens(v.itens, c.servicos)),
      'gravacoes_mes', v.gravacoes_mes,
      'email', v.email,
      'google_ativo', exists (select 1 from visitas_google g where g.refresh_token is not null and g.calendario_destino is not null),
      'config', jsonb_build_object(
        'horarios_reuniao', cfg.horarios_reuniao, 'duracao_reuniao', cfg.duracao_reuniao,
        'horarios_gravacao', cfg.horarios_gravacao, 'duracao_gravacao', cfg.duracao_gravacao,
        'antecedencia_horas', cfg.antecedencia_horas, 'whatsapp_contato', cfg.whatsapp_contato),
      'ocupados', coalesce((select jsonb_agg(jsonb_build_object('inicio', to_char(o.i, 'YYYY-MM-DD"T"HH24:MI'), 'fim', to_char(o.f, 'YYYY-MM-DD"T"HH24:MI')))
        from (select m.data + m.hora i, m.data + m.hora + m.duracao_min * interval '1 minute' f
                from visitas_marcacoes m where m.status in ('marcada','realizada') and m.mes >= v_ini
              union all
              select g.inicio, g.fim from visitas_google_eventos g where g.fim > v_ini) o), '[]'::jsonb),
      'bloqueios', coalesce((select jsonb_agg(jsonb_build_object('data', b.data, 'hora', b.hora))
        from visitas_bloqueios b where b.data >= v_ini), '[]'::jsonb),
      'minhas', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'tipo', m.tipo, 'itens', m.itens, 'mes', m.mes,
          'data', m.data, 'hora', m.hora, 'duracao_min', m.duracao_min, 'status', m.status,
          'modalidade', m.modalidade, 'local', m.local) order by m.data, m.hora)
        from visitas_marcacoes m where m.cliente_id = v_id and m.status <> 'cancelada' and m.mes >= v_ini), '[]'::jsonb))
    from clientes c join visitas_clientes v on v.cliente_id = c.id cross join visitas_config cfg
    where c.id = v_id);
end $$;

-- Marca um horário novo ou, com p_trocar, remarca o que já existe.
create or replace function public.visitas_marcar(
  p_slug text, p_data date, p_hora time, p_itens text[], p_contato text default null, p_trocar uuid default null,
  p_email text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := public.visitas_cliente_do_link(p_slug);
  v_cfg visitas_config; v_agora timestamp := public.visitas_agora();
  v_mes date := public.visitas_mes(p_data); v_sem int := public.visitas_semana(p_data);
  v_tipo text; v_horas time[]; v_dur int; v_do_tipo text[]; v_itens text[]; v_limite int; v_qtd int;
  v_antiga visitas_marcacoes; v_nova uuid;
  v_email text := nullif(lower(left(trim(p_email), 160)), '');
begin
  if v_id is null then raise exception 'Link inválido ou desativado. Fale com a Startip.'; end if;
  if p_data is null or p_hora is null then raise exception 'Escolha um horário.'; end if;
  select * into v_cfg from visitas_config where id;
  if v_email is not null and v_email !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$' then raise exception 'Confira o e-mail do convite.'; end if;
  -- Trava por cliente: dois toques seguidos não passam do limite do mês.
  perform 1 from visitas_clientes where cliente_id = v_id for update;

  v_tipo := case v_sem when 1 then 'reuniao' when 2 then 'gravacao' when 3 then 'gravacao' end;
  if v_tipo is null or extract(isodow from p_data) > 5 then raise exception 'Esse dia não está aberto para marcação.'; end if;
  if v_mes > (date_trunc('month', public.visitas_mes(v_agora::date)) + interval '1 month')::date then
    raise exception 'A agenda desse mês ainda não abriu.';
  end if;
  if v_tipo = 'reuniao' then
    v_horas := v_cfg.horarios_reuniao; v_dur := v_cfg.duracao_reuniao; v_do_tipo := '{relatorio,gestao}';
  else
    v_horas := v_cfg.horarios_gravacao; v_dur := v_cfg.duracao_gravacao; v_do_tipo := '{conteudo,criativo}';
  end if;
  if not (p_hora = any(v_horas)) then raise exception 'Esse horário não existe na agenda.'; end if;
  if p_data + p_hora < v_agora + v_cfg.antecedencia_horas * interval '1 hour' then
    raise exception 'Esse horário está muito próximo. Escolha outro ou fale com a Startip.';
  end if;
  if exists (select 1 from visitas_bloqueios b where b.data = p_data and (b.hora is null or b.hora = p_hora)) then
    raise exception 'Esse horário acabou de ficar indisponível. Escolha outro.';
  end if;

  if exists (select 1 from visitas_google_eventos g where g.inicio < p_data + p_hora + v_dur * interval '1 minute' and g.fim > p_data + p_hora) then
    raise exception 'Esse horário acabou de ficar indisponível. Escolha outro.';
  end if;

  select array(select i from unnest(public.visitas_itens(v.itens, c.servicos)) i where i = any(v_do_tipo)),
         case when v_tipo = 'reuniao' then 1 else v.gravacoes_mes end
    into v_itens, v_limite
    from visitas_clientes v join clientes c on c.id = v.cliente_id where v.cliente_id = v_id;
  if v_tipo = 'gravacao' and coalesce(array_length(p_itens, 1), 0) > 0 then
    v_itens := array(select i from unnest(v_itens) i where i = any(p_itens));
  end if;
  if coalesce(array_length(v_itens, 1), 0) = 0 then raise exception 'Esse tipo de horário não faz parte do seu plano. Fale com a Startip.'; end if;

  if p_trocar is not null then
    select * into v_antiga from visitas_marcacoes where id = p_trocar and cliente_id = v_id and status = 'marcada' for update;
    if not found then raise exception 'Não encontramos o horário que você quer trocar.'; end if;
    if v_antiga.data + v_antiga.hora < v_agora + v_cfg.antecedencia_horas * interval '1 hour' then
      raise exception 'Faltam menos de % horas para o seu horário. Fale com a Startip para remarcar.', v_cfg.antecedencia_horas;
    end if;
    if v_antiga.tipo <> v_tipo then raise exception 'Escolha um horário do mesmo tipo.'; end if;
  end if;

  select count(*) into v_qtd from visitas_marcacoes
   where cliente_id = v_id and tipo = v_tipo and mes = v_mes and status in ('marcada','realizada')
     and id is distinct from p_trocar;
  if v_qtd >= v_limite then raise exception 'Você já tem esse horário marcado neste mês.'; end if;

  begin
    if p_trocar is not null then
      update visitas_marcacoes set data = p_data, hora = p_hora, duracao_min = v_dur, itens = v_itens,
        contato = coalesce(nullif(left(trim(p_contato), 80), ''), contato),
        email = coalesce(v_email, email)
      where id = p_trocar returning id into v_nova;
    else
      insert into visitas_marcacoes (cliente_id, tipo, itens, mes, data, hora, duracao_min, contato, email)
      values (v_id, v_tipo, v_itens, v_mes, p_data, p_hora, v_dur, nullif(left(trim(p_contato), 80), ''), v_email)
      returning id into v_nova;
    end if;
  exception when exclusion_violation then
    raise exception 'Esse horário acabou de ser ocupado. Escolha outro.';
  end;
  if v_email is not null then update visitas_clientes set email = v_email where cliente_id = v_id; end if;
  return v_nova;
end $$;

-- Troca a cópia dos compromissos do Google de uma vez só (sem janela vazia no meio).
create or replace function public.visitas_google_importar(p_eventos jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  perform 1 from visitas_google where id for update;
  delete from visitas_google_eventos;
  insert into visitas_google_eventos (calendario, evento_id, titulo, inicio, fim, dia_inteiro)
  select e->>'calendario', e->>'evento_id', e->>'titulo', (e->>'inicio')::timestamp, (e->>'fim')::timestamp, coalesce((e->>'dia_inteiro')::boolean, false)
  from jsonb_array_elements(p_eventos) e
  where (e->>'fim')::timestamp > (e->>'inicio')::timestamp
  on conflict do nothing;
  get diagnostics v_n = row_count;
  update visitas_google set sincronizado_em = now(), erro = null, updated_at = now() where id;
  return v_n;
end $$;

create or replace function public.visitas_cancelar(p_slug text, p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public.visitas_cliente_do_link(p_slug); v_m visitas_marcacoes; v_h int;
begin
  if v_id is null then raise exception 'Link inválido ou desativado. Fale com a Startip.'; end if;
  select antecedencia_horas into v_h from visitas_config where id;
  select * into v_m from visitas_marcacoes where id = p_id and cliente_id = v_id and status = 'marcada' for update;
  if not found then raise exception 'Não encontramos esse horário.'; end if;
  if v_m.data + v_m.hora < public.visitas_agora() + v_h * interval '1 hour' then
    raise exception 'Faltam menos de % horas para o seu horário. Fale com a Startip.', v_h;
  end if;
  update visitas_marcacoes set status = 'cancelada' where id = p_id;
  return p_id;
end $$;

-- Pega os avisos para enviar sem que duas chamadas mandem o mesmo.
create or replace function public.visitas_reivindicar_avisos(p_marcacao uuid default null, p_com_erro boolean default false)
returns table (aviso_id uuid, evento text, quando_anterior timestamp, cliente text, chat_cliente text, tipo text, itens text[],
               data date, hora time, contato text, modalidade text, origem text)
language sql volatile security definer set search_path = public as $$
  with alvo as (
    select a.id from visitas_avisos a
    where (p_marcacao is null or a.marcacao_id = p_marcacao)
      and a.created_at > now() - interval '3 days'
      and (a.status = 'pendente'
        or (p_com_erro and a.status in ('erro','sem_grupo'))
        or (a.status = 'enviando' and a.updated_at < now() - interval '5 minutes'))
    order by a.created_at limit 20 for update skip locked
  ), pego as (
    update visitas_avisos a set status = 'enviando', updated_at = now() from alvo where a.id = alvo.id
    returning a.id, a.evento, a.quando_anterior, a.marcacao_id
  )
  select p.id, p.evento, p.quando_anterior, trim(c.nome), c.whatsapp_chat_id, m.tipo, m.itens, m.data, m.hora, m.contato, m.modalidade, m.origem
  from pego p join visitas_marcacoes m on m.id = p.marcacao_id join clientes c on c.id = m.cliente_id;
$$;

-- Nenhuma destas é chamada direto do navegador.
do $$
declare f text;
begin
  foreach f in array array[
    'visitas_cliente_do_link(text)', 'visitas_publico(text)',
    'visitas_marcar(text,date,time,text[],text,uuid,text)', 'visitas_google_importar(jsonb)', 'visitas_cancelar(text,uuid)',
    'visitas_reivindicar_avisos(uuid,boolean)', 'visitas_novo_cliente()', 'visitas_depois()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
