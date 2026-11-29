-- =============================================================
-- 0096_revisao_ideias.sql — Revisão INTERNA das ideias da linha editorial
-- =============================================================
-- `revisao` é separada de `status` (que é a decisão do CLIENTE): o portal do
-- cliente não lê nenhuma destas colunas.
-- para_revisar → alteracao → ajustada → aprovada | reprovada
-- Só admin decide; quem cria só pode "reenviar" (alteracao → ajustada).
-- =============================================================

alter table public.ideias_conteudo
  add column if not exists revisao         text not null default 'para_revisar',
  add column if not exists revisao_obs     text not null default '',
  add column if not exists revisao_motivos text[] not null default '{}',
  add column if not exists revisao_prazo   date,
  add column if not exists revisao_em      timestamptz,
  add column if not exists devolutiva_em   timestamptz,
  add column if not exists substitui_id    uuid references public.ideias_conteudo(id) on delete set null;

alter table public.ideias_conteudo drop constraint if exists ideias_conteudo_revisao_chk;
alter table public.ideias_conteudo add constraint ideias_conteudo_revisao_chk
  check (revisao in ('para_revisar', 'alteracao', 'ajustada', 'aprovada', 'reprovada'));

create index if not exists idx_ideias_conteudo_revisao on public.ideias_conteudo (revisao);

-- Quem já foi para o designer (ou já foi ao cliente) foi aprovado na prática.
update public.ideias_conteudo i
   set revisao = 'aprovada'
 where i.revisao = 'para_revisar'
   and (i.status in ('enviada', 'aprovada')
        or exists (select 1 from public.designer_demandas d where d.ideia_id = i.id));

-- ---------- Histórico ----------
create table if not exists public.ideia_revisoes (
  id         uuid primary key default gen_random_uuid(),
  ideia_id   uuid not null references public.ideias_conteudo(id) on delete cascade,
  acao       text not null,
  motivos    text[] not null default '{}',
  obs        text not null default '',
  prazo      date,
  autor_id   uuid,
  autor_nome text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_ideia_revisoes_ideia on public.ideia_revisoes (ideia_id, created_at);

alter table public.ideia_revisoes enable row level security;
drop policy if exists p_ideia_revisoes_leitura on public.ideia_revisoes;
-- Só leitura: quem grava é o trigger (security definer).
create policy p_ideia_revisoes_leitura on public.ideia_revisoes
  for select to authenticated using (public.is_equipe());

-- ---------- Travas ----------
create or replace function public.ideias_conteudo_revisao_guard()
returns trigger language plpgsql as $$
declare
  -- auth.uid() nulo = service role / SQL Editor: não restringe.
  restrito boolean := auth.uid() is not null and not public.is_admin();
begin
  if tg_op = 'INSERT' then
    if restrito then
      new.revisao := 'para_revisar';
      new.revisao_obs := '';
      new.revisao_motivos := '{}';
      new.revisao_prazo := null;
    end if;
    return new;
  end if;

  if restrito then
    if new.revisao is distinct from old.revisao
       and not (old.revisao = 'alteracao' and new.revisao = 'ajustada') then
      raise exception 'Somente os sócios podem aprovar, reprovar ou pedir alteração.';
    end if;
    new.revisao_obs := old.revisao_obs;
    new.revisao_motivos := old.revisao_motivos;
    new.revisao_prazo := old.revisao_prazo;
    -- Mexer no conteúdo de uma ideia aprovada devolve para a fila de revisão.
    if old.revisao = 'aprovada'
       and (new.titulo, new.descricao, new.como_aplicar, new.cenas, new.formato)
           is distinct from (old.titulo, old.descricao, old.como_aplicar, old.cenas, old.formato) then
      new.revisao := 'para_revisar';
    end if;
  end if;

  if new.status = 'enviada' and old.status is distinct from 'enviada' and new.revisao <> 'aprovada' then
    raise exception 'Aprove a ideia na revisão antes de enviar ao cliente.';
  end if;

  if new.revisao is distinct from old.revisao then
    if new.revisao in ('alteracao', 'reprovada')
       and btrim(new.revisao_obs) = '' and cardinality(new.revisao_motivos) = 0 then
      raise exception 'Explique o motivo.';
    end if;
    new.revisao_em := now();
    new.devolutiva_em := null;
  end if;
  return new;
end $$;

drop trigger if exists trg_ideias_conteudo_revisao_guard on public.ideias_conteudo;
create trigger trg_ideias_conteudo_revisao_guard
  before insert or update on public.ideias_conteudo
  for each row execute function public.ideias_conteudo_revisao_guard();

create or replace function public.ideias_conteudo_revisao_log()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  devolvida boolean := new.revisao in ('alteracao', 'reprovada');
begin
  if new.revisao is distinct from old.revisao then
    insert into public.ideia_revisoes (ideia_id, acao, motivos, obs, prazo, autor_id, autor_nome)
    values (
      new.id, new.revisao,
      case when devolvida then new.revisao_motivos else '{}' end,
      case when devolvida then new.revisao_obs else '' end,
      case when devolvida then new.revisao_prazo else null end,
      auth.uid(),
      coalesce((select nome from public.profiles where id = auth.uid()), '')
    );
  end if;
  return null;
end $$;

drop trigger if exists trg_ideias_conteudo_revisao_log on public.ideias_conteudo;
create trigger trg_ideias_conteudo_revisao_log
  after update on public.ideias_conteudo
  for each row execute function public.ideias_conteudo_revisao_log();

-- ---------- Metas (fixas por cliente) e prazos de entrega (por mês) ----------
create table if not exists public.ideias_metas (
  cliente_id uuid primary key references public.clientes(id) on delete cascade,
  quantidade integer not null check (quantidade between 0 and 200),
  updated_at timestamptz not null default now()
);

create table if not exists public.ideias_prazos (
  cliente_id     uuid not null references public.clientes(id) on delete cascade,
  mes_referencia text not null check (mes_referencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  prazo          date not null,
  updated_at     timestamptz not null default now(),
  primary key (cliente_id, mes_referencia)
);

alter table public.ideias_metas enable row level security;
alter table public.ideias_prazos enable row level security;

do $$
declare t text;
begin
  foreach t in array array['ideias_metas', 'ideias_prazos'] loop
    execute format('drop policy if exists p_%1$s_leitura on public.%1$I', t);
    execute format('create policy p_%1$s_leitura on public.%1$I for select to authenticated using (public.is_equipe())', t);
    execute format('drop policy if exists p_%1$s_admin on public.%1$I', t);
    execute format('create policy p_%1$s_admin on public.%1$I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- ---------- Destino da devolutiva no WhatsApp ----------
-- Grupo e telefone são dados de contato: preencha direto no banco, nunca no repositório.
alter table public.gestao_conteudo_config
  add column if not exists ideias_grupo_chat_id  text not null default '',
  add column if not exists ideias_mencao_fone    text not null default '',
  add column if not exists ideias_responsavel    text not null default 'Cheila';
