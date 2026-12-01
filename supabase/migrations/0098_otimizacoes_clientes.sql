-- 0098_otimizacoes_clientes.sql
-- A lista de contas da Otimização de Campanhas sai do código e passa a ser editável.
-- O slug continua sendo a chave do histórico (otimizacoes_diarias) e dos links públicos.
-- Remover = ativo false: o histórico e o link do cliente são preservados.

create table if not exists public.otimizacoes_clientes (
  slug        text primary key,
  nome        text not null,
  cliente_id  uuid unique references public.clientes(id) on delete set null,
  ativo       boolean not null default true,
  created_at  timestamptz not null default clock_timestamp()
);

alter table public.otimizacoes_clientes enable row level security;

create policy otim_clientes_auth on public.otimizacoes_clientes
  for all to authenticated using (true) with check (true);

-- Carga inicial: as 13 contas que estavam fixas no front, ligadas ao cadastro pelo nome.
-- 'lg-cell' e 'rosales' não têm cadastro com nome correspondente e ficam sem vínculo.
insert into public.otimizacoes_clientes (slug, nome, cliente_id)
select v.slug, v.nome,
       (select c.id from public.clientes c where lower(c.nome) = lower(v.cadastro) limit 1)
from (values
  ('layfe-imports',    'Layfe Imports',    'Layfe imports'),
  ('matcheria',        'Matchêria',        'Matcheria'),
  ('casas-paranaense', 'Casas Paranaense', 'Casas paranaense'),
  ('igotup',           'Igotup',           'IGotup'),
  ('lg-cell',          'LG Cell',          null),
  ('netconnect',       'NetConnect',       'netconnect'),
  ('tork',             'Tork',             'Tork motos'),
  ('xm-gravatai',      'XM Gravataí',      'Xm gravataí'),
  ('maria',            'Maria',            'Mariah Ozonioterapia'),
  ('casa-mundi',       'Casa Mundi',       'casa mundi'),
  ('creative',         'Creative',         'Creative eventos'),
  ('rosales',          'Rosales',          null),
  ('4newtax',          '4newtax',          '4newtax')
) as v(slug, nome, cadastro)
on conflict (slug) do nothing;

-- Nome da conta na página pública (anônimo não lê a tabela).
create or replace function public.otimizacoes_nome_por_token(p_token text)
returns text
language sql
security definer
set search_path = public
as $$
  select o.nome
  from public.otimizacoes_clientes o
  join public.otimizacoes_links_publicos l on l.cliente_slug = o.slug
  where l.token = p_token and l.ativo = true
$$;

grant execute on function public.otimizacoes_nome_por_token(text) to anon, authenticated;
