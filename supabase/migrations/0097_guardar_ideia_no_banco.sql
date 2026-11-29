-- =============================================================
-- 0097_guardar_ideia_no_banco.sql — Da linha editorial para o banco de ideias
-- =============================================================
-- O banco só tinha título, descrição e formato. `dados` guarda o restante
-- (como aplicar, cenas, pilar...) para voltar inteiro quando for usada.
-- =============================================================

alter table public.ideias_banco
  add column if not exists dados jsonb not null default '{}'::jsonb;

-- Função para copiar e apagar na mesma transação. security invoker: vale o RLS de quem chama.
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
      'como_aplicar', i.como_aplicar, 'cenas', i.cenas, 'pilar_id', i.pilar_id,
      'plataformas', to_jsonb(i.plataformas), 'funil', i.funil, 'inspiracao_id', i.inspiracao_id,
      'mes_origem', i.mes_referencia
    )
  )
  returning id into novo;

  delete from public.ideias_conteudo where id = p_ideia;
  return novo;
end $$;
