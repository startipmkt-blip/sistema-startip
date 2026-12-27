-- =============================================================
-- 0107_ideia_info_designer.sql — Orientações internas para o designer
-- =============================================================
-- Vão só para o briefing do designer. A função aprovacao-publica escolhe as
-- colunas uma a uma, então este campo não chega ao cliente.
-- =============================================================

alter table public.ideias_conteudo
  add column if not exists info_designer text not null default '';

-- O banco de ideias passa a guardar o campo novo em `dados`.
create or replace function public.guardar_ideia_no_banco(p_ideia uuid)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  i    public.ideias_conteudo;
  novo uuid;
begin
  select * into i from public.ideias_conteudo where id = p_ideia for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;

  insert into public.ideias_banco (cliente_id, titulo, descricao, formato, dados)
  values (
    i.cliente_id, i.titulo, i.descricao, i.formato,
    jsonb_build_object(
      'como_aplicar', i.como_aplicar, 'info_designer', i.info_designer, 'cenas', i.cenas,
      'pilar_id', i.pilar_id, 'plataformas', to_jsonb(i.plataformas), 'funil', i.funil,
      'inspiracao_id', i.inspiracao_id, 'mes_origem', i.mes_referencia
    )
  )
  returning id into novo;

  delete from public.ideias_conteudo where id = p_ideia;
  return novo;
end $$;
