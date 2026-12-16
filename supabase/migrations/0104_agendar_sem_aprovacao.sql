-- 0104_agendar_sem_aprovacao.sql
-- Publicação no Instagram: a equipe pode agendar um post sem a aprovação do cliente no sistema
-- (cliente aprovou por fora, ou vai aprovar depois). Só pela função agendar_publicacao_equipe.
-- O cliente que aprovar depois continua funcionando; reprovar desfaz o agendamento.

alter table public.conteudo_aprovacao
  add column if not exists aprovacao_manual boolean not null default false;

create or replace function public.conteudo_publicacao()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  equipe     boolean := coalesce(public.is_equipe(), false);
  logado     boolean := auth.uid() is not null;
  automatico boolean;
  repetir    boolean := false;
  remarcado  boolean := false;
  quando     timestamp;
  preparar   boolean := false;
  modo       text := coalesce(current_setting('app.agendamento_equipe', true), '');
begin
  if logado then
    if tg_op = 'INSERT' then
      new.aprovado_cliente_em := null;
      new.aprovacao_manual    := false;
      new.publicacao_status   := null;
      new.publicacao_erro     := null;
      new.publicado_em        := null;
      new.preparo_status      := null;
      new.preparo_erro        := null;
      new.preparo_avisos      := null;
      new.preparo_assinatura  := null;
      new.midia               := null;
    else
      -- cliente logado só decide (status/justificativa)
      if not equipe and (
           new.legenda       is distinct from old.legenda
        or new.hora_postagem is distinct from old.hora_postagem
        or new.dia_postagem  is distinct from old.dia_postagem
        or new.link_drive    is distinct from old.link_drive
        or new.capa_path     is distinct from old.capa_path) then
        raise exception 'Cliente não pode alterar o conteúdo.' using errcode = '42501';
      end if;
      -- aprovação do cliente e resultado da publicação nunca são escritos à mão
      new.aprovado_cliente_em := old.aprovado_cliente_em;
      new.aprovacao_manual    := old.aprovacao_manual;
      -- só a função agendar_publicacao_equipe (equipe logada) agenda sem a aprovação do cliente
      if equipe and modo = 'agendar' then
        new.aprovado_cliente_em := now();
        new.aprovacao_manual    := true;
      elsif equipe and modo = 'desfazer' then
        new.aprovado_cliente_em := null;
        new.aprovacao_manual    := false;
      end if;
      new.publicado_em        := old.publicado_em;
      new.publicacao_erro     := old.publicacao_erro;
      -- o preparo do arquivo é do servidor; a equipe só pode pedir outra tentativa
      preparar := equipe and old.preparo_status = 'problema' and new.preparo_status is null;
      new.preparo_status     := old.preparo_status;
      new.preparo_erro       := old.preparo_erro;
      new.preparo_avisos     := old.preparo_avisos;
      new.preparo_assinatura := old.preparo_assinatura;
      new.midia              := old.midia;
      if preparar then
        new.preparo_status := 'pendente';
        new.preparo_erro   := null;
      end if;
      -- a única troca manual de status é "tentar de novo"
      if equipe and old.publicacao_status = 'erro' and new.publicacao_status is null then
        repetir := true;
        new.publicacao_erro := null;
      else
        new.publicacao_status := old.publicacao_status;
      end if;
    end if;
  elsif tg_op = 'UPDATE' and new.publicacao_status is distinct from old.publicacao_status then
    return new; -- o publicador registrando o resultado
  end if;

  -- o que já saiu (ou está saindo) não muda de estado: nunca publicar duas vezes
  if tg_op = 'UPDATE' and old.publicacao_status in ('publicando','publicado') then
    return new;
  end if;

  if new.status <> 'aprovado' then
    new.aprovado_cliente_em := null;
    new.aprovacao_manual    := false;
  elsif not equipe and (tg_op = 'INSERT' or old.status is distinct from 'aprovado') then
    new.aprovado_cliente_em := now();
  end if;

  select c.publicar_instagram into automatico from public.clientes c where c.id = new.cliente_id;
  automatico := coalesce(automatico, false) and new.categoria = 'organico';

  -- arquivo, legenda ou tipo mudou depois de aprovado: precisa aprovar de novo
  -- (agendado pela equipe não volta: quem agendou sabe o que mudou)
  if tg_op = 'UPDATE' and automatico and old.aprovado_cliente_em is not null and not old.aprovacao_manual
     and new.status = 'aprovado'
     and (coalesce(new.link_drive, '') <> coalesce(old.link_drive, '')
       or new.legenda    is distinct from old.legenda
       or new.formato    is distinct from old.formato) then
    new.status              := 'pendente';
    new.etapa               := 'editado';
    new.visivel_cliente     := false;
    new.decidido_em         := null;
    new.aprovado_cliente_em := null;
    new.refeito             := true;
    -- o gatilho de votos é "of status" e não dispara quando o status muda aqui dentro
    delete from public.conteudo_aprovacao_votos where post_id = new.id;
  end if;

  -- arquivo ou formato novo: a cópia preparada não vale mais
  if tg_op = 'UPDATE' and (coalesce(new.link_drive, '') <> coalesce(old.link_drive, '')
       or new.formato is distinct from old.formato) then
    new.preparo_status := null;
  end if;

  -- "programado"/"publicado" marcados à mão = a equipe está cuidando por fora
  if not automatico or new.aprovado_cliente_em is null or new.etapa in ('programado','publicado') then
    new.publicacao_status := null;
    new.publicacao_erro   := null;
    new.preparo_status    := null;
    new.preparo_erro      := null;
    new.preparo_avisos    := null;
    new.preparo_assinatura := null;
    new.midia             := null;
    return new;
  end if;

  if new.preparo_status is null then
    new.preparo_erro       := null;
    new.preparo_avisos     := null;
    new.preparo_assinatura := null;
    new.midia              := null;
    if coalesce(btrim(new.link_drive), '') <> '' then
      new.preparo_status := 'pendente';
    end if;
  end if;

  if new.publicacao_status = 'erro' then
    return new; -- fica parado até alguém mandar tentar de novo
  end if;

  if new.preparo_status = 'problema' then
    new.publicacao_status := 'falta_informacao';
    new.publicacao_erro   := new.preparo_erro;
    return new;
  end if;

  if new.dia_postagem is null or new.hora_postagem is null
     or btrim(new.legenda) = '' or coalesce(btrim(new.link_drive), '') = '' then
    new.publicacao_status := 'falta_informacao';
  elsif new.formato = 'reels' and new.capa_path is null then
    new.publicacao_status := 'falta_capa';
  else
    quando := new.dia_postagem + new.hora_postagem;
    if tg_op = 'UPDATE' then
      remarcado := new.dia_postagem is distinct from old.dia_postagem
                or new.hora_postagem is distinct from old.hora_postagem;
    end if;
    -- horário vencido não publica de surpresa (exceto no "tentar de novo")
    if not repetir and quando <= (now() at time zone 'America/Sao_Paulo')
       and (tg_op = 'INSERT' or remarcado or old.publicacao_status is distinct from 'agendado') then
      new.publicacao_status := 'falta_informacao';
      new.publicacao_erro   := 'O horário já passou. Escolha uma nova data e hora.';
      return new;
    end if;
    new.publicacao_status := 'agendado';
  end if;
  new.publicacao_erro := null;
  return new;
