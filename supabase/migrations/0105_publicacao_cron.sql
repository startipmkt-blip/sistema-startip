-- 0105_publicacao_cron.sql
-- Publicação no Instagram: o Supabase chama a função de publicar a cada minuto (pg_cron),
-- no lugar do agendamento do GitHub, que atrasa horas. A mesma chamada pede ao GitHub para
-- preparar os arquivos novos (a função usa o segredo GH_DISPATCH_TOKEN, se existir).

-- segredo só do banco: a função confere o cabeçalho contra esta linha; nenhuma política = ninguém lê pela API
create table if not exists public.publicacao_cron (
  id             int primary key default 1 check (id = 1),
  segredo        text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  ultimo_disparo timestamptz
);
alter table public.publicacao_cron enable row level security;
revoke all on table public.publicacao_cron from anon, authenticated;
insert into public.publicacao_cron (id) values (1) on conflict (id) do nothing;

do $$
begin
  perform cron.unschedule('publicacao-publicar')
    where exists (select 1 from cron.job where jobname = 'publicacao-publicar');
  perform cron.schedule(
    'publicacao-publicar',
    '* * * * *',
    $job$
      select net.http_post(
        url := 'https://oxenrjsagtfmdgcrkvzs.supabase.co/functions/v1/publicacao-publicar',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-segredo', (select segredo from public.publicacao_cron where id = 1)
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 150000
      );
    $job$
  );
exception when others then
  raise notice 'pg_cron indisponivel: agende publicacao-publicar manualmente (%).', sqlerrm;
end $$;
