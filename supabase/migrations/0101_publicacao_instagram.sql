-- 0101_publicacao_instagram.sql
-- Publicação automática no Instagram, etapa 1: campos, status e regras de aprovação.
-- Nada é publicado por esta migration e a automação nasce desligada para todos os clientes.

alter table public.clientes
  add column if not exists publicar_instagram boolean not null default false;

alter table public.conteudo_aprovacao
  add column if not exists hora_postagem       time,
  add column if not exists legenda             text not null default '',
  add column if not exists capa_path           text,
  add column if not exists aprovado_cliente_em timestamptz,
  add column if not exists publicacao_status   text,
  add column if not exists publicacao_erro     text,
  add column if not exists publicado_em        timestamptz;

do $$ begin
  alter table public.conteudo_aprovacao add constraint conteudo_publicacao_status_chk
    check (publicacao_status in
      ('falta_informacao','falta_capa','agendado','publicando','publicado','erro'));
exception when duplicate_object then null; end $$;

-- Regras no banco para valerem em qualquer tela (equipe, portal, link público e designer).
-- "Servidor" = chamada sem usuário logado (Edge Functions com service role).
create or replace function public.conteudo_publicacao()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  equipe     boolean := coalesce(public.is_equipe(), false);
  logado     boolean := auth.uid() is not null;
  automatico boolean;
  repetir    boolean := false;
  remarcado  boolean := false;
  quando     timestamp;
begin
  if logado then
    if tg_op = 'INSERT' then
      new.aprovado_cliente_em := null;
      new.publicacao_status   := null;
      new.publicacao_erro     := null;
      new.publicado_em        := null;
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
      new.publicado_em        := old.publicado_em;
      new.publicacao_erro     := old.publicacao_erro;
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
  elsif not equipe and (tg_op = 'INSERT' or old.status is distinct from 'aprovado') then
    new.aprovado_cliente_em := now();
  end if;

  select c.publicar_instagram into automatico from public.clientes c where c.id = new.cliente_id;
  automatico := coalesce(automatico, false) and new.categoria = 'organico';

  -- arquivo, legenda ou tipo mudou depois de aprovado: precisa aprovar de novo
  if tg_op = 'UPDATE' and automatico and old.aprovado_cliente_em is not null and new.status = 'aprovado'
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

  -- "programado"/"publicado" marcados à mão = a equipe está cuidando por fora
  if not automatico or new.aprovado_cliente_em is null or new.etapa in ('programado','publicado') then
    new.publicacao_status := null;
    new.publicacao_erro   := null;
    return new;
  end if;

  if new.publicacao_status = 'erro' then
    return new; -- fica parado até alguém mandar tentar de novo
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

-- o nome vem depois de trg_conteudo_aprovacao_etapa na ordem alfabética, que é a ordem de disparo
drop trigger if exists trg_conteudo_publicacao on public.conteudo_aprovacao;
create trigger trg_conteudo_publicacao
  before insert or update on public.conteudo_aprovacao
  for each row execute function public.conteudo_publicacao();

-- ligar ou desligar o cliente recalcula os posts dele
create or replace function public.conteudo_publicacao_cliente()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.conteudo_aprovacao set legenda = legenda where cliente_id = new.id;
  return new;
end $$;

drop trigger if exists trg_cliente_publicar_instagram on public.clientes;
create trigger trg_cliente_publicar_instagram
  after update of publicar_instagram on public.clientes
  for each row when (old.publicar_instagram is distinct from new.publicar_instagram)
  execute function public.conteudo_publicacao_cliente();

-- capas (e, na etapa 2, as cópias dos arquivos): privado, só a equipe
insert into storage.buckets (id, name, public) values ('publicacao', 'publicacao', false)
on conflict (id) do nothing;

drop policy if exists publicacao_equipe on storage.objects;
create policy publicacao_equipe on storage.objects for all to authenticated
  using (bucket_id = 'publicacao' and public.is_equipe())
  with check (bucket_id = 'publicacao' and public.is_equipe());