end $$;

create or replace function public.agendar_publicacao_equipe(p_id uuid, p_agendar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.conteudo_aprovacao%rowtype;
begin
  if not coalesce(public.is_equipe(), false) then
    raise exception 'Só a equipe pode agendar.' using errcode = '42501';
  end if;
  select * into r from public.conteudo_aprovacao where id = p_id for update;
  if not found then raise exception 'Post não encontrado.'; end if;
  if r.publicacao_status in ('publicando', 'publicado') then
    raise exception 'Este post já foi publicado.';
  end if;
  if p_agendar then
    if r.status <> 'aprovado' then
      raise exception 'Marque o post como Aprovado antes de agendar.';
    end if;
    perform set_config('app.agendamento_equipe', 'agendar', true);
  else
    if not r.aprovacao_manual then
      raise exception 'Só dá para desfazer um agendamento feito pela equipe.';
    end if;
    perform set_config('app.agendamento_equipe', 'desfazer', true);
  end if;
  -- o gatilho conteudo_publicacao recalcula tudo (status, preparo do arquivo)
  update public.conteudo_aprovacao set legenda = legenda where id = p_id;
  perform set_config('app.agendamento_equipe', '', true);
end $$;

revoke all on function public.agendar_publicacao_equipe(uuid, boolean) from public, anon;
grant execute on function public.agendar_publicacao_equipe(uuid, boolean) to authenticated;
