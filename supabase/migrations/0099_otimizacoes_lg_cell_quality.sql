-- 0099_otimizacoes_lg_cell_quality.sql
-- 'LG Cell' eram duas contas: LG Internet e Cell Quality.
-- Os registros antigos são da campanha da Cell Quality e vão com ela.

update public.otimizacoes_clientes
   set slug = 'cell-quality',
       nome = 'Cell Quality',
       cliente_id = (select id from public.clientes where lower(nome) = 'cell quality' limit 1)
 where slug = 'lg-cell';

update public.otimizacoes_diarias set cliente_slug = 'cell-quality' where cliente_slug = 'lg-cell';
update public.otimizacoes_links_publicos set cliente_slug = 'cell-quality' where cliente_slug = 'lg-cell';

insert into public.otimizacoes_clientes (slug, nome, cliente_id, created_at)
select 'lg-internet', 'LG Internet',
       (select id from public.clientes where lower(nome) = 'lg internet' limit 1),
       created_at - interval '1 microsecond'
  from public.otimizacoes_clientes where slug = 'cell-quality'
on conflict (slug) do nothing;
