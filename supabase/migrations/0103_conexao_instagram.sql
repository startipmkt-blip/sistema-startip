-- 0103_conexao_instagram.sql
-- Publicação no Instagram, etapa 3: conta de cada cliente e situação do token da Meta.

alter table public.clientes
  add column if not exists ig_user_id  text,
  add column if not exists ig_username text;

-- uma conta do Instagram nunca vale para dois clientes: evita publicar no perfil errado
create unique index if not exists clientes_ig_user_id_unico
  on public.clientes (ig_user_id) where ig_user_id is not null;

-- linha única, escrita só pela função publicacao-instagram (o token fica nos segredos, nunca aqui)
create table if not exists public.publicacao_conexao (
  id            int primary key default 1 check (id = 1),
  ok            boolean not null,
  expira_em     timestamptz,
  faltando      text[] not null default '{}',
  erro          text,
  verificado_em timestamptz not null default now()
);
alter table public.publicacao_conexao enable row level security;

drop policy if exists publicacao_conexao_equipe on public.publicacao_conexao;
create policy publicacao_conexao_equipe on public.publicacao_conexao
  for select to authenticated using (public.is_equipe());
